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
    /rdap\.org unavailable \(HTTP 404\)/
  );
});
