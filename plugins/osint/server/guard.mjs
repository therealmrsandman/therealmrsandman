// What may be fetched: http(s) only, never private/loopback/metadata targets, and only where robots.txt allows.
import dns from "node:dns";
import { isIP, BlockList } from "node:net";
import { fetchText } from "./net.mjs";

const AGENT = "osint-plugin";
const ROBOTS_MAX = 500 * 1024;

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
]) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 96], // unspecified + IPv4-compatible (::a.b.c.d)
  ["64:ff9b::", 96], // NAT64
  ["2002::", 16], // 6to4
  ["fec0::", 10], // site-local (deprecated)
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
]) blocked.addSubnet(net, prefix, "ipv6");

export function isPrivateAddress(ip) {
  let a = String(ip).replace(/^\[|\]$/g, "").toLowerCase();
  const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) a = mapped[1];
  const v = isIP(a);
  if (v === 4) return blocked.check(a, "ipv4");
  if (v === 6) return blocked.check(a, "ipv6");
  return true; // not an IP: treat as unsafe
}

// Resolve once and return the checked address, so callers can connect to exactly that IP.
export async function resolveTarget(url, { lookup = dns.promises.lookup } = {}) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error(`invalid url: ${url}`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error(`invalid url: ${url}`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error(`blocked private address: ${host}`);
  return { url: u, address: addrs[0].address, family: isIP(addrs[0].address) };
}

export async function checkTarget(url, opts) {
  return (await resolveTarget(url, opts)).url;
}

// RFC 9309 §2.2.2: compare paths percent-decoded, so "/é" and "/%C3%A9" match each other.
function decodePath(p) {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

function ruleRegex(path) {
  path = decodePath(path);
  const anchored = path.endsWith("$");
  const body = (anchored ? path.slice(0, -1) : path)
    .split("*")
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp("^" + body + (anchored ? "$" : ""));
}

export function parseRobots(text, agent = AGENT) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const rawLine of String(text).slice(0, ROBOTS_MAX).split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!lastWasAgent) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      if (value) current.rules.push({ allow: key === "allow", path: value, re: ruleRegex(value) });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  const name = agent.toLowerCase();
  let chosen = groups.filter((g) => g.agents.includes(name));
  if (!chosen.length) chosen = groups.filter((g) => g.agents.includes("*"));
  const rules = chosen.flatMap((g) => g.rules);
  return {
    allows(rawPath) {
      const path = decodePath(rawPath);
      let best = null;
      for (const r of rules) {
        if (!r.re.test(path)) continue;
        if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
      }
      return best ? best.allow : true;
    },
  };
}

const robotsCache = new Map();

// RFC 9309: follow up to 5 redirects, each hop re-checked so robots.txt cannot point at a private host.
async function fetchRobots(origin, { fetchImpl, lookup, ...net }) {
  let url = `${origin}/robots.txt`;
  for (let hop = 0; hop <= 5; hop++) {
    let location = null;
    try {
      return await fetchText(url, {
        fetchImpl,
        label: "robots.txt",
        redirect: "manual",
        maxBytes: ROBOTS_MAX,
        truncate: true,
        onResponse: (res) => {
          if (res.status >= 300 && res.status < 400) location = res.headers.get("location");
        },
        ...net,
      });
    } catch (e) {
      if (!location) throw e;
      url = new URL(location, url).href;
      await checkTarget(url, lookup ? { lookup } : undefined);
    }
  }
  throw new Error("robots.txt unavailable (too many redirects)");
}

const ROBOTS_TTL_MS = 24 * 60 * 60 * 1000; // RFC 9309 §2.4: cache for at most 24 hours

export async function robotsAllows(url, { fetchImpl, ttlMs = ROBOTS_TTL_MS, ...net } = {}) {
  const u = new URL(url);
  const cached = robotsCache.get(u.origin);
  let entry = cached && Date.now() - cached.at < ttlMs ? cached.entry : null;
  if (!entry) {
    entry = fetchRobots(u.origin, { fetchImpl, ...net }).then(
      (text) => parseRobots(text),
      (e) => {
        // RFC 9309: 4xx means no restrictions; unreachable or 5xx means assume full disallow.
        if (/\(HTTP 4\d\d\)/.test(e.message)) return { allows: () => true };
        robotsCache.delete(u.origin); // transient: retry on the next capture
        return { allows: () => false };
      }
    );
    robotsCache.set(u.origin, { at: Date.now(), entry });
  }
  return (await entry).allows(u.pathname + u.search);
}
