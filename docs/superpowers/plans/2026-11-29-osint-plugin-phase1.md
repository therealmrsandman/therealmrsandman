# OSINT Plugin — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the `osint` plugin skeleton: an MCP server with `evidence_save`, `evidence_list` and `report_build`, the skill, and CI and marketplace wiring.

**Architecture:** A Node 22 ESM MCP server over stdio. Two pure modules hold the logic: `evidence.mjs` is the case store and `report.mjs` renders the report. `index.mjs` only registers tools and maps their arguments to those modules. Each case lives in `<root>/osint-cases/<case>/`, where `<root>` defaults to `process.cwd()`.

**Tech Stack:** Node 22 (`node:test`, `node:fs/promises`, `node:crypto`), `@modelcontextprotocol/sdk@^1.32.2`, `zod@^3.25.0`.

**Spec:** `docs/superpowers/specs/2026-11-29-osint-plugin-design.md`

## Global Constraints

- Node 22, ESM (`.mjs`). The only runtime dependencies are `@modelcontextprotocol/sdk` and `zod`.
- Plugin path: `plugins/osint/`. Server entry: `node server/index.mjs` (from `.mcp.json`, using `${CLAUDE_PLUGIN_ROOT}`).
- Case folder: `./osint-cases/<case>/`, holding `evidence.jsonl` and `artifacts/`.
- Every report finding cites at least one evidence id. Every report has a "Covered" section and an "Uncertain" section.
- Guardrails go in the skill as hard rules, verbatim from the spec:
  - no people-search on private individuals (no home addresses, no tracking someone's accounts)
  - no logged-in or paywalled scraping
  - respect robots.txt and rate limits
  - passive lookups only (no port scanning or probing hosts the user doesn't own)
  - own-exposure checks only on targets the user states they own
  - never show secret values
- CI tests make no live network calls.
- `author` in plugin.json: `{ "name": "therealmrsandman", "url": "https://github.com/therealmrsandman" }`, version `0.1.0`. This matches token-meter.
- LICENSE: MIT, with attribution to DevAiAye (https://github.com/Draciste/DevAiAye).

## Review Focus

1. **Case name with path parts** (`../x`, `a/b`, `X`, empty): reject before any file is touched. Tested in Task 1.
2. **Two saves to the same case at the same time:** both entries land with distinct ids, and `evidence.jsonl` stays valid JSON lines. Tested in Task 1.
3. **A report citing an unknown id, or a finding with no citations:** the build fails, names the bad id, and writes no `report.md`. Tested in Task 2.
4. **`evidence_list` or `report_build` on a case that does not exist:** returns an empty list or a clear "case not found" error, never an ENOENT stack. Tested in Tasks 1 and 2.
5. **Markdown in a finding or summary** (a newline or `|`): it must not break the report's evidence table. Escape `|` and turn newlines into spaces in table cells. Tested in Task 2.

---

### Task 1: Evidence store

**Files:**
- Create: `plugins/osint/server/evidence.mjs`
- Create: `plugins/osint/package.json`
- Test: `plugins/osint/tests/evidence.test.mjs`

**Interfaces:**
- Produces:
  - `assertCaseName(name: string): void`. Throws `Error("invalid case name: <name>")` unless the name matches `/^[a-z0-9][a-z0-9-]{0,63}$/`.
  - `caseDir(root: string, caseName: string): string`, which returns `<root>/osint-cases/<caseName>`.
  - `saveEvidence({ root, caseName, source, kind, summary, content, ext = "txt" }): Promise<Evidence>`. `content` is a string or a Buffer.
  - `listEvidence({ root, caseName }): Promise<Evidence[]>`. Returns `[]` when the case folder does not exist.
  - `Evidence = { id: "e0001", case, source, kind, summary, sha256, path /* relative to case dir: "artifacts/e0001.txt" */, bytes, fetched_at /* ISO */ }`.

- [ ] **Step 1: Write `package.json` and install**

  Write `{"name":"osint-mcp","private":true,"type":"module","scripts":{"test":"node --test tests/"},"dependencies":{"@modelcontextprotocol/sdk":"^1.32.2","zod":"^3.25.0"}}`, then run `npm install` in `plugins/osint`. Commit `package-lock.json`. Add `plugins/osint/node_modules/` to the root `.gitignore`.

- [ ] **Step 2: Write the failing tests** in `tests/evidence.test.mjs`. Each test uses `fs.mkdtemp` as the root.
  - `saves first item as e0001 with hash and artifact`: save `content: "hello"`, then assert:
    - `id === "e0001"`
    - `sha256 === "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"`
    - `bytes === 5`
    - the artifact file reads back `"hello"`
  - `ids are sequential and listEvidence returns them in order`: three saves give `["e0001","e0002","e0003"]`.
  - `rejects bad case names before writing`: for each of `["../x","a/b","X","", "-a"]`, `saveEvidence` rejects with `/invalid case name/`, and the `osint-cases` folder does not exist afterwards.
  - `concurrent saves get distinct ids`: `Promise.all` of 10 saves gives 10 unique ids, and every line of `evidence.jsonl` passes `JSON.parse`.
  - `listEvidence on missing case returns []`.
  - `rejects empty source or summary`: each rejects with `/source and summary are required/`.

- [ ] **Step 3: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test tests/evidence.test.mjs`
  Expected: FAIL with `Cannot find module '../server/evidence.mjs'`.

- [ ] **Step 4: Implement `server/evidence.mjs`**

  Serialize saves per case directory with an in-process promise chain (a `Map<dir, Promise>`). Inside the lock: read the current line count to get the next id, write the artifact, then `appendFile` the JSON line. Hash with `crypto.createHash("sha256")`. Validate the case name first, before any `mkdir`.

- [ ] **Step 5: Run the tests to see them pass**

  Run: `cd plugins/osint && node --test tests/evidence.test.mjs`
  Expected: `# pass 6`, `# fail 0`.

- [ ] **Step 6: Commit**

  ```bash
  git add .gitignore plugins/osint/package.json plugins/osint/package-lock.json plugins/osint/server/evidence.mjs plugins/osint/tests/evidence.test.mjs
  git commit -m "osint: evidence store"
  ```

### Task 2: Report builder

**Files:**
- Create: `plugins/osint/server/report.mjs`
- Test: `plugins/osint/tests/report.test.mjs`

**Interfaces:**
- Consumes: `listEvidence` and `caseDir` from Task 1.
- Produces: `buildReport({ root, caseName, title, findings: [{ text, evidence: string[] }], covered: string[], uncertain: string[] }): Promise<{ path: string, markdown: string }>`. It writes `<caseDir>/report.md`.

Report layout, in this order:
1. `# <title>`
2. `Case: <case> · Generated: <ISO>`
3. `## Findings`: numbered items, each ending in its citations as ` [e0001][e0002]`.
4. `## Covered`: bullets.
5. `## Uncertain`: bullets, or `- None stated.` when the list is empty.
6. `## Evidence`: a table with columns `| id | kind | source | fetched_at | sha256 (12) | summary |`, listing only the cited evidence.

- [ ] **Step 1: Write the failing tests**
  - `renders findings with citations and sections in order`: seed two pieces of evidence through `saveEvidence`. The markdown should contain `[e0001]`. The headings `## Findings`, `## Covered`, `## Uncertain` and `## Evidence` should appear in that order. The file should exist at `path`.
  - `rejects finding with no evidence`: rejects with `/finding 1 has no evidence/`, and `report.md` is not written.
  - `rejects unknown evidence id`: citing `e0099` rejects with `/unknown evidence id: e0099/`.
  - `missing case`: rejects with `/case not found: ghost/`.
  - `escapes pipes and newlines in table cells`: the summary `"a|b\nc"` renders as `a\|b c`.
  - `empty uncertain renders "None stated."`

- [ ] **Step 2: Run the tests to see them fail**

  Run: `cd plugins/osint && node --test tests/report.test.mjs`
  Expected: FAIL with `Cannot find module '../server/report.mjs'`.

- [ ] **Step 3: Implement `server/report.mjs`**

  Validate everything before writing the file. The "case not found" check is an empty `listEvidence` result combined with a missing case dir.

- [ ] **Step 4: Run the tests to see them pass**

  Run: `cd plugins/osint && node --test tests/`
  Expected: `# fail 0`, 12 passing.

- [ ] **Step 5: Commit**

  ```bash
  git add plugins/osint/server/report.mjs plugins/osint/tests/report.test.mjs
  git commit -m "osint: report builder"
  ```

### Task 3: MCP server, skill and wiring

**Files:**
- Create:
  - `plugins/osint/server/index.mjs`
  - `plugins/osint/.claude-plugin/plugin.json`
  - `plugins/osint/.mcp.json`
  - `plugins/osint/skills/osint/SKILL.md`
  - `plugins/osint/README.md`
  - `plugins/osint/LICENSE`
- Modify:
  - `.claude-plugin/marketplace.json` (add `{ "name": "osint", "source": "./plugins/osint" }`)
  - `.github/workflows/tests.yml`
- Test: `plugins/osint/tests/server.test.mjs`

**Interfaces:**
- Consumes: `saveEvidence`, `listEvidence` (Task 1) and `buildReport` (Task 2).
- Produces the MCP tools listed below. Each result is `{ content: [{ type: "text", text: JSON.stringify(result) }] }`, and an error result sets `isError: true` with the message as its text.
  - `evidence_save { case, source, kind, summary, content, ext? }`
  - `evidence_list { case }`
  - `report_build { case, title, findings, covered, uncertain? }`
- The root comes from the `OSINT_ROOT` env var, falling back to `process.cwd()`.

- [ ] **Step 1: Write the failing test** in `tests/server.test.mjs`. Use the SDK's `Client` and `StdioClientTransport` to spawn `node server/index.mjs` with `env: { ...process.env, OSINT_ROOT: tmp }`.
  - `lists the three tools`: the sorted tool names equal `["evidence_list","evidence_save","report_build"]`.
  - `save then report round-trip`: call `evidence_save`, then `report_build` citing the returned id. Expect `isError` to be falsy and `<tmp>/osint-cases/t1/report.md` to exist.
  - `bad case name returns isError`: `evidence_save` with `case: "../x"` gives `isError === true` and a text matching `/invalid case name/`.

- [ ] **Step 2: Run the test to see it fail**

  Run: `cd plugins/osint && node --test tests/server.test.mjs`
  Expected: FAIL (the server file is missing, so the connect fails).

- [ ] **Step 3: Implement `server/index.mjs`**

  Use `McpServer` and `StdioServerTransport`, with zod input schemas. Wrap each handler in `try/catch`, mapping a thrown error to `isError`.

- [ ] **Step 4: Run all the tests**

  Run: `cd plugins/osint && node --test tests/`
  Expected: `# fail 0`, 15 passing.

- [ ] **Step 5: Write the plugin files**
  - `plugin.json`: name `osint`, version `0.1.0`, the author from Global Constraints, and the description "Evidence-first OSINT: passive lookups, cited reports."
  - `.mcp.json`: `{"mcpServers":{"osint":{"command":"node","args":["${CLAUDE_PLUGIN_ROOT}/server/index.mjs"]}}}`
  - `SKILL.md`:
    - frontmatter: `name: osint`, and a description starting "Use when researching a domain, company, place, public web topic, or the user's own public exposure…"
    - the six guardrails, verbatim as hard rules
    - the evidence-first loop: save each source with `evidence_save`, then `report_build`
    - the report contract: every finding cited, Covered and Uncertain sections
    - a note that the phase 2–4 tools are not available yet
  - `README.md`: install (`npm install` in the plugin dir), the tool list, the guardrails, and the DevAiAye credit.
  - `LICENSE`: MIT, © 2026 therealmrsandman, plus a "Portions inspired by DevAiAye (MIT), https://github.com/Draciste/DevAiAye" notice.

- [ ] **Step 6: Wire CI and the marketplace**
  - In the `token-meter` job's "Validate plugins" step, add `claude plugin validate plugins/osint`.
  - Add an `osint` job: `actions/checkout@v4`, `actions/setup-node@v4` with node 22, then `npm ci` and `npm test` with `working-directory: plugins/osint`.
  - Add the marketplace entry.

- [ ] **Step 7: Validate**

  Run: `npx -y @anthropic-ai/claude-code@2.1.332 plugin validate plugins/osint`
  Expected: the output reports a valid plugin with no errors.

  Run: `cd plugins/osint && npm ci && npm test`
  Expected: `# fail 0`.

- [ ] **Step 8: Commit**

  ```bash
  git add plugins/osint .claude-plugin/marketplace.json .github/workflows/tests.yml
  git commit -m "osint: MCP server, skill, CI and marketplace wiring"
  ```
