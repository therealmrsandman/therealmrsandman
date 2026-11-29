# Wiki index

## Entities
- [[token-meter]] — Claude Code plugin: one-line token/cost meter above the prompt, budgets, auto-compaction.
- [[register-hooks]] — `register.tsx`: the events, state atoms, constants, and `/meter` command behind the plugin.
- [[token-thrift]] — bundled skill: keeps replies, searches, and command output lean.
- [[token-efficiency-routing]] — Python plugin: memory recall hooks, Haiku/Sonnet/Opus agents, `/token-report`.
- [[ci]] — GitHub Actions: plugin metadata check and tests on every PR, CodeQL, release tags, weekly stale-branch cleanup.

## Concepts
- [[context-budget]] — context fill, token budget, cost estimate, auto-compaction thresholds.

## Decisions
- [[read-before-edit]] — why the Edit recipe gained a read-first step, and why it's unverified.

## Docs
- `docs/repo-map.html` — visual map of the repo: plugins, workspace, session hooks, shared state, branches.

## Log
- [[log]] — dated changes to this wiki and the repo.
