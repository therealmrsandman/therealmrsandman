# OSINT Plugin — Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the domain and company tools: `dns_lookup`, `cert_search`, `rdap_lookup` and `wayback_snapshots`. Each one saves its raw response as evidence automatically.

**Architecture:**
- `server/net.mjs` is the one way out to the network. It sets a User-Agent, a timeout and a gap between requests to the same host, and turns a failed response into an error.
- `server/domain.mjs` holds pure lookup functions. Each one takes an injectable `fetchImpl` or resolver, so the tests use fixtures and never touch the network.
- `server/index.mjs` wraps each lookup: run it, save the raw response with `saveEvidence`, then return the parsed result plus the evidence id.

**Tech Stack:** Node 22 (`node:dns/promises`, global `fetch`, `AbortSignal.timeout`), the existing SDK and zod, esbuild for the bundle.

**Spec:** `docs/superpowers/specs/2026-11-29-osint-plugin-design.md` (phase 2). Phase 1 is on `claude/osint-plugin` up to e1f8cb4.

## Global Constraints

- Sources exactly as the spec names them:
  - Node `dns`
  - crt.sh JSON (`https://crt.sh/?q=%25.<domain>&output=json`)
  - rdap.org (`https://rdap.org/domain/<domain>`)
  - the Wayback CDX API (`https://web.archive.org/cdx/search/cdx`)
- Passive lookups only: no port scans, no requests to the target's own hosts. DNS queries go to the system resolver.
- Respect rate limits: at least 1000 ms between requests to the same host, from this server process.
- User-Agent: `osint-plugin/0.1 (+https://github.com/therealmrsandman/therealmrsandman)`. It carries no personal details.
- The tests make no live network calls.
- After any change under `server/`, run `npm run build`. CI checks that `dist/` is up to date.
- RDAP results never surface registrant, admin, tech or billing contacts; only the registrar. This follows the guardrail against people-search on private individuals.

## Review Focus

1. **A domain typed as a URL or in mixed case** (`https://Example.com/path`, `Example.COM.`): lowercase it and strip a trailing dot. Reject a scheme, path, port or whitespace with `invalid domain: <input>`. Tested in Task 1.
2. **crt.sh returns 502, HTML or an empty body** (it often does): fail with `crt.sh unavailable (HTTP 502)` or `crt.sh returned non-JSON`, and save no evidence. Tested in Tasks 1 and 3.
3. **A domain that doesn't exist (NXDOMAIN), or a record type with no data:** the result has empty arrays, plus `nxdomain: true` when the whole name is missing. It is not an error. Tested in Task 2.
4. **A remote that hangs:** abort after 15 s with `timeout fetching <host>`. Tested in Task 1 with a short injected timeout.
5. **A huge crt.sh result** (thousands of certs): names are de-duplicated and the returned list is capped at 500 with `truncated: true`. The full raw response is still saved as evidence. Tested in Task 3.

---

### Task 1: Network helper and domain validation

**Files:**
- Create: `plugins/osint/server/net.mjs`
- Test: `plugins/osint/tests/net.test.mjs`

**Interfaces:**
- Produces:
  - `USER_AGENT: string`, as given in Global Constraints.
  - `normalizeDomain(input: string): string`. It trims, lowercases and strips one trailing dot, then requires `/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/`. Otherwise it throws `invalid domain: <input>`.
  - `fetchText(url, { fetchImpl = fetch, timeoutMs = 15000, minGapMs = 1000, label }) : Promise<string>`. It throws on a non-2xx status: `<label> unavailable (HTTP <status>)`, where `label` defaults to the host. It throws `timeout fetching <host>` on abort. It waits so that two calls to the same host start at least `minGapMs` apart.
  - `fetchJson(url, opts): Promise<{ data: any, raw: string }>`. It throws `<label> returned non-JSON` when parsing fails or the body is empty.

- [ ] **Step 1: Write the failing tests** in `tests/net.test.mjs`. Each test uses a fake `fetchImpl` that returns a `new Response(body, { status })`.
  - `normalizeDomain` cases:
    - `" Example.COM. "` becomes `"example.com"`.
    - `sub.example.co.uk` stays as it is.
    - Each of `"https://example.com"`, `"example.com/path"`, `"example.com:443"`, `"exa mple.com"`, `"localhost"`, `""` throws `/invalid domain/`.
  - `sends the User-Agent`: the fake receives `init.headers["user-agent"] === USER_AGENT`.
  - `non-2xx throws with label and status`: a 502 response gives `/crt.sh unavailable \(HTTP 502\)/`.
  - `timeout`: a fake that never resolves but respects `init.signal`, with `timeoutMs: 50`, gives `/timeout fetching example.test/`.
  - `rate gap per host`: two calls to the same host with `minGapMs: 200` start at least 190 ms apart. A call to a different host does not wait.
  - `fetchJson non-JSON`: an `"<html>"` body gives `/returned non-JSON/`, and so does an empty body.

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test tests/net.test.mjs`
  Expected: FAIL with `Cannot find module '../server/net.mjs'`.

- [ ] **Step 3: Implement `server/net.mjs`**

  Keep a module-level `Map<host, lastStart>` for the rate gap. Use `AbortSignal.timeout(timeoutMs)`, and map an `AbortError` or `TimeoutError` to the timeout message.

- [ ] **Step 4: Run the tests to see them pass**

  Run: `cd plugins/osint && node --test tests/net.test.mjs`
  Expected: `# fail 0`.

