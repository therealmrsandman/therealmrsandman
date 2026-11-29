// Passive domain lookups. Network and resolver are injectable so tests use fixtures.
import dns from "node:dns";
import { normalizeDomain, fetchJson } from "./net.mjs";

const EMPTY_CODES = new Set(["ENODATA", "ENOTFOUND", "NXDOMAIN", "ENONAME"]);
const MISSING_CODES = new Set(["ENOTFOUND", "NXDOMAIN", "ENONAME"]);

export async function dnsLookup({ domain, resolver = new dns.promises.Resolver() }) {
  const d = normalizeDomain(domain, { underscore: true });
  const calls = {
    A: () => resolver.resolve4(d),
    AAAA: () => resolver.resolve6(d),
    CNAME: () => resolver.resolveCname(d),
    MX: () => resolver.resolveMx(d),
    NS: () => resolver.resolveNs(d),
    TXT: () => resolver.resolveTxt(d),
    SOA: () => resolver.resolveSoa(d),
  };
  const keys = Object.keys(calls);
  const settled = await Promise.allSettled(keys.map((k) => calls[k]()));
  const records = {};
  let missing = 0;
  settled.forEach((s, i) => {
    const k = keys[i];
    if (s.status === "fulfilled") {
      records[k] = k === "TXT" ? s.value.map((chunks) => chunks.join("")) : s.value;
      return;
    }
    const code = s.reason?.code;
    if (!EMPTY_CODES.has(code)) throw new Error(`dns ${k} lookup failed for ${d}: ${code ?? s.reason?.message}`);
    if (MISSING_CODES.has(code)) missing++;
    records[k] = k === "SOA" ? null : [];
  });
  return { domain: d, nxdomain: missing === keys.length, records, raw: JSON.stringify(records) };
}

const vcardFn = (entity) => entity?.vcardArray?.[1]?.find((p) => p[0] === "fn")?.[3] ?? null;
const EVENT_KEYS = { registration: "registration", expiration: "expiration", "last changed": "last_changed" };

export async function rdapLookup({ domain, fetchImpl, ...net }) {
  const d = normalizeDomain(domain);
  let data, raw;
  try {
    ({ data, raw } = await fetchJson(`https://rdap.org/domain/${d}`, { fetchImpl, label: "rdap.org", ...net }));
  } catch (e) {
    if (/\(HTTP 404\)/.test(e.message)) throw new Error(`no RDAP record for ${d} (not registered, or its registry has no RDAP)`);
    throw e;
  }
  const registrar = vcardFn((data.entities ?? []).find((e) => e.roles?.includes("registrar")));
  const events = {};
  for (const ev of data.events ?? []) {
    const key = EVENT_KEYS[ev.eventAction];
    if (key) events[key] = ev.eventDate;
  }
  return {
    domain: d,
    registrar,
    status: data.status ?? [],
    events,
    nameservers: (data.nameservers ?? []).map((n) => String(n.ldhName ?? "").toLowerCase()).filter(Boolean),
    raw,
  };
}

// crt.sh routinely takes 30-40 s for a domain query.
export const CRTSH_TIMEOUT_MS = 45000;

export async function certSearch({ domain, fetchImpl, cap = 500, ...net }) {
  const d = normalizeDomain(domain);
  const url = `https://crt.sh/?q=%25.${d}&output=json`;
  const { data, raw } = await fetchJson(url, { fetchImpl, label: "crt.sh", timeoutMs: CRTSH_TIMEOUT_MS, ...net });
  if (!Array.isArray(data)) throw new Error("crt.sh returned non-JSON");
  const names = new Set();
  const dates = [];
  const certs = new Set();
  for (const row of data) {
    certs.add(String(row?.serial_number ?? row?.id ?? certs.size));
    for (const n of String(row?.name_value ?? "").split("\n")) {
      const name = n.trim().toLowerCase();
      // Certificates can list email identities; those are people, not hosts.
      if (name && !name.includes("@")) names.add(name);
    }
    if (row?.not_before) dates.push(String(row.not_before));
  }
  dates.sort();
  const all = [...names].sort();
  return {
    domain: d,
    certificates: certs.size,
    names: all.slice(0, cap),
    truncated: all.length > cap,
    first_seen: dates[0] ?? null,
    last_seen: dates.at(-1) ?? null,
    raw,
  };
}

function waybackTarget(input) {
  const s = String(input ?? "").trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    let u;
    try {
      u = new URL(s);
    } catch {
      throw new Error(`invalid url: ${input}`);
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error(`invalid url: ${input}`);
    normalizeDomain(u.hostname);
    u.username = "";
    u.password = "";
    u.hash = "";
    return u.href;
  }
  return normalizeDomain(s);
}

export async function waybackSnapshots({ url, fetchImpl, limit = 50, ...net }) {
  const target = waybackTarget(url);
  const n = Math.min(Math.max(1, Math.trunc(Number(limit) || 50)), 1000);
  const q = new URLSearchParams({
    url: target,
    output: "json",
    limit: String(n),
    fl: "timestamp,original,statuscode,mimetype,digest",
    collapse: "digest",
  });
  const { data, raw } = await fetchJson(`https://web.archive.org/cdx/search/cdx?${q}`, {
    fetchImpl,
    label: "web.archive.org",
    ...net,
  });
  if (!Array.isArray(data)) throw new Error("web.archive.org returned non-JSON");
  const snapshots = data.slice(1).map(([timestamp, original, status]) => ({
    timestamp,
    original,
    status,
    archive_url: `https://web.archive.org/web/${timestamp}/${original}`,
  }));
  const stamps = snapshots.map((s) => s.timestamp).sort();
  // CDX returns oldest first; hitting the limit means later captures were not fetched.
  return {
    url: target,
    count: snapshots.length,
    truncated: snapshots.length >= n,
    first: stamps[0] ?? null,
    last: stamps.at(-1) ?? null,
    snapshots,
    raw,
  };
}
