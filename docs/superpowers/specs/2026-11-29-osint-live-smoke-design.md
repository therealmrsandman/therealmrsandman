# OSINT plugin: weekly live smoke test (short design)

**Intent.** Fixture tests stay green when crt.sh, rdap.org, Nominatim or the Wayback Machine change their responses or go away. A weekly run against the real services shows when the plugin breaks for real users. It also runs `wayback_snapshots` live, which cloud sessions cannot reach.

**Approaches.** We considered three:
- **A scheduled GitHub Actions job running a small script that calls the lookup functions directly (chosen).** It needs no MCP client and no Claude session.
- **Live calls inside `npm test`.** Rejected: it would make PR CI depend on slow, flaky outside services.
- **A headless Claude session.** Rejected: it costs tokens and needs a key in CI.

**Design.**
- `plugins/osint/scripts/live-smoke.mjs` runs each lookup once on example.com: `dns_lookup`, `rdap_lookup`, `cert_search`, `wayback_snapshots`, `geocode` ("Amsterdam Centraal") and `page_capture`.
  - Each lookup gets at most 2 attempts.
  - A lookup fails if it throws, or if it returns an empty result where data is expected.
  - The script prints one line per lookup, and exits 1 if any lookup failed.
  - `github_code_search` is excluded: it needs a token and runs only on owned targets.
- `.github/workflows/osint-live.yml` runs every Monday at 06:17 UTC and can also be started with workflow_dispatch. It never runs on PRs.
  - Steps: Node 22, `npm ci`, Playwright with chromium, then the script.
  - Permissions: `contents: read`.

**Non-goals.** It does not open issues automatically or alert anyone beyond the failed run.
