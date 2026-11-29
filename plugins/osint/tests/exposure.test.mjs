import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeTarget, codeSearch } from "../server/exposure.mjs";

const fixture = () => readFile(new URL("./fixtures/github-code-search.json", import.meta.url), "utf8");
let n = 0;
const opts = (fetchImpl, extra = {}) => ({ token: "t0k", minGapMs: 0, fetchImpl, ...extra, _n: n++ });

test("normalizeTarget", () => {
  assert.deepEqual(normalizeTarget("Example.COM"), { target: "example.com", type: "domain" });
  assert.deepEqual(normalizeTarget("Me@Example.com"), { target: "me@example.com", type: "email" });
  for (const bad of ['example.com" repo:x', "a@b.com OR c", "a@", "@b.com", ""]) {
    assert.throws(() => normalizeTarget(bad), /invalid target/, bad);
  }
});

test("codeSearch sends quoted query and auth", async () => {
  let url, init;
  await codeSearch({ target: "example.com", ...opts(async (u, i) => ((url = u), (init = i), new Response('{"total_count":0,"items":[]}'))) });
  const q = new URL(url);
  assert.equal(q.origin + q.pathname, "https://api.github.com/search/code");
  assert.equal(q.searchParams.get("q"), '"example.com"');
  assert.equal(q.searchParams.get("per_page"), "30");
  assert.equal(init.headers.authorization, "Bearer t0k");
  assert.equal(init.headers.accept, "application/vnd.github+json");
  assert.equal(init.headers["x-github-api-version"], "2022-11-28");
  assert.doesNotMatch(init.headers.accept, /text-match/);
});

test("codeSearch keeps only safe fields", async () => {
  const body = await fixture();
  const r = await codeSearch({ target: "example.com", ...opts(async () => new Response(body)) });
  assert.equal(r.items.length, 2);
  for (const it of r.items) assert.deepEqual(Object.keys(it).sort(), ["html_url", "path", "repository", "score", "sha"]);
  assert.equal(r.items[0].repository, "acme/app");
  assert.doesNotMatch(JSON.stringify(r), /AKIA-FAKE-SECRET/);
  assert.equal(r.type, "domain");
});

test("codeSearch flags incomplete and truncated", async () => {
  const body = JSON.parse(await fixture());
  body.total_count = 120;
  body.incomplete_results = true;
  const r = await codeSearch({ target: "example.com", ...opts(async () => new Response(JSON.stringify(body))) });
  assert.equal(r.total_count, 120);
  assert.equal(r.incomplete, true);
  assert.equal(r.truncated, true);
});

test("no token", async () => {
  let called = false;
  await assert.rejects(
    codeSearch({ target: "example.com", ...opts(async () => ((called = true), new Response("{}")), { token: undefined }) }),
    /needs a GitHub token/
  );
  assert.equal(called, false);
});

test("rate limit", async () => {
  const fetchImpl = async () =>
    new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1700000000" } });
  await assert.rejects(
    codeSearch({ target: "example.com", ...opts(fetchImpl) }),
    /rate limit reached; try again after 2023-11-14T22:13:20\.000Z/
  );
});

test("errors never include the token or body", async () => {
  const fetchImpl = async () => new Response('{"message":"Bad credentials t0k"}', { status: 401 });
  await assert.rejects(codeSearch({ target: "example.com", ...opts(fetchImpl) }), (e) => {
    assert.match(e.message, /HTTP 401/);
    assert.doesNotMatch(e.message, /t0k/);
    return true;
  });
});

test("secondary rate limit with retry-after", async () => {
  for (const status of [403, 429]) {
    const fetchImpl = async () => new Response("{}", { status, headers: { "retry-after": "60" } });
    await assert.rejects(codeSearch({ target: "example.com", ...opts(fetchImpl) }), /secondary rate limit; try again in 60 s/);
  }
});

test("primary rate limit without a usable reset", async () => {
  const fetchImpl = async () => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } });
  await assert.rejects(codeSearch({ target: "example.com", ...opts(fetchImpl) }), /^Error: GitHub rate limit reached$/);
});

test("code search never follows redirects and tolerates odd JSON", async () => {
  let init;
  const r = await codeSearch({ target: "example.com", ...opts(async (_u, i) => ((init = i), new Response('{"total_count":1,"items":[{"path":{"x":1},"html_url":"https://evil.test/x","repository":{"full_name":"a/b"},"sha":"s","score":1}]}'))) });
  assert.equal(init.redirect, "error");
  assert.equal(r.items[0].path, null);
  assert.equal(r.items[0].html_url, null);
  await assert.rejects(codeSearch({ target: "example.com", ...opts(async () => new Response("null")) }), /unexpected JSON/);
});
