import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { geocode, OSM_ATTRIBUTION } from "../server/places.mjs";

const body = () => readFile(new URL("./fixtures/nominatim-example.json", import.meta.url), "utf8");

test("parses results", async () => {
  let url;
  const raw = await body();
  const r = await geocode({ query: "Amsterdam", minGapMs: 0, fetchImpl: async (u) => ((url = u), new Response(raw)) });
  const q = new URL(url);
  assert.equal(q.origin + q.pathname, "https://nominatim.openstreetmap.org/search");
  assert.equal(q.searchParams.get("q"), "Amsterdam");
  assert.equal(q.searchParams.get("format"), "jsonv2");
  assert.equal(q.searchParams.get("limit"), "5");
  assert.equal(r.count, 2);
  assert.deepEqual(r.results[0], {
    display_name: "Amsterdam, North Holland, Netherlands",
    lat: 52.3730796,
    lon: 4.8924534,
    category: "boundary",
    type: "administrative",
    osm_type: "relation",
    osm_id: 2192363,
    boundingbox: [52.2781742, 52.4310638, 4.7287589, 5.0791619],
  });
  assert.equal(r.attribution, "Data © OpenStreetMap contributors, ODbL 1.0");
  assert.equal(OSM_ATTRIBUTION, r.attribution);
  assert.equal(r.raw, raw);
});

test("limit capped at 5", async () => {
  let url;
  await geocode({ query: "x", limit: 50, minGapMs: 0, fetchImpl: async (u) => ((url = u), new Response("[]")) });
  assert.equal(new URL(url).searchParams.get("limit"), "5");
});

test("empty result", async () => {
  const r = await geocode({ query: "nowhere-at-all", minGapMs: 0, fetchImpl: async () => new Response("[]") });
  assert.equal(r.count, 0);
  assert.deepEqual(r.results, []);
});

test("invalid query", async () => {
  for (const q of ["", "   ", "x".repeat(301)]) {
    await assert.rejects(geocode({ query: q, minGapMs: 0, fetchImpl: async () => new Response("[]") }), /invalid query/);
  }
});
