import { test } from "node:test";
import assert from "node:assert/strict";
import { USER_AGENT, normalizeDomain, fetchText, fetchJson } from "../server/net.mjs";

const respond = (body, status = 200) => async () => new Response(body, { status });

test("normalizeDomain lowercases, trims and strips trailing dot", () => {
  assert.equal(normalizeDomain(" Example.COM. "), "example.com");
  assert.equal(normalizeDomain("sub.example.co.uk"), "sub.example.co.uk");
});

test("normalizeDomain rejects non-hostnames", () => {
  for (const bad of ["https://example.com", "example.com/path", "example.com:443", "exa mple.com", "localhost", ""]) {
    assert.throws(() => normalizeDomain(bad), /invalid domain/, bad);
  }
});

test("sends the User-Agent", async () => {
  let ua;
  await fetchText("https://ua.test/x", {
    minGapMs: 0,
    fetchImpl: async (_u, init) => {
      ua = init.headers["user-agent"];
      return new Response("ok");
    },
  });
  assert.equal(ua, USER_AGENT);
  assert.doesNotMatch(USER_AGENT, /@/);
});

test("non-2xx throws with label and status", async () => {
  await assert.rejects(
    fetchText("https://crt.sh/?q=x", { minGapMs: 0, label: "crt.sh", fetchImpl: respond("bad", 502) }),
    /crt\.sh unavailable \(HTTP 502\)/
  );
});

test("timeout", async () => {
  const hang = (_u, init) =>
    new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(init.signal.reason)));
  await assert.rejects(
    fetchText("https://example.test/slow", { minGapMs: 0, timeoutMs: 50, fetchImpl: hang }),
    /timeout fetching example\.test/
  );
});

test("rate gap per host", async () => {
  const starts = [];
  const fetchImpl = async (u) => {
    starts.push([new URL(u).host, Date.now()]);
    return new Response("ok");
  };
  await fetchText("https://gap.test/1", { minGapMs: 200, fetchImpl });
  await fetchText("https://gap.test/2", { minGapMs: 200, fetchImpl });
  const t0 = Date.now();
  await fetchText("https://other-gap.test/1", { minGapMs: 200, fetchImpl });
  assert.ok(starts[1][1] - starts[0][1] >= 190, `gap ${starts[1][1] - starts[0][1]}`);
  assert.ok(Date.now() - t0 < 150);
});

test("fetchJson parses and rejects non-JSON", async () => {
  const { data, raw } = await fetchJson("https://j.test/a", { minGapMs: 0, fetchImpl: respond('{"a":1}') });
  assert.deepEqual(data, { a: 1 });
  assert.equal(raw, '{"a":1}');
  await assert.rejects(fetchJson("https://j.test/b", { minGapMs: 0, label: "crt.sh", fetchImpl: respond("<html>") }), /crt\.sh returned non-JSON/);
  await assert.rejects(fetchJson("https://j.test/c", { minGapMs: 0, fetchImpl: respond("") }), /returned non-JSON/);
});

test("caller headers cannot replace the User-Agent", async () => {
  for (const key of ["user-agent", "User-Agent"]) {
    let ua;
    await fetchText(`https://ua-override-${key.length}${key[0]}.test/`, {
      minGapMs: 0,
      headers: { [key]: "evil" },
      fetchImpl: async (_u, init) => ((ua = new Headers(init.headers).get("user-agent")), new Response("ok")),
    });
    assert.equal(ua, USER_AGENT, key);
  }
});

test("fetchText enforces maxBytes while reading", async () => {
  const big = new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(64 * 1024)); } }));
  await assert.rejects(fetchText("https://huge.test/", { minGapMs: 0, maxBytes: 256 * 1024, fetchImpl: async () => big }), /response too large/);
  const t = await fetchText("https://small.test/", { minGapMs: 0, maxBytes: 10, truncate: true, fetchImpl: async () => new Response("0123456789abcdef") });
  assert.equal(t, "0123456789");
});

test("rate gap also applies to the host a redirect lands on", async () => {
  const starts = [];
  const fetchImpl = async (u, init) => {
    starts.push([new URL(u).host, Date.now()]);
    if (u === "https://hop-a.test/") return new Response("", { status: 302, headers: { location: "https://hop-b.test/x" } });
    return new Response("ok");
  };
  await fetchText("https://hop-b.test/warm", { minGapMs: 200, fetchImpl });
  const body = await fetchText("https://hop-a.test/", { minGapMs: 200, fetchImpl });
  assert.equal(body, "ok");
  const b = starts.filter(([h]) => h === "hop-b.test").map(([, t]) => t);
  assert.equal(b.length, 2);
  assert.ok(b[1] - b[0] >= 190, `gap ${b[1] - b[0]}`);
});

test("redirect loops stop after 5 hops", async () => {
  const fetchImpl = async () => new Response("", { status: 302, headers: { location: "https://loop.test/" } });
  await assert.rejects(fetchText("https://loop.test/", { minGapMs: 0, fetchImpl }), /too many redirects/);
});
