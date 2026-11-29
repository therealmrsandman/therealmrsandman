// Page and map capture with Playwright (optional). Fresh context per capture: no stored logins.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { join, delimiter } from "node:path";
import { checkTarget, robotsAllows } from "./guard.mjs";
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
  if (globalRoot === undefined) {
    try {
      globalRoot = execFileSync("npm", ["root", "-g"], { encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
    } catch {
      globalRoot = null;
    }
  }
  return globalRoot;
}

// Where to look for an installed playwright: the project, NODE_PATH, and npm's global folder
// (the plugin itself ships no node_modules, so a plain import usually fails).
export function playwrightBases() {
  return [process.cwd(), ...(process.env.NODE_PATH ?? "").split(delimiter).filter(Boolean), npmGlobalRoot()].filter(Boolean);
}

export async function loadPlaywright({ bases } = {}) {
  if (!bases) {
    try {
      return await import("playwright");
    } catch {}
  }
  for (const base of bases ?? playwrightBases()) {
    try {
      return createRequire(join(base, "noop.js"))("playwright");
    } catch {}
  }
  return null;
}

const cap = (s, max) => (s.length > max ? [s.slice(0, max), true] : [s, false]);

export async function capturePage({ url, preset = "page", playwright, lookup, fetchImpl, timeoutMs = 30000, ...net }) {
  const p = PRESETS[preset];
  if (!p) throw new Error(`unknown preset: ${preset}`);
  const u = await checkTarget(url, { lookup });
  if (!(await robotsAllows(u.href, { fetchImpl, ...net }))) throw new Error(`robots.txt disallows ${u.href}`);
  const pw = playwright === undefined ? await loadPlaywright() : playwright;
  if (!pw?.chromium) throw new Error(NEEDS_PLAYWRIGHT);

  const browser = await pw.chromium.launch();
  let timer;
  try {
    const work = (async () => {
      const context = await browser.newContext({ userAgent: USER_AGENT, viewport: p.viewport });
      const page = await context.newPage();
      let blockedNav = null;
      // Every request (redirects included) is re-checked, so a public page cannot pull in private targets.
      await page.route("**/*", async (route) => {
        const req = route.request();
        const reqUrl = req.url();
        if (/^(data|blob):/i.test(reqUrl)) return route.continue();
        try {
          await checkTarget(reqUrl, { lookup });
          return route.continue();
        } catch (e) {
          if (req.isNavigationRequest()) blockedNav ??= e;
          return route.abort("blockedbyclient");
        }
      });
      let resp;
      try {
        resp = await page.goto(u.href, { waitUntil: "load", timeout: timeoutMs });
      } catch (e) {
        throw blockedNav ?? e;
      }
      if (blockedNav) throw blockedNav;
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
    work.catch(() => {}); // after a timeout the abandoned work may still reject
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
    await browser.close().catch(() => {});
  }
}
