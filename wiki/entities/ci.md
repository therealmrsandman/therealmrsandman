# ci

GitHub Actions in `.github/workflows/`.

## tests.yml (every PR, and pushes to main)
| Job | Steps |
|---|---|
| `plugin-metadata` | Python 3.12 · `python3 tools/check_plugins.py`: each plugin's `plugin.json`, README, LICENSE, marketplace entry, README row and validate step agree, and `tools/types/claude-code.d.ts` matches the pinned CLI version |
| `token-efficiency-routing` | Python 3.12 · `py_compile` on `scripts/` and `tests/` · `python3 -B tests/test_hooks.py` |
| `token-meter` | Node 22 · installs a pinned `@anthropic-ai/claude-code` · `claude plugin validate` on every plugin · `claude plugin test .` in `plugins/token-meter` · `tsc` type check against `tools/types/claude-code.d.ts` |
| `dashboard` | Node 22 · installs pinned `playwright` + Chromium · `node tools/dashboard/dashboard-editors.test.js` (board/list inline editors in `tools/dashboard/dashboard.html`) |

Bump the pinned CLI version on purpose and check that all four jobs stay green, and refresh `tools/types/claude-code.d.ts` to match (the `plugin-metadata` job fails until you do).

## cleanup-branches.yml (Mondays 04:17 UTC, or by hand)
Deletes a `claude/*` branch only when all of these hold:
- it has no open PR;
- its last commit is older than 3 days;
- a PR from it was merged or closed, **or** `main` already contains all of its commits.

Unmerged branches with no PR are kept. The check uses PR state because a squash merge doesn't make a branch's commits part of `main`'s history. A run started by hand is a dry run by default.

## codeql.yml (every PR, pushes to main, weekly)
CodeQL analysis for `actions`, `javascript-typescript` and `python`.

## tag-plugins.yml (pushes to main that change a plugin.json, or by hand)
For each `plugins/*/.claude-plugin/plugin.json`, creates and pushes a `<name>--v<version>` tag (the `claude plugin tag` format) unless it already exists, then creates a GitHub release for that tag unless one exists. Each release's notes list that plugin's commits since its previous tag (all of its commits for the first tag). It fails if a version isn't semver.

To release an older tag, run it by hand with the `tag` input set to that tag (for example `token-meter--v0.1.0`).

Related: [[token-meter]], [[token-efficiency-routing]].
