// Passive domain lookups. Network and resolver are injectable so tests use fixtures.
import dns from "node:dns";
import { normalizeDomain, fetchJson } from "./net.mjs";

const EMPTY_CODES = new Set(["ENODATA", "ENOTFOUND", "NXDOMAIN", "ENONAME"]);
const MISSING_CODES = new Set(["ENOTFOUND", "NXDOMAIN", "ENONAME"]);

export async function dnsLookup({ domain, resolver = new dns.promises.Resolver() }) {
  const d = normalizeDomain(domain);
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
  const { data, raw } = await fetchJson(`https://rdap.org/domain/${d}`, { fetchImpl, label: "rdap.org", ...net });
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
