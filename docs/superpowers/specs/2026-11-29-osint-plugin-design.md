# OSINT plugin for Claude — design (approved 2026-11-29)

## Context
You want an OSINT tool that works inside Claude. It should cover all four areas: places and geography, companies and domains, your own public exposure, and general web research. Its reference is https://github.com/Draciste/DevAiAye: an MIT-licensed Node toolkit built on Playwright, with a CLI, an MCP server and a SKILL.md. It drives Chrome to gather evidence (tables, screenshots, page snapshots) and reports what it covered and what stayed uncertain. You chose to build it as a plugin with a small MCP server. This repo already ships two plugins (`plugins/token-meter`, `plugins/token-efficiency-routing`) through `.claude-plugin/marketplace.json`. CI validates them with `claude plugin validate` in `.github/workflows/tests.yml`.

## Goals, non-goals and guardrails
- **Goal:** every finding is saved as evidence: source URL, time it was fetched, the raw response or a snapshot, and a hash. Reports cite that evidence and state what they covered and what is still uncertain, as DevAiAye's reports do.
- **Guardrail (built into the skill and the tools):**
  - No people-search on private individuals: no home addresses, no tracking someone's accounts.
  - No logged-in or paywalled scraping.
  - Respect robots.txt and rate limits.
  - Passive lookups only: no port scanning and no probing of hosts you don't own.
  - The "own exposure" checks only run on targets the user states they own.
- **Non-goals for v1:** signed-in browser profiles, scheduled re-checks, and decoding obfuscated JavaScript.

## Design
- **Layout:** `plugins/osint/` contains:
  - `.claude-plugin/plugin.json`
  - `.mcp.json`, which starts `node server/index.mjs`
  - `skills/osint/SKILL.md`
  - `server/`
  - `tests/`
  - `README.md`
  - `LICENSE`, with MIT attribution to DevAiAye for any approach copied from it
- **MCP server:** Node 22 using `@modelcontextprotocol/sdk`, which is the only new dependency. Playwright comes from the environment (`require('playwright')`) and is optional; tools that need it report clearly when it is missing. The tools are:
  - `evidence_save` and `evidence_list`: the case folder is `./osint-cases/<case>/`, and it holds `evidence.jsonl` plus artifacts.
  - **Domains and companies:** `dns_lookup` (Node `dns`), `cert_search` (crt.sh JSON), `rdap_lookup` (rdap.org), `wayback_snapshots` (Wayback CDX API).
  - **Web research:** `page_capture` (Playwright: text, screenshot, HTML snapshot, all saved as evidence).
  - **Places:** `geocode` (Nominatim, with its usage policy: 1 request per second and a User-Agent header) and `map_capture` (a `page_capture` preset for public map and GIS viewer URLs).
  - **Own exposure:** `github_code_search`. It searches public code for a domain or email that the user states they own, via GitHub's search API, using a token only when one is set. It reports where matches are and never shows secret values.
  - `report_build`: writes `report.md` from the evidence log, with a citation per finding and sections for what was covered and what is uncertain.
- **Skill:** recipes for each area, which tools to call in what order, the guardrails above as hard rules, and the report contract.
- **Wiring:** add `osint` to `.claude-plugin/marketplace.json`; add `claude plugin validate plugins/osint` and a new `osint` job (`node --test`) to `.github/workflows/tests.yml`.

## Phases (each one a commit with its tests)
1. Plugin skeleton, the MCP server with the evidence tools and `report_build`, the skill, CI and marketplace entries.
2. Domain and company tools: DNS, crt.sh, RDAP and Wayback.
3. Browser capture and places: `page_capture`, `map_capture`, `geocode`.
4. Own-exposure check: `github_code_search`.

## Process
- Work on a new branch from `origin/main`. Memory says not to push to the old `intelligent-sagan` branch any more.
- Write the design doc to `docs/superpowers/specs/2026-11-29-osint-plugin-design.md`, then the implementation plan with superpowers:writing-plans, then implement test-first.
- The network calls in the tests use local fixtures instead of the live APIs, so CI never touches external hosts.

## Verification
- `node --test plugins/osint/tests` passes. It covers each tool's parsing against fixtures, the evidence log written and read back, the report citing every finding, and the guardrail refusals (a private-person query, an unowned target for the exposure check).
- `claude plugin validate plugins/osint` passes.
- **Manual smoke test in a session:** run `dns_lookup` and `cert_search` on `example.com`, then `page_capture` of `https://example.com`. Check that `report_build` produces a cited `report.md`.
- CI is green on the PR.
