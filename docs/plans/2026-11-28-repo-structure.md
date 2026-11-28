# Repo structure

Goal: keep each plugin self-contained and move loose root files into `docs/` and `tools/`.

## Layout
- `plugins/token-meter/`, `plugins/token-efficiency-routing/`: unchanged, tests colocated.
- `tools/dashboard/`: `dashboard.html` and `dashboard-editors.test.js` (moved from root and `tests/`).
- `docs/plans/`: plans, flattened from `docs/superpowers/plans/`.
- `docs/TASKS.md`: moved from root.
- `docs/repo-map.html`, `wiki/`, `.github/workflows/`, `.claude/`: stay put. `.claude/memory.md` stays tracked because the routing plugin reads it and its README says to commit it.

## Steps
- [x] Move files with `git mv`.
- [x] Update CI (`tests.yml`), `wiki/entities/ci.md`, and the repo map rows.
- [x] Run the dashboard test from its new path.
- [x] Run the routing plugin tests from their existing paths (`py_compile`, `tests/test_hooks.py`).
- [ ] Run the token-meter tests. `claude plugin test .` runs in CI (`token-meter` job), but it was not run in this session. `tsc -p plugins/token-meter` is not in CI, and locally it fails before checking: `claude-code` type declarations are missing (errors TS2307, with TS7006 cascades). Fix by installing the `claude-code` types, then add the check to CI.
- [ ] Tag each plugin on merge (`token-meter-vX.Y.Z`, `token-efficiency-routing-vX.Y.Z`), using each `plugin.json` version.
