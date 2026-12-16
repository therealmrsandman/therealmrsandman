# Memory

## lessons
- plugins/token-efficiency-routing/tests/test_hooks.py is a script that calls sys.exit at import: pytest gives INTERNALERROR; run with python3 tests/test_hooks.py (2026-11-26)
- Synthetic 20-item test too easy to separate models; use harder, ambiguous items and more reps before ranking (2026-11-26)
- .claude/token-efficiency-stats.json(.lock) are plugin runtime files: gitignored, never commit.
- gh api search/issues needs "is:issue" in q (else HTTP 422) -> include it first try (2026-11-26)
- Synced plugins disable as "<name>@synced": false in enabledPlugins; claude-code-guide lookup cost 125k tokens -> reuse this, no re-lookup (2026-11-26)
- Planning or dispatch skills invoked with no work named -> ask for the spec or problem list before writing anything; do not guess scope (2026-11-26)
- Each text-only pressure-test subagent cost ~79k tokens (subagent_tokens); batch scenarios and keep prompts short before spawning (2026-11-26)
- 20-ticket label test (synthetic, my key): haiku 20/20, sonnet 20/20, opus 19/20 (missed #9 nonprofit discount -> billing). Each subagent ~79k tokens regardless of model; no cost saving shown (2026-11-26)
- Text-only subagents sometimes end with no SubagentHandback; resend via SendMessage costs another run. Make the prompt demand the exact output lines first (2026-11-26)
- Inline text-only subagent prompts for pressure tests ended without reports; file-based scenario (read file, write answer file) worked (2026-11-26)
- Pressure-test prompts not saved to disk can't be rerun exactly -> save every scenario file in the scratchpad at creation (2026-11-26)
- Cloud session git proxy only allows pushing its own branch: deleting other remote branches returns 403 -> ask the user to delete them on GitHub's Branches page (2026-11-27)
- User said branches were deleted but list_branches still showed them (local delete) -> always verify with list_branches before reporting done (2026-11-27)
- Squash merges leave merged branches non-ancestors of main -> stale-branch cleanup must check PR state, not git ancestry alone (2026-11-27)
- Another session recreated a branch the user had deleted (intelligent-sagan, pushed "branch kept") -> never push to a branch after its PR merged or the user deleted it; restart from main on a new branch instead (2026-11-27)
- Tags push 403 from cloud sessions too (only the session branch is allowed) -> tag-plugins workflow tags releases on merge instead (2026-11-29)
- WebP task: therealmrsandman/therealmrsandman and the user's other public repo have no upload code; gh GH_TOKEN invalid, GraphQL 403 in cloud sessions (use gh api REST); stop searching public repos (2026-11-30)
- Shallow --depth 1 clone only tracks main: after pushing a new branch the Stop hook reports it unpushed -> git config --add remote.origin.fetch for the branch, then fetch it (2026-12-16)
- gh pr create uses GraphQL (403 in cloud) -> open PRs with gh api repos/<o>/<r>/pulls -F draft=true first try (2026-12-16)
- Shallow clone: fetching main --depth N but not the session branch leaves the branch's first commit as a shallow root, so git log -- path shows every file changed -> fetch main and the current branch together (2026-12-16)
- /release-plugin has disable-model-invocation: when the user asks Claude to run it, follow .claude/skills/release-plugin/SKILL.md steps by hand; don't call the Skill tool (2026-12-16)
- add_repo push_check "refused" means the push will 403 even when gh api shows push:true; reconnecting the account or adding the repo to the Claude GitHub App mid-session did not fix it -> ask for App access first, then start a new session with the repo selected (2026-12-16)
- gh api writes to git/blobs, trees, refs 403 through the session proxy ('use git push') -> no REST workaround for a refused push; App access can take a while to apply; a new session with the repo attached (create_session source_url) then pushes fine (2026-12-16)

## state
- WebP task next_action: get the private/org repo owner/name (add_repo access:push) or the user's stack description; reference impl (Express+Multer+sharp, convert after validation, keep original) already built (2026-11-30).
- Plugins: token-meter 0.1.1 and token-efficiency-routing 2.0.2, tagged <name>--v<version> by .github/workflows/tag-plugins.yml. osint removed in #53 (2026-11-29).
- Guards: tools/check_plugins.py (plugin-metadata CI job and .githooks/pre-commit) keeps plugin.json, marketplace.json, README, tests.yml and the pinned types copy in sync (2026-11-29).
- Repo has CLAUDE.md and a PostToolUse hook (.claude/hooks/check-plugins.sh) running tools/check_plugins.py after edits to plugin metadata paths (2026-12-16).
- PR #63 squash-merged as 9fb0973 (2026-12-16): hooks (block-generated, check-plugins, two test hooks), CLAUDE.md, /release-plugin. Branch claude/check-plugins-hook-claude-md left for the user to delete. token-efficiency-routing bumped to 2.1.0 (minor: evals #60, #61) in PR #64. next_action: merge #64; tag-plugins then creates token-efficiency-routing--v2.1.0 and its release (2026-12-16).
- bookish-fortnight is now the mrsandman-osint marketplace (osint 0.1.1 only): bookish-fortnight#1 squash-merged as 1124176; Python dropped from its CodeQL matrix. #65 (memory notes) merged as ff97575. Branches claude/osint-only-marketplace (bookish-fortnight) and claude/busy-noether-rzy9j5 left for the user to delete (2026-12-16)
- bookish-fortnight#2 merged (871f95b): osint 0.1.2, MCP server version now read from plugin.json; install check re-run OK (add, install, 11 tools, server reports 0.1.2). Main README links mrsandman-osint in PR #67. Leftover branches for the user to delete: claude/osint-only-marketplace, claude/osint-server-version (bookish-fortnight); claude/busy-noether-rzy9j5, claude/memory-osint-merged-*, claude/readme-osint-link (main repo) (2026-12-16)
