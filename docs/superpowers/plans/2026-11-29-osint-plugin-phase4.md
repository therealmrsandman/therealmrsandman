# OSINT Plugin — Phase 4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `github_code_search`, an own-exposure check. It finds where a domain or email the user owns appears in public code on GitHub. It reports locations only and never shows file contents or secret values.

**Architecture:** `server/exposure.mjs` builds the query and calls the GitHub REST code search through the existing net helper, adding an `Authorization` header when a token is set. It never requests text-match fragments, so no file contents enter the response. `index.mjs` registers the tool with an explicit ownership confirmation.

**Tech Stack:** Node 22, plus the existing net helper, SDK, zod and esbuild.

**Spec:** `docs/superpowers/specs/2026-11-29-osint-plugin-design.md` (phase 4: "searches public code for a domain or email that the user states they own, via GitHub's search API, using a token only when one is set. It reports where matches are and never shows secret values.")

## Global Constraints

- **Own targets only.** The tool requires `owner_confirmed: true`. Without it the tool refuses with `github_code_search only runs on targets you own: set owner_confirmed after confirming the user owns <target>`, and makes no request.
- **Allowed targets:** a bare domain (via `normalizeDomain`) or an email address whose domain part passes `normalizeDomain`. Anything else throws `invalid target: <input>`.
- **Endpoint:** `GET https://api.github.com/search/code?q=<"target">&per_page=<n≤50>`, with these headers:
  - `Accept: application/vnd.github+json`
  - `X-GitHub-Api-Version: 2022-11-28`
  - Text-match media types are never requested.
- **Token:** read from `GITHUB_TOKEN`, or `GH_TOKEN` as a fallback, only when set. GitHub code search requires authentication. With no token, the tool fails with `github_code_search needs a GitHub token: set GITHUB_TOKEN`. The token never appears in results, evidence, errors or logs.
- **Rate limit:** code search allows 10 requests per minute, so use `minGapMs: 6000` for `api.github.com`. A 403 or 429 with `x-ratelimit-remaining: 0` becomes `GitHub rate limit reached; try again after <reset time ISO>`.
- **Never show secret values.** Results and the saved evidence contain only these fields per item:
  - `repository` (full_name)
  - `path`
  - `html_url`
  - `sha`
  - `score`

  Evidence saves this reduced JSON, not the raw API body. Items can carry repository metadata, and the reduction keeps evidence predictable.
- The tests make no live network calls.

## Review Focus

1. **The token leaking into an error message**, for example when a non-2xx body echoes request headers. Errors are built only from the status and the rate-limit headers, never from the response body. Tested in Task 1.
2. **A target with quotes or search qualifiers** (`example.com" repo:x`, `a@b.com OR c`): reject anything not matching the domain or email rules before building `q`. Tested in Task 1.
3. **`incomplete_results: true`** from GitHub: pass it through as `incomplete: true`. The skill tells the agent to put it under `uncertain`. Tested in Task 1.
4. **More than `per_page` matches:** return `total_count` alongside the items and set `truncated: total_count > items.length`. Tested in Task 1.
5. **An email target:** the email is never written into the summary of a shared report beyond what the user typed. The summary uses `"<n> code matches for the stated target"`, not the email. Tested in Task 2.

---

### Task 1: Exposure search module

**Files:**
- Create: `plugins/osint/server/exposure.mjs`
- Create: `plugins/osint/tests/fixtures/github-code-search.json`, with 2 items in the real shape:
  - `name`, `path`, `sha`, `url`, `git_url`, `html_url`, `score`
  - a `repository` object with `full_name`, `owner.login` and similar fields
  - a decoy `text_matches` array containing `"AKIA-FAKE-SECRET"`
- Test: `plugins/osint/tests/exposure.test.mjs`

**Interfaces:**
- Consumes: `normalizeDomain` and `fetchText` from `net.mjs`. Ruling expected: `fetchText` needs an `extraHeaders` option and a way to read response headers. Add `fetchText(url, { headers, onResponse })`, where `onResponse(res)` is called before the body is read, and keep the existing callers unchanged.
- Produces:
  - `normalizeTarget(input): { target: string, type: "domain"|"email" }`
  - `codeSearch({ target, token, perPage = 30, fetchImpl, ...net }): Promise<{ type, total_count, incomplete: boolean, truncated: boolean, items: [{ repository, path, html_url, sha, score }] }>`

