import { domainToASCII } from "node:url";
// The only way out to the network: fixed User-Agent, timeout, per-host spacing.
export const USER_AGENT = "osint-plugin/0.1 (+https://github.com/therealmrsandman/therealmrsandman)";

const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
const lastStart = new Map();

// Unicode names become punycode; { underscore: true } allows service labels like _dmarc / _domainkey (DNS only).
export function normalizeDomain(input, { underscore = false } = {}) {
  let d = String(input ?? "").trim().toLowerCase().replace(/\.$/, "");
  const prefix = underscore ? (d.match(/^(?:_[a-z0-9-]{1,62}\.)+/)?.[0] ?? "") : "";
  let rest = d.slice(prefix.length);
  if (/[^\x00-\x7f]/.test(rest) && !/[\s/:@]/.test(rest)) rest = domainToASCII(rest) || rest;
  d = prefix + rest;
  if (!DOMAIN_RE.test(rest)) throw new Error(`invalid domain: ${input}`);
  return d;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Reserve the next start slot for this host synchronously, so concurrent calls queue up.
function reserveSlot(host, minGapMs) {
  const now = Date.now();
  const start = Math.max(now, (lastStart.get(host) ?? -Infinity) + minGapMs);
  lastStart.set(host, start);
  return start - now;
}

const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;

// Read a body without ever holding more than maxBytes: fail, or cut it off when truncate is set.
async function readCapped(res, maxBytes, truncate) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - size));
      await reader.cancel().catch(() => {});
      if (!truncate) throw new Error("response too large");
      break;
    }
    chunks.push(value);
    size += value.length;
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function fetchOnce(
  url,
  { fetchImpl = fetch, timeoutMs = 15000, minGapMs = 1000, label, headers = {}, onResponse, redirect = "follow", maxBytes = DEFAULT_MAX_BYTES, truncate = false } = {}
) {
  const host = new URL(url).host;
  const name = label ?? host;
  const wait = reserveSlot(host, minGapMs);
  if (wait > 0) await sleep(wait);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new DOMException("timeout", "TimeoutError")), timeoutMs);
  const timedOut = (e) => ctl.signal.aborted || e?.name === "TimeoutError" || e?.name === "AbortError";
  try {
    let res;
    try {
      res = await fetchImpl(url, {
        // Caller headers are lowercased and the fixed User-Agent is set last, so it cannot be replaced.
        headers: {
          accept: "application/json, text/plain, */*",
          ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
          "user-agent": USER_AGENT,
        },
        signal: ctl.signal,
        redirect,
      });
    } catch (e) {
      if (timedOut(e)) throw new Error(`timeout fetching ${host}`);
      throw new Error(`${name} unreachable: ${e?.message ?? e}`);
    }
    if (onResponse) onResponse(res);
    if (!res.ok) throw new Error(`${name} unavailable (HTTP ${res.status})`);
    try {
      return await readCapped(res, maxBytes, truncate);
    } catch (e) {
      if (timedOut(e)) throw new Error(`timeout fetching ${host}`);
      throw e;
    }
  } finally {
    clearTimeout(timer);
  }
}

const MAX_REDIRECTS = 5;

// redirect "follow" is done here hop by hop, so every host a redirect lands on gets the same
// per-host gap and timeout as the first; "manual" and "error" are passed through to fetch.
export async function fetchText(url, opts = {}) {
  if ((opts.redirect ?? "follow") !== "follow") return fetchOnce(url, opts);
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let location = null;
    const userOnResponse = opts.onResponse;
    try {
      return await fetchOnce(current, {
        ...opts,
        redirect: "manual",
        onResponse: (res) => {
          if (res.status >= 300 && res.status < 400 && res.headers.get("location")) location = res.headers.get("location");
          else userOnResponse?.(res);
        },
      });
    } catch (e) {
      if (!location) throw e;
      current = new URL(location, current).href;
    }
  }
  throw new Error(`${opts.label ?? new URL(url).host} unavailable (too many redirects)`);
}

export async function fetchJson(url, opts = {}) {
  const raw = await fetchText(url, opts);
  const name = opts.label ?? new URL(url).host;
  try {
    if (!raw.trim()) throw new Error("empty");
    return { data: JSON.parse(raw), raw };
  } catch {
    throw new Error(`${name} returned non-JSON`);
  }
}
