import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dnsLookup, rdapLookup } from "../server/domain.mjs";

const fixture = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const respond = (body, status = 200) => async () => new Response(body, { status });
const err = (code) => Object.assign(new Error(code), { code });
const METHODS = ["resolve4", "resolve6", "resolveCname", "resolveMx", "resolveNs", "resolveTxt", "resolveSoa"];
const resolverWith = (impl, fallback) =>
  Object.fromEntries(METHODS.map((m) => [m, impl[m] ?? (async () => { throw err(fallback); })]));

test("dnsLookup collects record types", async () => {
  const resolver = resolverWith(
    { resolve4: async () => ["93.184.215.14"], resolveMx: async () => [{ exchange: "mx.example.com", priority: 10 }] },
    "ENODATA"
  );
  const r = await dnsLookup({ domain: "Example.com", resolver });
  assert.equal(r.domain, "example.com");
  assert.equal(r.nxdomain, false);
  assert.deepEqual(r.records.A, ["93.184.215.14"]);
  assert.deepEqual(r.records.MX, [{ exchange: "mx.example.com", priority: 10 }]);
  for (const k of ["AAAA", "CNAME", "NS", "TXT"]) assert.deepEqual(r.records[k], [], k);
  assert.equal(r.records.SOA, null);
  assert.deepEqual(JSON.parse(r.raw), r.records);
});

test("dnsLookup NXDOMAIN", async () => {
  const r = await dnsLookup({ domain: "nope.example", resolver: resolverWith({}, "ENOTFOUND") });
  assert.equal(r.nxdomain, true);
  assert.deepEqual(r.records.A, []);
  assert.equal(r.records.SOA, null);
});

test("dnsLookup propagates other errors", async () => {
  const resolver = resolverWith({ resolve4: async () => { throw err("ESERVFAIL"); } }, "ENODATA");
  await assert.rejects(dnsLookup({ domain: "example.com", resolver }), /ESERVFAIL/);
});

test("dnsLookup flattens TXT chunks", async () => {
  const resolver = resolverWith({ resolveTxt: async () => [["v=spf1 ", "-all"]] }, "ENODATA");
  const r = await dnsLookup({ domain: "example.com", resolver });
  assert.deepEqual(r.records.TXT, ["v=spf1 -all"]);
});

test("rdapLookup parses fixture without exposing contacts", async () => {
  const body = await fixture("rdap-example.json");
  const r = await rdapLookup({ domain: "example.com", fetchImpl: respond(body), minGapMs: 0 });
  assert.equal(r.registrar, "Example Registrar, Inc.");
  assert.deepEqual(r.events, {
    registration: "1995-08-14T04:00:00Z",
    expiration: "2026-08-13T04:00:00Z",
    last_changed: "2025-08-14T07:01:39Z",
  });
  assert.deepEqual(r.status, ["client delete prohibited", "client transfer prohibited"]);
  assert.deepEqual(r.nameservers, ["a.iana-servers.net", "b.iana-servers.net"]);
  const { raw, ...shown } = r;
  assert.equal(raw, body);
  const text = JSON.stringify(shown);
  assert.doesNotMatch(text, /Jane Placeholder/);
  assert.doesNotMatch(text, /private\.test/);
});

test("rdapLookup 404", async () => {
  await assert.rejects(
    rdapLookup({ domain: "example.com", fetchImpl: respond("not found", 404), minGapMs: 0 }),
    /no RDAP record for example\.com/
  );
});

test("certSearch dedupes and sorts names", async () => {
  const { certSearch } = await import("../server/domain.mjs");
  let url;
  const body = await fixture("crtsh-example.json");
  const r = await certSearch({ domain: "Example.com", minGapMs: 0, fetchImpl: async (u) => ((url = u), new Response(body)) });
  assert.equal(url, "https://crt.sh/?q=%25.example.com&output=json");
  assert.deepEqual(r.names, ["*.example.com", "example.com", "mail.example.com", "www.example.com"]);
  assert.equal(r.certificates, 4);
  assert.equal(r.truncated, false);
  assert.equal(r.first_seen, "2024-03-01T00:00:00");
  assert.equal(r.last_seen, "2026-02-02T00:00:00");
  assert.equal(r.raw, body);
});

test("certSearch caps names", async () => {
  const { certSearch } = await import("../server/domain.mjs");
  const rows = Array.from({ length: 600 }, (_, i) => ({ name_value: `h${i}.example.com`, not_before: "2025-01-01T00:00:00" }));
  const body = JSON.stringify(rows);
  const r = await certSearch({ domain: "example.com", minGapMs: 0, fetchImpl: respond(body) });
  assert.equal(r.names.length, 500);
  assert.equal(r.truncated, true);
  assert.equal(r.certificates, 600);
  assert.equal(JSON.parse(r.raw).length, 600);
});

test("certSearch empty array", async () => {
  const { certSearch } = await import("../server/domain.mjs");
  const r = await certSearch({ domain: "example.com", minGapMs: 0, fetchImpl: respond("[]") });
  assert.equal(r.certificates, 0);
  assert.deepEqual(r.names, []);
  assert.equal(r.first_seen, null);
  assert.equal(r.last_seen, null);
});

test("certSearch HTML body", async () => {
  const { certSearch } = await import("../server/domain.mjs");
  await assert.rejects(certSearch({ domain: "example.com", minGapMs: 0, fetchImpl: respond("<html>busy</html>") }), /crt\.sh returned non-JSON/);
});

