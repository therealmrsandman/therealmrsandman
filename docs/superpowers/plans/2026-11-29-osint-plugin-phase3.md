# OSINT Plugin — Phase 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add browser capture and places: `page_capture`, `map_capture` and `geocode`. Each saves what it collected as evidence.

**Architecture:**
- `server/guard.mjs` decides whether a URL may be fetched at all. It checks the scheme, refuses private and loopback targets, and checks robots.txt.
- `server/capture.mjs` drives Playwright. The browser loader is injectable, so the tests use a fake browser.
- `server/places.mjs` wraps Nominatim through the existing `fetchJson` helper.
- `server/index.mjs` registers the three tools with the same validate → run → save → return pattern as phase 2.

**Tech Stack:** Node 22, `playwright` (optional, never bundled, found at runtime), and the existing net helper, SDK, zod and esbuild.

**Spec:** `docs/superpowers/specs/2026-11-29-osint-plugin-design.md` (phase 3). Phase 2 is on `claude/osint-plugin`.

## Global Constraints

- Playwright is optional. When it can't be loaded, `page_capture` and `map_capture` return `isError` with the text `page_capture needs Playwright: run "npm install -g playwright && npx playwright install chromium"`. `geocode` keeps working.
- `playwright` is marked external in the esbuild build and is never inlined.
- No logged-in scraping. Each capture uses a fresh browser context: no stored state, no cookies carried over, and the User-Agent `USER_AGENT` from `net.mjs`.
- Respect robots.txt (RFC 9309):
  - Matching uses the group for `osint-plugin`, falling back to `*`.
  - Allow and Disallow use longest-match, with `*` and `$` supported.
  - A 404 response means allowed.
  - A 5xx response, a timeout, or a network error means disallowed.
