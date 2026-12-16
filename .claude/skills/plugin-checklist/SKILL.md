---
name: plugin-checklist
description: Checklist for adding, renaming or changing a plugin under plugins/ in this marketplace repo. Use before committing any change to plugins/*, .claude-plugin/marketplace.json or the README plugin table.
---

# Plugin checklist

This repo is a Claude Code plugin marketplace. A plugin change is only done when
every place that describes the plugin agrees. Work through the list that applies.

## Adding a new plugin

1. Create `plugins/<name>/.claude-plugin/plugin.json` with `name`, `version`
   (start at `0.1.0`), `description` and `author`.
2. Add a `README.md` and `LICENSE` in `plugins/<name>/`.
3. Add an entry to `.claude-plugin/marketplace.json` → `plugins`, with
   `"source": "./plugins/<name>"` and a one-line `description`. Update the
   marketplace's top-level `description` too, since it lists every plugin.
4. Add a row to the **What I'm building** table in the root `README.md`.
5. Add `claude plugin validate plugins/<name>` to the "Validate plugins" step in
   `.github/workflows/tests.yml`, plus a job for the plugin's own tests.

## Changing an existing plugin

- Bump `version` in its `plugin.json` (patch for fixes, minor for features,
  major for breaking changes to commands, hooks or config). After it merges,
  the `tag-plugins` workflow tags the release as `<name>--v<version>`.
  `/release-plugin <name>` walks through the bump, checks and PR.
- If the one-line purpose changed, update it in `plugin.json`,
  `marketplace.json` and the root `README.md` table so all three match.
- If a command, skill, hook or config option was added or removed, update the
  plugin's own `README.md`.

## Verify before committing

Run what CI runs for the plugins you touched:

```bash
python3 tools/check_plugins.py
```

```bash
claude plugin validate plugins/<name>
```

- token-meter: `cd plugins/token-meter && claude plugin test .`, then from the root
  `npx -y -p typescript@5.6.3 tsc -p tools/tsconfig.token-meter.json`. That
  type check uses `tools/types/claude-code.d.ts`, a copy of the API types
  written by Claude Code 2.1.332. When you bump the CLI pin in `tests.yml`,
  refresh it from the plugin-authoring skill's `types/claude-code.d.ts`.
- token-efficiency-routing: `cd plugins/token-efficiency-routing && python3 -m py_compile scripts/*.py tests/*.py && python3 -B tests/test_hooks.py`

`tools/check_plugins.py` (the `plugin-metadata` CI job) fails the build when
any item above is missing, a `plugin.json` description differs from
`marketplace.json`, or `tools/types/claude-code.d.ts` was written by a
Claude Code version other than the one `tests.yml` pins. The README table may word things more briefly, so it only
checks that each plugin has a row.

`.githooks/pre-commit` runs the same check before every local commit. A
SessionStart hook in `.claude/settings.json` enables it whenever Claude Code
opens the repo; outside Claude Code, enable it once per clone:

```bash
git config core.hooksPath .githooks
```

Report any step you could not run, and why.