- [ ] **Step 5: Commit**: `osint: network helper and domain validation`.

### Task 2: DNS and RDAP lookups

**Files:**
- Create: `plugins/osint/server/domain.mjs`
- Create: `plugins/osint/tests/fixtures/rdap-example.json`, a trimmed real-shaped RDAP response with:
  - a registrar entity carrying a vcard `fn`
  - a registrant entity with a name and an email
  - events for registration, expiration and last changed
  - `status`
  - `nameservers[].ldhName`
- Test: `plugins/osint/tests/domain.test.mjs`

**Interfaces:**
- Consumes: `normalizeDomain` and `fetchJson` from Task 1.
- Produces:
  - `dnsLookup({ domain, resolver = new dns.promises.Resolver() }): Promise<{ domain, nxdomain: boolean, records: { A, AAAA, CNAME, MX: [{exchange, priority}], NS, TXT: string[], SOA: object|null }, raw: string }>`. `raw` is `JSON.stringify(records)`.
  - `rdapLookup({ domain, fetchImpl }): Promise<{ domain, registrar: string|null, status: string[], events: { registration?, expiration?, last_changed? }, nameservers: string[], raw: string }>`.

- [ ] **Step 1: Write the failing tests**
  - `dnsLookup collects record types`: a fake resolver whose `resolve4` returns `["93.184.215.14"]` and `resolveMx` returns `[{exchange:"mx.example.com",priority:10}]`. Every other method rejects with `{code:"ENODATA"}`. Expect A and MX filled, every other type `[]` (`SOA: null`), and `nxdomain === false`.
  - `dnsLookup NXDOMAIN`: every method rejects with `{code:"ENOTFOUND"}`. Expect `nxdomain === true` and all records empty.
  - `dnsLookup propagates other errors`: `resolve4` rejects with `{code:"ESERVFAIL"}`, which gives a rejection matching `/ESERVFAIL/`.
  - `rdapLookup parses fixture`:
    - `registrar` equals the fixture's registrar `fn`.
    - The events map is correct.
    - `nameservers` are lowercased.
    - `JSON.stringify(result)` minus `raw` contains neither the registrant's name nor the email.
  - `rdapLookup 404`: gives `/rdap.org unavailable \(HTTP 404\)/`.

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test tests/domain.test.mjs`
  Expected: FAIL with `Cannot find module '../server/domain.mjs'`.

- [ ] **Step 3: Implement `dnsLookup` and `rdapLookup`** in `server/domain.mjs`

  - **DNS:** run the seven `resolve*` calls with `Promise.allSettled`. `ENODATA`, `ENOTFOUND` and `NXDOMAIN` become empty results. If every result is `ENOTFOUND` or `NXDOMAIN`, set `nxdomain: true`. Rethrow anything else. Flatten TXT chunks with `join("")`.
  - **RDAP:** find the registrar as the entity whose `roles` include `registrar`, then the `fn` entry of its `vcardArray[1]`. Map event actions `registration`, `expiration` and `last changed` to `last_changed`.

- [ ] **Step 4: Run the tests to see them pass**

  Run: `cd plugins/osint && node --test tests/domain.test.mjs`
  Expected: `# fail 0`.

- [ ] **Step 5: Commit**: `osint: DNS and RDAP lookups`.

### Task 3: Certificate and Wayback lookups

**Files:**
- Modify: `plugins/osint/server/domain.mjs`
- Create fixtures:
  - `plugins/osint/tests/fixtures/crtsh-example.json`: 4 entries, using duplicate names, multi-line `name_value`, a `*.` wildcard and mixed case.
  - `plugins/osint/tests/fixtures/cdx-example.json`: a header row plus 3 rows.
- Test: `plugins/osint/tests/domain.test.mjs` (append)

**Interfaces:**
- Consumes: `normalizeDomain` and `fetchJson` from Task 1.
- Produces:
  - `certSearch({ domain, fetchImpl, cap = 500 }): Promise<{ domain, certificates: number, names: string[], truncated: boolean, first_seen: string|null, last_seen: string|null, raw: string }>`. The URL is `https://crt.sh/?q=%25.<domain>&output=json` and the label is `crt.sh`.
  - `waybackSnapshots({ url, fetchImpl, limit = 50 }): Promise<{ url, count: number, first: string|null, last: string|null, snapshots: [{ timestamp, original, status, archive_url }], raw: string }>`.
    - It queries `https://web.archive.org/cdx/search/cdx?url=<encoded>&output=json&limit=<limit>&fl=timestamp,original,statuscode,mimetype,digest&collapse=digest`.
    - `archive_url` is `https://web.archive.org/web/<timestamp>/<original>`.
    - `url` accepts a domain or an http(s) URL. A bare domain goes through `normalizeDomain`; a URL is parsed with `new URL`, and only the http and https protocols are allowed.