- [ ] **Step 1: Write the failing tests**
  - `normalizeTarget`:
    - `"Example.COM"` gives `{ target: "example.com", type: "domain" }`
    - `"Me@Example.com"` gives `{ target: "me@example.com", type: "email" }`
    - each of `'example.com" repo:x'`, `"a@b.com OR c"`, `"a@"`, `"@b.com"`, `""` throws `/invalid target/`
  - `codeSearch sends quoted query and auth`:
    - `q` is `"example.com"`, with the quotes
    - `per_page` is 30
    - the `authorization` header is `Bearer t0k`
    - `accept` is `application/vnd.github+json`
    - the accept header does not contain `text-match`
  - `codeSearch keeps only safe fields`:
    - the fixture gives 2 items, each with exactly the keys `repository`, `path`, `html_url`, `sha` and `score`
    - `JSON.stringify(result)` does not contain `AKIA-FAKE-SECRET`
  - `codeSearch flags incomplete and truncated`: `total_count: 120`, 2 items and `incomplete_results: true` give `incomplete: true` and `truncated: true`.
  - `no token`: `token: undefined` rejects with `/needs a GitHub token/`, and the fake fetch is never called.
  - `rate limit`: a 403 with headers `x-ratelimit-remaining: 0` and `x-ratelimit-reset: 1700000000` gives `/rate limit reached; try again after 2023-11-14T22:13:20.000Z/`.
  - `errors never include the token or body`: a 401 whose body contains `t0k` gives an error message that does not contain `t0k` and matches `/HTTP 401/`.

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test tests/exposure.test.mjs`
  Expected: `Cannot find module '../server/exposure.mjs'`.

- [ ] **Step 3: Implement**
  - Extend `fetchText` with the two options and no change in default behaviour.
  - Write `server/exposure.mjs`.

- [ ] **Step 4: Run the tests to see them pass**

  Run: `cd plugins/osint && node --test --test-concurrency=1 'tests/*.test.mjs'`
  Expected: `# fail 0`.

- [ ] **Step 5: Commit**: `osint: GitHub code search for own exposure`.

### Task 2: MCP tool, skill, README and bundle

**Files:**
- Modify:
  - `plugins/osint/server/index.mjs`
  - `plugins/osint/skills/osint/SKILL.md`
  - `plugins/osint/README.md`
  - `plugins/osint/dist/server.mjs` (rebuilt)
- Modify tests:
  - `plugins/osint/tests/server.test.mjs`
  - `plugins/osint/tests/bundle.test.mjs` (expects 11 tools)

**Interfaces:**
- Consumes: `codeSearch` and `normalizeTarget` (Task 1), and `saveEvidence` and `assertCaseName`.
- Produces `github_code_search { case, target, owner_confirmed: boolean, per_page? }`.
  - Order: `assertCaseName`, then the `owner_confirmed` check, then `normalizeTarget`, then the token check, then `codeSearch`.
  - Saves the reduced result JSON with kind `exposure`, extension `json` and source `https://github.com/search?type=code&q=<quoted target>`.
  - The summary is `github: <total_count> code matches for the stated <type>`.
  - Returns the result plus `evidence_id`.

- [ ] **Step 1: Write the failing tests**
  - `lists the tools`: 11 names, including `github_code_search`.
  - `exposure tool refuses without owner confirmation`: `owner_confirmed: false` gives `isError` and `/only runs on targets you own/`, and `evidence_list` stays `[]`.
  - `exposure tool without token fails cleanly`: spawn the server with `GITHUB_TOKEN` and `GH_TOKEN` removed from env, pass `owner_confirmed: true`, and expect `/needs a GitHub token/`.
  - `bundle.test.mjs`: 11.

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test --test-concurrency=1 'tests/*.test.mjs'`
  Expected: the tool-list, refusal, token and bundle tests fail.

- [ ] **Step 3: Register the tool**

- [ ] **Step 4: Update the skill and README**
  - Add a recipe, "Own exposure":
    1. Ask the user to confirm they own the domain or email.
    2. Run `github_code_search` with `owner_confirmed: true`.
    3. Report the locations only.
    4. Tell the user to rotate any credential found, and never open or quote the matched files' contents in the report.
  - Move the tool to "available".
  - Document `GITHUB_TOKEN` in the README. A fine-grained token with no repository permissions is enough for public code search.

- [ ] **Step 5: Rebuild the bundle and run everything**

  Run: `cd plugins/osint && npm run build && node --test --test-concurrency=1 'tests/*.test.mjs' && claude plugin validate .`
  Expected: `# fail 0`, then `Validation passed`.

- [ ] **Step 6: Commit**: `osint: github_code_search tool`.
