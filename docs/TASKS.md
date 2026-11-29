# Tasks

## Active

## Waiting On
- [ ] **OSINT plugin: try it in a real Claude session** - install from branch claude/osint-plugin, run one case (dns_lookup, cert_search, page_capture, report_build); check where osint-cases/ lands (needs you)
- [ ] **OSINT plugin: PR + CI** - open a PR from claude/osint-plugin so the new osint CI job runs on GitHub (needs your go-ahead)

## Someday
- [ ] **OSINT plugin small leftovers** - rate gap does not cover a redirect's target host; test temp dirs are not cleaned up; Wayback lookup never tested live (blocked from the cloud container)
- [ ] **Superpowers diagnosis report** - parked 2026-11-28; workspace /root/.superpowers/diagnosing-superpowers/4bcb0feb-9293-5326-bb0a-da70bf496648/ (needs your problem summary before any issue or comment)

## Done
- [x] ~~OSINT plugin phases 1-4 (11 tools, 99 tests), each reviewed and all review findings fixed~~ (2026-11-29)
- [x] ~~Verify synced-plugin disable~~ (superseded: #26 re-enabled the 11 synced plugins) (2026-11-28)
- [x] ~~Routing skill respect-partner-model-rule: commit, review fixes, pressure tests A/B/C pass~~ (2026-11-28)
