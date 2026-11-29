#!/usr/bin/env node
// Weekly live smoke test: each lookup once against real services. Not part of npm test.
// Usage: node scripts/live-smoke.mjs   (exit 1 if any lookup fails)
import { dnsLookup, rdapLookup, certSearch, waybackSnapshots } from "../server/domain.mjs";
import { geocode } from "../server/places.mjs";
import { capturePage } from "../server/capture.mjs";

const checks = [
  ["dns_lookup", () => dnsLookup({ domain: "example.com" }), (r) => r.records.A.length > 0],
  ["rdap_lookup", () => rdapLookup({ domain: "example.com" }), (r) => !!r.events.registration],
  ["cert_search", () => certSearch({ domain: "example.com" }), (r) => r.certificates > 0],
  ["wayback_snapshots", () => waybackSnapshots({ url: "example.com", limit: 5 }), (r) => r.count > 0],
  ["geocode", () => geocode({ query: "Amsterdam Centraal" }), (r) => r.count > 0],
  ["page_capture", () => capturePage({ url: "https://example.com/" }), (r) => r.status === 200 && /Example Domain/.test(r.title)],
];

let failed = 0;
for (const [name, run, ok] of checks) {
  let msg = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const r = await run();
      if (ok(r)) {
        msg = "";
        break;
      }
      msg = "unexpected empty result";
    } catch (e) {
      msg = e.message;
    }
  }
  if (msg) failed++;
  console.log(`${msg ? "FAIL" : "ok  "} ${name}${msg ? `: ${msg}` : ""}`);
}
console.log(failed ? `${failed} of ${checks.length} lookups failed` : `all ${checks.length} lookups passed`);
process.exit(failed ? 1 : 0);
