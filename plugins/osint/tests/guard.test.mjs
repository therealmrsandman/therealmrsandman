import { test } from "node:test";
import assert from "node:assert/strict";
import { isPrivateAddress, checkTarget, parseRobots, robotsAllows } from "../server/guard.mjs";

const respond = (body, status = 200) => async () => new Response(body, { status });

test("isPrivateAddress", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["93.184.215.14", "2606:2800::1"]) assert.equal(isPrivateAddress(ip), false, ip);
});

test("checkTarget", async () => {
  const pub = async () => [{ address: "93.184.215.14", family: 4 }];
  await assert.rejects(checkTarget("ftp://x.test", { lookup: pub }), /invalid url/);
  await assert.rejects(checkTarget("http://127.0.0.1/", { lookup: pub }), /blocked private address/);
  await assert.rejects(checkTarget("http://[::1]/", { lookup: pub }), /blocked private address/);
  await assert.rejects(checkTarget("http://localhost/", { lookup: async () => [{ address: "127.0.0.1", family: 4 }] }), /blocked private address/);
  await assert.rejects(
    checkTarget("http://internal.test/", { lookup: async () => [{ address: "93.184.215.14", family: 4 }, { address: "10.0.0.5", family: 4 }] }),
    /blocked private address: internal\.test/
  );
  const u = await checkTarget("https://example.com/", { lookup: pub });
  assert.equal(u.href, "https://example.com/");
});

test("parseRobots longest match, allow over disallow", () => {
  const r = parseRobots("User-agent: *\nDisallow: /private\nAllow: /private/ok");
  assert.equal(r.allows("/private/x"), false);
  assert.equal(r.allows("/private/ok"), true);
  assert.equal(r.allows("/"), true);
});

test("parseRobots specific group wins over *", () => {
  const r = parseRobots("User-agent: *\nAllow: /\n\nUser-agent: osint-plugin\nDisallow: /");
  assert.equal(r.allows("/anything"), false);
});

test("parseRobots wildcards and end anchor", () => {
  const r = parseRobots("User-agent: *\nDisallow: /*.pdf$");
  assert.equal(r.allows("/a.pdf"), false);
  assert.equal(r.allows("/a.pdf?x"), true);
});

test("parseRobots empty Disallow allows all", () => {
  assert.equal(parseRobots("User-agent: *\nDisallow:").allows("/x"), true);
});

test("robotsAllows status handling", async () => {
  assert.equal(await robotsAllows("https://r404.test/a", { minGapMs: 0, fetchImpl: respond("nf", 404) }), true);
  assert.equal(await robotsAllows("https://r503.test/a", { minGapMs: 0, fetchImpl: respond("down", 503) }), false);
  assert.equal(await robotsAllows("https://rhtml.test/a", { minGapMs: 0, fetchImpl: respond("<html><body>hi</body></html>") }), true);
  assert.equal(await robotsAllows("https://rdis.test/a", { minGapMs: 0, fetchImpl: respond("User-agent: *\nDisallow: /") }), false);
});

test("robotsAllows caches per origin", async () => {
  let calls = 0;
  const fetchImpl = async () => (calls++, new Response("User-agent: *\nDisallow: /x"));
  assert.equal(await robotsAllows("https://cache.test/a", { minGapMs: 0, fetchImpl }), true);
  assert.equal(await robotsAllows("https://cache.test/x/1", { minGapMs: 0, fetchImpl }), false);
  assert.equal(calls, 1);
});

test("robots body capped at 500 KB", async () => {
  const body = "User-agent: *\n" + "# filler\n".repeat(60000) + "Disallow: /late\n";
  assert.ok(body.length > 500 * 1024);
  assert.equal(await robotsAllows("https://big.test/late", { minGapMs: 0, fetchImpl: respond(body) }), true);
});

test("robotsAllows retries after an unreachable robots.txt", async () => {
  let n = 0;
  const fetchImpl = async () => (n++ === 0 ? new Response("down", { status: 503 }) : new Response("User-agent: *\nAllow: /"));
  assert.equal(await robotsAllows("https://flaky.test/a", { minGapMs: 0, fetchImpl }), false);
  assert.equal(await robotsAllows("https://flaky.test/a", { minGapMs: 0, fetchImpl }), true);
});

test("IPv6 ranges that embed private IPv4 are blocked", () => {
  for (const ip of ["::7f00:1", "::127.0.0.1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "fec0::1"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
});

test("robots.txt redirects are not followed", async () => {
  let init;
  const fetchImpl = async (_u, i) => ((init = i), new Response("User-agent: *\nAllow: /"));
  await robotsAllows("https://noredir.test/a", { minGapMs: 0, fetchImpl });
  assert.equal(init.redirect, "manual");
});

test("robots.txt redirect: public hop followed, private hop refused", async () => {
  const lookup = async (h) => [{ address: h === "inner.test" ? "10.0.0.1" : "93.184.215.14", family: 4 }];
  const hop = (to) => async (u) =>
    u.includes("/robots.txt") && !u.startsWith(to) ? new Response("", { status: 301, headers: { location: `${to}/robots.txt` } }) : new Response("User-agent: *\nDisallow: /x");
  assert.equal(await robotsAllows("https://redir-a.test/ok", { minGapMs: 0, lookup, fetchImpl: hop("https://www.redir-a.test") }), true);
  assert.equal(await robotsAllows("https://redir-a.test/x", { minGapMs: 0, lookup, fetchImpl: hop("https://www.redir-a.test") }), false);
  assert.equal(await robotsAllows("https://redir-b.test/y", { minGapMs: 0, lookup, fetchImpl: hop("http://inner.test") }), false);
  assert.equal(await robotsAllows("https://redir-b.test/y", { minGapMs: 0, lookup, fetchImpl: async () => new Response("User-agent: *\nAllow: /") }), true);
});

test("robots matching compares percent-decoded paths", () => {
  const r = parseRobots("User-agent: *\nDisallow: /é\nDisallow: /a%20b");
  assert.equal(r.allows("/%C3%A9"), false);
  assert.equal(r.allows("/a%20b/c"), false);
  assert.equal(r.allows("/a b/c"), false);
});

test("robots cache expires", async () => {
  let n = 0;
  const fetchImpl = async () => (n++, new Response("User-agent: *\nAllow: /"));
  await robotsAllows("https://ttl.test/a", { minGapMs: 0, fetchImpl, ttlMs: 0 });
  await robotsAllows("https://ttl.test/a", { minGapMs: 0, fetchImpl, ttlMs: 0 });
  assert.equal(n, 2);
});
