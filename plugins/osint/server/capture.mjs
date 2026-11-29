// Page and map capture with Playwright (optional). Fresh context per capture: no stored logins.
import { createRequire } from "node:module";
import { execFile } from "node:child_process";
import { join, delimiter } from "node:path";
import http from "node:http";
import https from "node:https";
import { checkTarget, resolveTarget, robotsAllows } from "./guard.mjs";
import { USER_AGENT } from "./net.mjs";

export const NEEDS_PLAYWRIGHT =
  'page_capture needs Playwright: run "npm install -g playwright && npx playwright install chromium"';
const TEXT_MAX = 2 * 1024 * 1024;
const HTML_MAX = 5 * 1024 * 1024;
const PRESETS = {
  page: { viewport: { width: 1280, height: 900 }, fullPage: true, settleMs: 0 },
  map: { viewport: { width: 1600, height: 1000 }, fullPage: false, settleMs: 3000 },
};

let globalRoot;
function npmGlobalRoot() {
  globalRoot ??= new Promise((resolve) =>
    execFile("npm", ["root", "-g"], { encoding: "utf8", timeout: 10000 }, (err, out) => resolve(err ? null : out.trim() || null))
  );
  return globalRoot;
}

// Where to look for an installed playwright: the project, NODE_PATH, and npm's global folder
// (the plugin itself ships no node_modules, so a plain import usually fails).
export async function playwrightBases() {
  return [process.cwd(), ...(process.env.NODE_PATH ?? "").split(delimiter).filter(Boolean), await npmGlobalRoot()].filter(Boolean);
}

export async function loadPlaywright({ bases } = {}) {
  if (!bases) {
    try {
      return await import("playwright");
    } catch {}
  }
  for (const base of bases ?? (await playwrightBases())) {
    try {
      return createRequire(join(base, "noop.js"))("playwright");
    } catch {}
  }
  return null;
}

const RESOURCE_MAX = 25 * 1024 * 1024;
const HOP_HEADERS = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "host", "accept-encoding"]);

// Fetch one browser request ourselves, connecting to the already-checked IP (no second DNS lookup,
// so DNS rebinding cannot swap in a private address). Redirects are not followed here: the 3xx goes
// back to the browser, whose next request is routed and checked again.
export function pinnedFetch({ url, method, headers, body, address, family, timeoutMs = 20000 }) {
  const u = new URL(url);
  const mod = u.protocol === "https:" ? https : http;
  const hdrs = Object.fromEntries(Object.entries(headers ?? {}).filter(([k]) => !HOP_HEADERS.has(k.toLowerCase())));
  hdrs["accept-encoding"] = "identity";
  return new Promise((resolve, reject) => {
    const req = mod.request(
      u,
      {
        method,
        headers: hdrs,
        servername: u.hostname,
        lookup: (_h, opts, cb) => (opts?.all ? cb(null, [{ address, family }]) : cb(null, address, family)),
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on("data", (c) => {
          size += c.length;
          if (size > RESOURCE_MAX) return req.destroy(new Error("resource too large"));
          chunks.push(c);
        });
        res.on("end", () => {
          const out = {};
          for (const [k, v] of Object.entries(res.headers)) if (!HOP_HEADERS.has(k)) out[k] = Array.isArray(v) ? v.join(", ") : String(v);
          resolve({ status: res.statusCode, headers: out, body: Buffer.concat(chunks) });
        });
        res.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

const cap = (s, max) => (s.length > max ? [s.slice(0, max), true] : [s, false]);

export async function capturePage({ url, preset = "page", playwright, lookup, fetchImpl, fetchPinned = pinnedFetch, timeoutMs = 30000, ...net }) {
  const p = PRESETS[preset];
  if (!p) throw new Error(`unknown preset: ${preset}`);
  const u = await checkTarget(url, { lookup });
  if (!(await robotsAllows(u.href, { fetchImpl, ...net }))) throw new Error(`robots.txt disallows ${u.href}`);
  const pw = playwright === undefined ? await loadPlaywright() : playwright;
  if (!pw?.chromium) throw new Error(NEEDS_PLAYWRIGHT);

  let browser = null;
  let timer;
  try {
    const work = (async () => {
      browser = await pw.chromium.launch();
      const context = await browser.newContext({ userAgent: USER_AGENT, viewport: p.viewport, serviceWorkers: "block" });
      // WebSockets bypass page.route; a capture never needs them, so refuse them all.
      if (context.routeWebSocket) await context.routeWebSocket(/.*/, (ws) => ws.close());
      const page = await context.newPage();
      let blockedNav = null;
      // Every request (redirects included) is checked and then fetched by us at the checked IP.
      await page.route("**/*", async (route) => {
        const req = route.request();
        const reqUrl = req.url();
        if (/^(data|blob):/i.test(reqUrl)) return route.continue();
        const mainNav = req.isNavigationRequest() && (!req.frame || req.frame() === page.mainFrame());
        let target;
        try {
          target = await resolveTarget(reqUrl, { lookup });
        } catch (e) {
          if (mainNav) blockedNav ??= e;
          return route.abort("blockedbyclient");
        }
        try {
          const r = await fetchPinned({
            url: reqUrl,
            method: req.method?.() ?? "GET",
            headers: req.headers?.() ?? {},
            body: req.postDataBuffer?.() ?? null,
            address: target.address,
            family: target.family,
          });
          return route.fulfill({ status: r.status, headers: r.headers, body: r.body });
        } catch {
          return route.abort("failed");
        }
      });
      let resp;
      try {
        resp = await page.goto(u.href, { waitUntil: "load", timeout: timeoutMs });
      } catch (e) {
        throw blockedNav ?? e;
      }
      if (blockedNav) throw blockedNav;
      // A redirect can land on another origin or path: honour that page's robots.txt too.
      const landed = page.url();
      if (landed && landed !== u.href && /^https?:/i.test(landed) && !(await robotsAllows(landed, { fetchImpl, ...net })))
        throw new Error(`robots.txt disallows ${landed}`);
      if (p.settleMs) await page.waitForTimeout(p.settleMs);
      const [title, rawHtml, rawText, screenshot] = [
        await page.title(),
        await page.content(),
        await page.innerText("body").catch(() => ""),
        await page.screenshot({ fullPage: p.fullPage, type: "png" }),
      ];
      const [text, text_truncated] = cap(rawText ?? "", TEXT_MAX);
      const [html, html_truncated] = cap(rawHtml ?? "", HTML_MAX);
      return { url: u.href, final_url: page.url(), status: resp?.status?.() ?? null, title, text, html, screenshot, text_truncated, html_truncated };
    })();
    const timeout = new Promise((_r, rej) => {
      timer = setTimeout(() => rej(new Error(`timeout capturing ${u.hostname}`)), timeoutMs);
    });
    // After a timeout the abandoned work may still finish launching: close that browser too.
    work.catch(() => {}).finally(() => browser?.close().catch(() => {}));
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
    await browser?.close().catch(() => {});
  }
}
