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

Each lookup saves its raw response as evidence and returns an `evidence_id`. Network calls send the User-Agent `osint-plugin/0.1 (+https://github.com/therealmrsandman/therealmrsandman)`, time out after 15 s, and wait at least 1 s between requests to the same host.

Coming in later phases: page and map capture (Playwright); geocoding (Nominatim); an own-exposure GitHub code search.

## Guardrails

- No people-search on private individuals (no home addresses, no tracking someone's accounts).
- No logged-in or paywalled scraping.
- Respect robots.txt and rate limits.
- Passive lookups only (no port scanning or probing hosts the user doesn't own).
- Own-exposure checks only on targets the user states they own.
- Never show secret values.

## Development

```bash
npm ci
npm test
npm run build   # rebuild dist/server.mjs after changing server/; CI fails if it is stale
```

Each case is meant for one investigation at a time; ids are claimed on disk (`ids/`), so several Claude sessions can still save to the same case safely.

## Credit

The evidence-first approach (saved sources, coverage and uncertainty notes) is inspired by [DevAiAye](https://github.com/Draciste/DevAiAye) (MIT).