- [ ] **Step 1: Write the failing tests**
  - `certSearch dedupes and sorts names`: from the fixture, the names come back lowercased, unique and sorted. A `*.example.com` wildcard is kept as it is. `certificates` equals 4. `first_seen` and `last_seen` are the min and max of `not_before`.
  - `certSearch caps names`: a generated body with 600 distinct names gives `names.length === 500`, `truncated === true` and a `raw` that holds all 600.
  - `certSearch empty array`: `[]` gives `certificates: 0`, `names: []`, `first_seen: null`.
  - `certSearch HTML body`: gives `/crt.sh returned non-JSON/`.
  - `waybackSnapshots parses CDX`: 3 snapshots, `first` and `last` timestamps correct, and `archive_url` formed correctly.
  - `waybackSnapshots header-only or empty`: `[]` and `[[header]]` both give `count: 0`.
  - `waybackSnapshots rejects non-http URL`: `ftp://x.test` gives `/invalid url/`.

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test tests/domain.test.mjs`
  Expected: the new tests fail with `certSearch is not a function` or a similar error.

- [ ] **Step 3: Implement `certSearch` and `waybackSnapshots`**

- [ ] **Step 4: Run the tests to see them pass**

  Run: `cd plugins/osint && node --test 'tests/*.test.mjs'`
  Expected: `# fail 0`.

- [ ] **Step 5: Commit**: `osint: crt.sh and Wayback lookups`.

### Task 4: MCP tools, skill, README and bundle

**Files:**
- Modify:
  - `plugins/osint/server/index.mjs`
  - `plugins/osint/skills/osint/SKILL.md`
  - `plugins/osint/README.md`
  - `plugins/osint/dist/server.mjs` (rebuilt)
- Modify tests:
  - `plugins/osint/tests/server.test.mjs`
  - `plugins/osint/tests/bundle.test.mjs` (expects 7 tools)

**Interfaces:**
- Consumes:
  - `dnsLookup`, `rdapLookup`, `certSearch` and `waybackSnapshots` (Tasks 2 and 3)
  - `saveEvidence` (phase 1)
  - `normalizeDomain` (Task 1)
- Produces four MCP tools, each with the input `{ case, domain }`, except `wayback_snapshots`, which takes `{ case, url, limit? }`:

  | Tool | Lookup | Evidence kind |
  |---|---|---|
  | `dns_lookup` | `dnsLookup` | `dns` |
  | `cert_search` | `certSearch` | `cert` |
  | `rdap_lookup` | `rdapLookup` | `rdap` |
  | `wayback_snapshots` | `waybackSnapshots` | `wayback` |

  Each tool:
  - checks `case` and the domain or URL **before** any network call;
  - calls the lookup and saves `raw` with `ext: "json"`;
  - uses as `source` the query URL, or `dns:<domain>` for DNS;
  - writes a one-line `summary` (for example `crt.sh: 12 certificates, 7 names for example.com`);
  - returns the parsed result without `raw`, plus `evidence_id`.

  A failed lookup saves nothing and returns `isError`.

- [ ] **Step 1: Write the failing tests**
  - `server.test.mjs`, `lists the tools`: the sorted names equal `["cert_search","dns_lookup","evidence_list","evidence_save","rdap_lookup","report_build","wayback_snapshots"]`.
  - `server.test.mjs`, `lookup tools reject bad input without network`:
    - `cert_search` with `domain: "https://x"` gives `isError` and `/invalid domain/`.
    - `dns_lookup` with `case: "../x"` gives `isError` and `/invalid case name/`.
    - `evidence_list` for the case is still `[]`.
  - `bundle.test.mjs`: the expected tool count becomes 7.

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test 'tests/*.test.mjs'`
  Expected: the tool-list and bundle tests fail (3 tools found).

- [ ] **Step 3: Register the four tools in `server/index.mjs`**

  Use one helper, `lookupTool(name, description, schema, run)`, that does the validate, run, save and return steps.

- [ ] **Step 4: Update `SKILL.md`**

  - Add a "Domains and companies" recipe: `dns_lookup`, then `rdap_lookup`, then `cert_search`, then `wayback_snapshots` for the main site, then `report_build`.
  - Note that each lookup tool saves its own evidence, so you don't call `evidence_save` for it.
  - Note that cert names are what certificates list, not proof that a host is live.
  - Move these four tools from "not available yet" to "available".
  - Update the README tool table to match.

- [ ] **Step 5: Rebuild the bundle and run everything**

  Run: `cd plugins/osint && npm run build && node --test 'tests/*.test.mjs' && claude plugin validate .`
  Expected: `# fail 0`, then `Validation passed`.

- [ ] **Step 6: Commit**: `osint: domain lookup tools`.

- [ ] **Step 7: Manual smoke test** (not in CI; needs the network)

  Run each new lookup function once on `example.com` with the real `fetch` and resolver, via a one-line `node -e`. Expected: a non-error result from each, or a clear "unavailable" error from crt.sh, which is often down. Note the outcome in the ledger.
