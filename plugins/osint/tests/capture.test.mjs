import { test } from "node:test";
import assert from "node:assert/strict";
import { capturePage } from "../server/capture.mjs";
import { USER_AGENT } from "../server/net.mjs";

const pub = async () => [{ address: "93.184.215.14", family: 4 }];
const robotsOk = async () => new Response("", { status: 404 });
let origin = 0;
const freshUrl = (path = "/") => `https://cap${++origin}.test${path}`;

function fakePlaywright({ goto, text = "Hello", html = "<html><body>Hello</body></html>", title = "Example" } = {}) {
  const state = { launched: false, closed: false, waited: 0 };
  const mainFrame = { main: true };
  const page = {
    mainFrame: () => mainFrame,
    _route: null,
    _url: null,
    async route(_pattern, handler) {
      this._route = handler;
    },
    async goto(url) {
      this._url = url;
      if (goto) return goto(this, url);
      return { status: () => 200 };
    },
    async title() {
      return title;
    },
    async content() {
      return html;
    },
    async innerText() {
      return text;
    },
    async screenshot(opts) {
      state.screenshotOpts = opts;
      return Buffer.from("PNG");
    },
    url() {
      return this._url;
    },
    async waitForTimeout(ms) {
      state.waited += ms;
    },
  };
  const pw = {
    chromium: {
      async launch() {
        state.launched = true;
        return {
          async newContext(opts) {
            state.contextOpts = opts;
            return {
              newPage: async () => page,
              routeWebSocket: async (_m, handler) => (state.wsHandler = handler),
            };
          },
          async close() {
            state.closed = true;
          },
        };
      },
    },
  };
  return { pw, state, page };
}

const routeRequest = async (page, url, nav = true, frame = page.mainFrame()) => {
  const r = { aborted: false, continued: false, fulfilled: null };
  await page._route({
    request: () => ({
      url: () => url,
      isNavigationRequest: () => nav,
      frame: () => frame,
      method: () => "GET",
      headers: () => ({ accept: "*/*" }),
      postDataBuffer: () => null,
    }),
    abort: async () => (r.aborted = true),
    continue: async () => (r.continued = true),
    fulfill: async (f) => (r.fulfilled = f),
  });
  return r;
};
const fakePinned = (calls = []) => async (req) => (calls.push(req), { status: 200, headers: { "content-type": "text/html" }, body: Buffer.from("ok") });

test("captures text, html and screenshot", async () => {
  const { pw, state } = fakePlaywright();
  const url = freshUrl("/a");
  const r = await capturePage({ url, playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: robotsOk, minGapMs: 0 });
  assert.equal(r.title, "Example");
  assert.equal(r.text, "Hello");
  assert.equal(r.html, "<html><body>Hello</body></html>");
  assert.equal(r.status, 200);
  assert.equal(r.final_url, url);
  assert.ok(Buffer.isBuffer(r.screenshot));
  assert.equal(state.contextOpts.userAgent, USER_AGENT);
  assert.equal(state.contextOpts.storageState, undefined);
  assert.deepEqual(state.contextOpts.viewport, { width: 1280, height: 900 });
  assert.equal(state.screenshotOpts.fullPage, true);
  assert.equal(state.closed, true);
});

test("map preset uses 1600x1000 and waits for tiles", async () => {
  const { pw, state } = fakePlaywright();
  await capturePage({ url: freshUrl(), preset: "map", playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: robotsOk, minGapMs: 0 });
  assert.deepEqual(state.contextOpts.viewport, { width: 1600, height: 1000 });
  assert.equal(state.screenshotOpts.fullPage, false);
  assert.equal(state.waited, 3000);
});

test("robots disallow stops before launch", async () => {
  const { pw, state } = fakePlaywright();
  await assert.rejects(
    capturePage({ url: freshUrl("/x"), playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: async () => new Response("User-agent: *\nDisallow: /"), minGapMs: 0 }),
    /robots\.txt disallows/
  );
  assert.equal(state.launched, false);
});

test("private target rejected before launch", async () => {
  const { pw, state } = fakePlaywright();
  await assert.rejects(capturePage({ url: "http://127.0.0.1/", playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: robotsOk, minGapMs: 0 }), /blocked private address/);
  assert.equal(state.launched, false);
});

test("redirect to private address is blocked", async () => {
  let sub;
  const { pw, state } = fakePlaywright({
    goto: async (page) => {
      sub = await routeRequest(page, "http://169.254.169.254/latest", true);
      throw new Error("net::ERR_BLOCKED_BY_CLIENT");
    },
  });
  await assert.rejects(capturePage({ url: freshUrl(), playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: robotsOk, minGapMs: 0 }), /blocked private address: 169\.254\.169\.254/);
  assert.equal(sub.aborted, true);
  assert.equal(state.closed, true);
});

