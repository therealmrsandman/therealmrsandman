# CLAUDE.md

A Claude Code plugin marketplace (`.claude-plugin/marketplace.json`) with two
plugins. The root `README.md` is also the owner's GitHub profile page.

| Plugin | Language | Tests |
| --- | --- | --- |
| `plugins/token-meter` | TSX hooks | `cd plugins/token-meter && claude plugin test .`, then from the root `npx -y -p typescript@5.6.3 tsc -p tools/tsconfig.token-meter.json` |
| `plugins/token-efficiency-routing` | Python hooks | `cd plugins/token-efficiency-routing && python3 -m py_compile scripts/*.py tests/*.py && python3 -B tests/test_hooks.py` |

## Rules

- Any change under `plugins/`, `.claude-plugin/`, the README plugin table or
  `tests.yml`: follow the `plugin-checklist` skill. `python3 tools/check_plugins.py`
  must pass. It runs as a PostToolUse hook after edits, as `.githooks/pre-commit`
  and as the `plugin-metadata` CI job.
- Bump `version` in the plugin's `plugin.json` for every plugin change. Don't
  create tags: the `tag-plugins` workflow tags `<name>--v<version>` on merge.
  `/release-plugin <name> [patch|minor|major]` does the bump, checks and draft PR.
- Run `test_hooks.py` with `python3`, not pytest: it calls `sys.exit` at
  import, and pytest crashes on it. A PostToolUse hook runs it after each edit
  to a `.py` file in that plugin's `scripts/` or `tests/`. Another runs the
  token-meter tests and type check after edits to its `hooks/`, `types/` or
  tsconfig files, or to `tools/types/`.
- `tools/types/claude-code.d.ts` must match the Claude Code version pinned in
  `.github/workflows/tests.yml`. Refresh both together.
- Never commit `.claude/token-efficiency-stats.json*`. They are plugin runtime
  files and are gitignored.
- Generated files are blocked from Edit/Write by a PreToolUse hook
  (`.claude/hooks/block-generated.sh`): `plugins/*/.claude-plugin/types/`,
  `tools/types/claude-code.d.ts` (refresh by copying it with Bash), the
  stats files and `__pycache__`.
- `.claude/memory.md` holds lessons and working state from past sessions. Read
  it at the start of a task.

## Cloud sessions

- Push only the session's own branch. Deleting other branches and pushing tags
  return 403.
- Use `gh api` (REST): GraphQL returns 403.
