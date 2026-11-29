# osint

Evidence-first OSINT for Claude Code: every finding is saved with its source, time and SHA-256 hash, and reports cite that evidence and state what was covered and what is still uncertain.

## Install

```bash
claude plugin marketplace add therealmrsandman/therealmrsandman
claude plugin install osint@therealmrsandman
```

The MCP server ships as one bundled file (`dist/server.mjs`), so it needs only Node 22: no `npm install`.

Cases are written to `./osint-cases/<case>/` in the current directory (set `OSINT_ROOT` to change it):

```
osint-cases/acme-domains/
  evidence.jsonl      one JSON line per item: id, source, kind, summary, sha256, path, bytes, fetched_at
  artifacts/e0001.txt raw content
  report.md           built by report_build
```

## Tools

| Tool | What it does |
|---|---|
| `evidence_save` | Save one source's raw content to a case; returns id, hash and path |
| `evidence_list` | List a case's evidence |
| `report_build` | Write `report.md`: cited findings, Covered, Uncertain, evidence table |
| `dns_lookup` | A, AAAA, CNAME, MX, NS, TXT, SOA via the system resolver |
| `rdap_lookup` | Registrar, status, key dates, nameservers from rdap.org (no registrant contacts) |
| `cert_search` | Hostnames in certificate transparency logs (crt.sh), capped at 500 |
| `wayback_snapshots` | Wayback Machine captures of a domain or URL (CDX API) |
| `page_capture` | Headless-browser capture of a public page: text, HTML, full-page screenshot |
| `map_capture` | The same for public map and GIS viewer URLs (larger viewport, waits for tiles) |
| `github_code_search` | Own-exposure check: where a domain/email you own appears in public GitHub code (locations only, never contents). Needs `owner_confirmed: true` and `GITHUB_TOKEN` |
| `geocode` | Places via OpenStreetMap Nominatim, max 5 results. Data © OpenStreetMap contributors, ODbL 1.0 |

Each lookup saves its raw response as evidence and returns an `evidence_id`. Network calls send the User-Agent `osint-plugin/0.1 (+https://github.com/therealmrsandman/therealmrsandman)`, time out after 15 s (crt.sh: 45 s, it is slow), and wait at least 1 s between requests to the same host.

Page and map capture use a fresh browser context each time (no cookies or logins), check robots.txt first, and refuse private, loopback and cloud-metadata addresses, including redirects to them. They need Playwright, which is not bundled:

```bash
npm install -g playwright && npx playwright install chromium
```

`github_code_search` reads `GITHUB_TOKEN` (or `GH_TOKEN`) from the environment; a fine-grained token with no repository permissions is enough for public code search. GitHub allows 10 code searches a minute; the tool spaces them 6 s apart.

## Guardrails

- No people-search on private individuals (no home addresses, no tracking someone's accounts).
- No logged-in or paywalled scraping.
- Respect robots.txt and rate limits.
- Passive lookups only (no port scanning or probing hosts the user doesn't own).
- Own-exposure checks only on targets the user states they own.
- Never show secret values.
- Never geocode, map or capture a private individual's home.

## Development

```bash
npm ci
npm test
npm run build   # rebuild dist/server.mjs after changing server/; CI fails if it is stale
```

Each case is meant for one investigation at a time; ids are claimed on disk (`ids/`), so several Claude sessions can still save to the same case safely.

## Credit

The evidence-first approach (saved sources, coverage and uncertainty notes) is inspired by [DevAiAye](https://github.com/Draciste/DevAiAye) (MIT).