test("private subresource is aborted but capture continues", async () => {
  let sub, data;
  const { pw } = fakePlaywright({
    goto: async (page) => {
      sub = await routeRequest(page, "http://10.0.0.1/pixel.png", false);
      data = await routeRequest(page, "data:image/png;base64,AAAA", false);
      return { status: () => 200 };
    },
  });
  const r = await capturePage({ url: freshUrl(), playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: robotsOk, minGapMs: 0 });
  assert.equal(sub.aborted, true);
  assert.equal(data.continued, true);
  assert.equal(r.title, "Example");
});

test("timeout closes browser", async () => {
  const { pw, state } = fakePlaywright({ goto: () => new Promise(() => {}) });
  await assert.rejects(
    capturePage({ url: freshUrl(), playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: robotsOk, minGapMs: 0, timeoutMs: 50 }),
    /timeout capturing cap\d+\.test/
  );
  assert.equal(state.closed, true);
});

test("large text is capped", async () => {
  const { pw } = fakePlaywright({ text: "x".repeat(3 * 1024 * 1024) });
  const r = await capturePage({ url: freshUrl(), playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: robotsOk, minGapMs: 0 });
  assert.equal(r.text.length, 2 * 1024 * 1024);
  assert.equal(r.text_truncated, true);
  assert.equal(r.html_truncated, false);
});

test("missing playwright", async () => {
  await assert.rejects(capturePage({ url: freshUrl(), playwright: null, lookup: pub, fetchImpl: robotsOk, minGapMs: 0 }), /needs Playwright/);
});

test("loadPlaywright finds a package in a global node_modules folder", async () => {
  const { loadPlaywright, playwrightBases } = await import("../server/capture.mjs");
  const { mkdtemp, mkdir, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = join(await mkdtemp(join(tmpdir(), "osint-pw-")), "node_modules");
  await mkdir(join(root, "playwright"), { recursive: true });
  await writeFile(join(root, "playwright", "package.json"), '{"name":"playwright","main":"index.js"}');
  await writeFile(join(root, "playwright", "index.js"), 'module.exports = { chromium: "fake-from-global" };');
  const pw = await loadPlaywright({ bases: [root] });
  assert.equal(pw?.chromium, "fake-from-global");
  const bases = await playwrightBases();
  const { execFileSync } = await import("node:child_process");
  const globalRoot = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim();
  assert.ok(bases.includes(globalRoot), `npm root -g (${globalRoot}) missing from ${bases}`);
});

test("websockets and service workers are blocked", async () => {
  const { pw, state } = fakePlaywright();
  await capturePage({ url: freshUrl(), playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: robotsOk, minGapMs: 0 });
  assert.equal(state.contextOpts.serviceWorkers, "block");
  const ws = { closed: false, connected: false, url: () => "ws://127.0.0.1:8471/ws", close: async () => (ws.closed = true), connectToServer: () => (ws.connected = true) };
  await state.wsHandler(ws);
  assert.equal(ws.closed, true);
  assert.equal(ws.connected, false);
});

test("requests go to the checked address, not a second DNS answer", async () => {
  const calls = [];
  let sub;
  const { pw } = fakePlaywright({
    goto: async (page) => {
      sub = await routeRequest(page, "https://cdn.test/app.js", false);
      return { status: () => 200 };
    },
  });
  await capturePage({ url: freshUrl(), playwright: pw, fetchPinned: fakePinned(calls), lookup: pub, fetchImpl: robotsOk, minGapMs: 0 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://cdn.test/app.js");
  assert.equal(calls[0].address, "93.184.215.14");
  assert.equal(sub.continued, false);
  assert.equal(sub.fulfilled.status, 200);
  assert.equal(String(sub.fulfilled.body), "ok");
});

test("a dead or private iframe does not fail the capture", async () => {
  let sub;
  const { pw } = fakePlaywright({
    goto: async (page) => {
      sub = await routeRequest(page, "http://10.0.0.9/frame", true, { main: false });
      return { status: () => 200 };
    },
  });
  const r = await capturePage({ url: freshUrl(), playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: robotsOk, minGapMs: 0 });
  assert.equal(sub.aborted, true);
  assert.equal(r.title, "Example");
});

test("browser launch counts toward the timeout", async () => {
  const pw = { chromium: { launch: () => new Promise(() => {}) } };
  await assert.rejects(
    capturePage({ url: freshUrl(), playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl: robotsOk, minGapMs: 0, timeoutMs: 50 }),
    /timeout capturing/
  );
});

test("robots.txt of the final URL after a redirect is respected", async () => {
  const { pw } = fakePlaywright({
    goto: async (page) => {
      page._url = "https://landing-disallowed.test/private";
      return { status: () => 200 };
    },
  });
  const fetchImpl = async (u) =>
    u.startsWith("https://landing-disallowed.test") ? new Response("User-agent: *\nDisallow: /") : new Response("", { status: 404 });
  await assert.rejects(
    capturePage({ url: freshUrl(), playwright: pw, fetchPinned: fakePinned(), lookup: pub, fetchImpl, minGapMs: 0 }),
    /robots\.txt disallows https:\/\/landing-disallowed\.test\/private/
  );
});