test("waybackSnapshots parses CDX", async () => {
  const { waybackSnapshots } = await import("../server/domain.mjs");
  let url;
  const body = await fixture("cdx-example.json");
  const r = await waybackSnapshots({ url: "Example.com", minGapMs: 0, fetchImpl: async (u) => ((url = u), new Response(body)) });
  const q = new URL(url);
  assert.equal(q.origin + q.pathname, "https://web.archive.org/cdx/search/cdx");
  assert.equal(q.searchParams.get("url"), "example.com");
  assert.equal(q.searchParams.get("limit"), "50");
  assert.equal(q.searchParams.get("collapse"), "digest");
  assert.equal(r.count, 3);
  assert.equal(r.first, "20020120142510");
  assert.equal(r.last, "20260115093000");
  assert.deepEqual(r.snapshots[0], {
    timestamp: "20020120142510",
    original: "http://example.com:80/",
    status: "200",
    archive_url: "https://web.archive.org/web/20020120142510/http://example.com:80/",
  });
  assert.equal(r.raw, body);
});

test("waybackSnapshots accepts an https URL", async () => {
  const { waybackSnapshots } = await import("../server/domain.mjs");
  let url;
  await waybackSnapshots({ url: "https://example.com/about", minGapMs: 0, fetchImpl: async (u) => ((url = u), new Response("[]")) });
  assert.equal(new URL(url).searchParams.get("url"), "https://example.com/about");
});

test("waybackSnapshots header-only or empty", async () => {
  const { waybackSnapshots } = await import("../server/domain.mjs");
  for (const body of ["[]", '[["timestamp","original","statuscode","mimetype","digest"]]']) {
    const r = await waybackSnapshots({ url: "example.com", minGapMs: 0, fetchImpl: respond(body) });
    assert.equal(r.count, 0);
    assert.deepEqual(r.snapshots, []);
    assert.equal(r.first, null);
  }
});

test("waybackSnapshots rejects non-http URL", async () => {
  const { waybackSnapshots } = await import("../server/domain.mjs");
  await assert.rejects(waybackSnapshots({ url: "ftp://x.test", minGapMs: 0, fetchImpl: respond("[]") }), /invalid url/);
});

test("certSearch gives crt.sh a longer default timeout", async () => {
  const { CRTSH_TIMEOUT_MS } = await import("../server/domain.mjs");
  assert.equal(CRTSH_TIMEOUT_MS, 45000);
});

test("waybackSnapshots flags a limit-capped result as truncated", async () => {
  const { waybackSnapshots } = await import("../server/domain.mjs");
  const body = await fixture("cdx-example.json");
  const capped = await waybackSnapshots({ url: "example.com", limit: 3, minGapMs: 0, fetchImpl: respond(body) });
  assert.equal(capped.truncated, true);
  const full = await waybackSnapshots({ url: "example.com", limit: 50, minGapMs: 0, fetchImpl: respond(body) });
  assert.equal(full.truncated, false);
});

test("certSearch drops email identities from names", async () => {
  const { certSearch } = await import("../server/domain.mjs");
  const body = JSON.stringify([{ name_value: "person@sub.example.com\nsub.example.com", not_before: "2025-01-01T00:00:00" }]);
  const r = await certSearch({ domain: "example.com", minGapMs: 0, fetchImpl: respond(body) });
  assert.deepEqual(r.names, ["sub.example.com"]);
});

test("waybackSnapshots strips credentials and fragment from URLs", async () => {
  const { waybackSnapshots } = await import("../server/domain.mjs");
  let url;
  const r = await waybackSnapshots({
    url: "https://user:secret@example.com/a#frag",
    minGapMs: 0,
    fetchImpl: async (u) => ((url = u), new Response("[]")),
  });
  assert.equal(new URL(url).searchParams.get("url"), "https://example.com/a");
  assert.equal(r.url, "https://example.com/a");
  assert.doesNotMatch(url, /secret/);
});

test("certSearch counts unique certificates by serial", async () => {
  const { certSearch } = await import("../server/domain.mjs");
  const body = JSON.stringify([
    { serial_number: "aa", name_value: "a.example.com", not_before: "2025-01-01T00:00:00" },
    { serial_number: "aa", name_value: "a.example.com", not_before: "2025-01-01T00:00:00" },
    { serial_number: "bb", name_value: "b.example.com", not_before: "2025-02-01T00:00:00" },
  ]);
  const r = await certSearch({ domain: "example.com", minGapMs: 0, fetchImpl: respond(body) });
  assert.equal(r.certificates, 2);
});

test("dnsLookup accepts _dmarc names and Unicode domains", async () => {
  const seen = [];
  const resolver = Object.fromEntries(METHODS.map((m) => [m, async (d) => (seen.push(d), Promise.reject(err("ENODATA")))]));
  const a = await dnsLookup({ domain: "_dmarc.Example.com", resolver });
  assert.equal(a.domain, "_dmarc.example.com");
  const b = await dnsLookup({ domain: "exämple.com", resolver });
  assert.equal(b.domain, "xn--exmple-cua.com");
});

test("rdapLookup 404 says no record", async () => {
  await assert.rejects(rdapLookup({ domain: "example.com", fetchImpl: respond("nf", 404), minGapMs: 0 }), /no RDAP record for example\.com/);
});