- Passive only: page and map capture refuse loopback, private, link-local and metadata targets. That covers `localhost`, 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10, `::1`, fc00::/7 and fe80::/10, plus any hostname that resolves to one of these.
- Nominatim usage policy:
  - Send the identifying User-Agent.
  - Allow at most 1 request per second per process (the net helper's 1000 ms gap).
  - Request no more than 5 results.
  - Every result carries `attribution: "Data © OpenStreetMap contributors, ODbL 1.0"`.
- Places, not people: `geocode` returns place data only (`display_name`, `lat`, `lon`, `category`, `type`, `osm_type`, `osm_id`, `boundingbox`). The skill forbids geocoding a private individual's home.
- The tests make no live network calls and launch no real browser in CI.

## Review Focus

1. **Redirect from an allowed page to a private address** (for example an open redirect to `http://169.254.169.254/`). The capture must block the redirected request, not only the first URL. Pin it with route interception: every request the page makes goes through `checkTarget`. Tested in Task 2 with the fake browser's route hook.
2. **A robots.txt that is huge, malformed, or served as HTML:** parse it line by line, ignore lines that aren't directives, and cap the body at 500 KB. An unparseable file falls back to allowed only when the response was 2xx and empty or had no groups. Tested in Task 1.
3. **A page that never finishes loading:** stop at a 30 s timeout with `timeout capturing <host>`, still close the browser, and save no evidence. Tested in Task 2.
4. **Very large page text or HTML:** cap the saved text at 2 MB and the HTML at 5 MB. Return an excerpt of at most 2,000 characters. Tested in Task 2.
5. **Nominatim returning `[]`:** the result is `count: 0`, not an error, and the evidence is still saved, because an empty result is a finding too. Tested in Task 3.

---

### Task 1: URL guard and robots.txt

**Files:**
- Create: `plugins/osint/server/guard.mjs`
- Test: `plugins/osint/tests/guard.test.mjs`

**Interfaces:**
- Consumes: `fetchText` and `USER_AGENT` from `net.mjs`.
- Produces:
  - `isPrivateAddress(ip: string): boolean`
  - `checkTarget(url: string, { lookup = dns.promises.lookup }): Promise<URL>`
    - Throws `invalid url: <url>` for a scheme other than http or https.
    - Throws `blocked private address: <host>` when the host is an IP literal that `isPrivateAddress` matches, or a name whose any resolved address it matches. Use `lookup(host, { all: true })`.
  - `parseRobots(text: string, agent = "osint-plugin"): { allows(path: string): boolean }`
  - `robotsAllows(url: string, { fetchImpl, ...net }): Promise<boolean>`
    - Fetches `<origin>/robots.txt` and caches the result per origin for the life of the process.
    - Uses `fetchText` with label `robots.txt`.
    - An HTTP 404 means allowed. Any other failure means disallowed.

- [ ] **Step 1: Write the failing tests**
  - `isPrivateAddress`:
    - true for `127.0.0.1`, `10.1.2.3`, `172.20.0.1`, `192.168.1.1`, `169.254.169.254`, `100.64.0.1`, `::1`, `fd00::1`, `fe80::1`, `::ffff:127.0.0.1`
    - false for `93.184.215.14` and `2606:2800::1`
  - `checkTarget`:
    - rejects `ftp://x.test` with `/invalid url/`
    - rejects `http://127.0.0.1/` with `/blocked private address/`
    - rejects `http://internal.test/` when the fake lookup returns `[{address:"10.0.0.5"}]`
    - resolves `https://example.com/` when the fake lookup returns a public address
  - `parseRobots`:
    - `User-agent: *\nDisallow: /private\nAllow: /private/ok` gives `/private/x` false, `/private/ok` true and `/` true.
    - A specific group `User-agent: osint-plugin\nDisallow: /` wins over `*`.
    - `Disallow: /*.pdf$` blocks `/a.pdf` but not `/a.pdf?x`.
    - An empty `Disallow:` allows everything.
  - `robotsAllows`:
    - a 404 gives true
    - a 503 gives false
    - an HTML body with no directives gives true
    - the second call to the same origin makes no fetch (cache)
  - `robots body capped`: a 2 MB body still parses, using only its first 500 KB.

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test tests/guard.test.mjs`
  Expected: `Cannot find module '../server/guard.mjs'`.

- [ ] **Step 3: Implement `server/guard.mjs`**

  Use `node:net` `isIP` and `BlockList` for the address ranges. Normalise IPv4-mapped IPv6 to IPv4 before checking.

- [ ] **Step 4: Run the tests to see them pass**

  Run: `cd plugins/osint && node --test tests/guard.test.mjs`
  Expected: `# fail 0`.

- [ ] **Step 5: Commit**: `osint: URL guard and robots.txt`.

### Task 2: Page and map capture

**Files:**
- Create: `plugins/osint/server/capture.mjs`
- Test: `plugins/osint/tests/capture.test.mjs`

**Interfaces:**
- Consumes:
  - `checkTarget` and `robotsAllows` from Task 1
  - `USER_AGENT` from `net.mjs`
- Produces:
  - `loadPlaywright(): Promise<object|null>`. Tries `import("playwright")`, then `createRequire(join(process.cwd(), "noop.js"))("playwright")`, then each directory in `NODE_PATH`. Returns `null` if none works.
  - `capturePage({ url, preset = "page", playwright, lookup, fetchImpl, timeoutMs = 30000 }): Promise<{ url, final_url, status, title, text, html, screenshot: Buffer, text_truncated: boolean, html_truncated: boolean }>`.
    - `preset: "page"` uses a 1280×900 viewport with a full-page screenshot.
    - `preset: "map"` uses a 1600×1000 viewport, a viewport-only screenshot, and waits an extra 3000 ms for tiles.
    - Before launch, it throws `robots.txt disallows <url>` when `robotsAllows` returns false.
    - Every request is routed through `page.route("**/*", …)`, which calls `checkTarget` and aborts any request to a blocked address. A blocked main-document navigation fails the capture with `blocked private address: <host>`.
    - It always closes the browser, in a `finally`.
    - It caps the text at 2 MB and the HTML at 5 MB.

- [ ] **Step 1: Write the failing tests** with a fake Playwright object. Its shape:
  - `chromium.launch() → browser`
  - `browser.newContext(opts) → context`, recording `opts.userAgent` and `opts.storageState`
  - `context.newPage() → page`, with `route`, `goto`, `title`, `content`, `innerText`, `screenshot`, `url` and `waitForTimeout`
  - `browser.close()`, setting `closed = true`

  The tests:
  - `captures text, html and screenshot`:
    - the fields come back from the fake
    - `context` got `userAgent === USER_AGENT` and no `storageState`
    - `closed === true`
  - `map preset uses 1600x1000 and waits for tiles`
  - `robots disallow stops before launch`: the fake `fetchImpl` returns a robots.txt with `Disallow: /`, so the test gets `/robots.txt disallows/` and `launch` is never called.
  - `redirect to private address is blocked`: the fake `goto` invokes the registered route handler with a request to `http://169.254.169.254/latest`. The capture rejects with `/blocked private address/`, and `closed === true`.
  - `timeout closes browser`: `goto` never resolves, `timeoutMs` is 50, the capture rejects with `/timeout capturing/`, and `closed === true`.
  - `large text is capped`: a 3 MB `innerText` gives a text length of 2 MB and `text_truncated === true`.
  - `missing playwright`: `capturePage({ playwright: null, … })` rejects with `/needs Playwright/`.

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test tests/capture.test.mjs`
  Expected: `Cannot find module '../server/capture.mjs'`.

- [ ] **Step 3: Implement `server/capture.mjs`**

- [ ] **Step 4: Run the tests to see them pass**

  Run: `cd plugins/osint && node --test tests/capture.test.mjs`
  Expected: `# fail 0`.

- [ ] **Step 5: Optional real-browser check** (local only, not CI)

  Use a one-line `node -e` that calls `capturePage` on `https://example.com/` with the real Playwright. Expected: the title is `Example Domain`. Note the result in the ledger.

- [ ] **Step 6: Commit**: `osint: page and map capture`.

### Task 3: Geocode

**Files:**
- Create: `plugins/osint/server/places.mjs`
- Create: `plugins/osint/tests/fixtures/nominatim-example.json`, holding 2 results in Nominatim `jsonv2` shape
- Test: `plugins/osint/tests/places.test.mjs`

**Interfaces:**
- Consumes: `fetchJson` from `net.mjs`.
- Produces: `geocode({ query, limit = 5, fetchImpl, ...net }): Promise<{ query, count, results: [{ display_name, lat: number, lon: number, category, type, osm_type, osm_id, boundingbox: number[] }], attribution, raw }>`.
  - URL: `https://nominatim.openstreetmap.org/search?q=<q>&format=jsonv2&limit=<min(limit,5)>`
  - Label: `nominatim`
  - An empty query, or one longer than 300 characters, throws `invalid query`.

- [ ] **Step 1: Write the failing tests**
  - `parses results`: `lat` and `lon` are numbers, only the listed fields are returned, `attribution` matches the constraint, and the URL has `format=jsonv2` with `limit=5`.
  - `limit capped at 5`: passing `limit: 50` puts `limit=5` in the URL.
  - `empty result`: `[]` gives `count: 0` and `results: []`.
  - `invalid query`: `""` and a 301-character string both reject with `/invalid query/`.

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test tests/places.test.mjs`
  Expected: `Cannot find module`.

- [ ] **Step 3: Implement `server/places.mjs`**

- [ ] **Step 4: Run the tests to see them pass**

  Run: `cd plugins/osint && node --test tests/places.test.mjs`
  Expected: `# fail 0`.

- [ ] **Step 5: Commit**: `osint: geocode via Nominatim`.

### Task 4: MCP tools, skill, README and bundle

**Files:**
- Modify:
  - `plugins/osint/server/index.mjs`
  - `plugins/osint/package.json` (add `--external:playwright` to `build`)
  - `plugins/osint/skills/osint/SKILL.md`
  - `plugins/osint/README.md`
  - `plugins/osint/dist/server.mjs` (rebuilt)
- Modify tests:
  - `plugins/osint/tests/server.test.mjs`
  - `plugins/osint/tests/bundle.test.mjs` (expects 10 tools)

**Interfaces:**
- Consumes: `capturePage` and `loadPlaywright` (Task 2), `geocode` (Task 3), `saveEvidence` and `assertCaseName`.
- Produces three MCP tools.

  `page_capture { case, url }` and `map_capture { case, url }` save three evidence items. Each item's `source` is the final URL.

  | Kind | Extension | Contents |
  |---|---|---|
  | `page-text` (or `map-text`) | `txt` | page text |
  | `page-html` (or `map-html`) | `html` | page HTML |
  | `screenshot` | `png` | screenshot |

  They return `{ url, final_url, status, title, excerpt (≤2000 chars), evidence_ids: { text, html, screenshot } }`.

  `geocode { case, query, limit? }` saves one item:
  - kind: `geocode`
  - extension: `json`
  - source: the Nominatim URL
  - summary: `nominatim: <count> results for "<query>"`

  It returns the parsed result without `raw`, plus `evidence_id`.

  In every tool, a failure saves nothing.

- [ ] **Step 1: Write the failing tests**
  - `lists the tools`: the 10 sorted names, adding `geocode`, `map_capture` and `page_capture`.
  - `capture tools reject private targets without a browser`: `page_capture` with `url: "http://127.0.0.1/"` gives `isError` and `/blocked private address/`, and `evidence_list` stays `[]`.
  - `bundle.test.mjs`: the expected count becomes 10.

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test 'tests/*.test.mjs'`
  Expected: the tool-list and bundle tests fail (7 tools found).

- [ ] **Step 3: Register the tools**

  The capture tools call `checkTarget` before `loadPlaywright`, so a private target fails fast even without Playwright installed.

- [ ] **Step 4: Update the skill and README**

  Skill:
  - Add a "Web pages" recipe: `wayback_snapshots`, then `page_capture`, then cite the text evidence.
  - Add a "Places" recipe: `geocode`, then `map_capture` of a public map or GIS viewer URL, then cite.
  - Add a hard rule: never geocode or capture a private individual's home.
  - Add a note that `page_capture` refuses pages that robots.txt disallows, and that this is not something to work around.
  - Move these tools to "available".

  README:
  - Add the tools to the table.
  - Add the Playwright install note.
  - Add the OSM attribution.

- [ ] **Step 5: Rebuild the bundle and run everything**

  Run: `cd plugins/osint && npm run build && node --test 'tests/*.test.mjs' && claude plugin validate .`
  Expected: `# fail 0`, then `Validation passed`.

- [ ] **Step 6: Commit**: `osint: capture and geocode tools`.
