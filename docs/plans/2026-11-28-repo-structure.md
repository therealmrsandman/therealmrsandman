# Repo structure implementation plan

> Branch: `chore/repo-structure`. Decisions: move dashboard and tasks out of root, move plans up one level, keep `.claude/memory.md` out of git, version each plugin separately.

**Goal:** Give the repo one clear layout: plugins self-contained, tools and docs separated, root limited to GitHub and marketplace files.

**Layout:** `plugins/` (token-meter, token-efficiency-routing), `tools/dashboard/` (dashboard.html and its Playwright test), `docs/` (plans/, TASKS.md, repo-map.html), `wiki/`, `.github/workflows/`, `.claude-plugin/marketplace.json`.

## Tasks

- [x] Move `docs/superpowers/plans` to `docs/plans`. Verify: `ls docs/plans` lists the three dated plans.
- [x] Move `dashboard.html` and the test to `tools/dashboard/`; test resolves `dashboard.html` from its own directory. Verify: `node tools/dashboard/dashboard-editors.test.js` exits 0 with PASS lines.
- [x] Move `TASKS.md` to `docs/TASKS.md`.
- [x] Update CI (`tests.yml`), `wiki/entities/ci.md` and `docs/repo-map.html` to the new paths.
- [x] Untrack `.claude/memory.md` and add it to `.gitignore`.
- [ ] Per-plugin versioning: tag releases as `token-meter-vX.Y.Z` and `token-efficiency-routing-vX.Y.Z`; each plugin's `plugin.json` holds its own version.
- [ ] Push branch and open PR to `main` (needs push access to the repo).
