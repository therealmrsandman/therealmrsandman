# Memory

## lessons
- origin/HEAD is not set in this clone: diff with git fetch origin main && git diff origin/main...HEAD (2026-11-27)
- plugins/token-efficiency-routing/tests/test_hooks.py is a script that calls sys.exit at import: pytest gives INTERNALERROR; run with python3 tests/test_hooks.py (2026-11-26)
- Synthetic 20-item test too easy to separate models; use harder, ambiguous items and more reps before ranking (2026-11-26)
- Session 4bcb0feb: 116 main calls all on opus, avg context 142k, 15.8M cache-read tokens; only 1 subagent (opus, explicit model). Delegate to haiku/sonnet.
- .claude/token-efficiency-stats.json(.lock) are plugin runtime files: gitignored, never commit.
- gh api search/issues needs "is:issue" in q (else HTTP 422) -> include it first try (2026-11-26)
- Synced plugins disable as "<name>@synced": false in enabledPlugins; claude-code-guide lookup cost 125k tokens -> reuse this, no re-lookup (2026-11-26)
- Planning or dispatch skills invoked with no work named -> ask for the spec or problem list before writing anything; do not guess scope (2026-11-26)
- Each text-only pressure-test subagent cost ~79k tokens (subagent_tokens); batch scenarios and keep prompts short before spawning (2026-11-26)
- 20-ticket label test (synthetic, my key): haiku 20/20, sonnet 20/20, opus 19/20 (missed #9 nonprofit discount -> billing). Each subagent ~79k tokens regardless of model; no cost saving shown (2026-11-26)
- Text-only subagents sometimes end with no SubagentHandback; resend via SendMessage costs another run. Make the prompt demand the exact output lines first (2026-11-26)
- Inline text-only subagent prompts for pressure tests ended without reports; file-based scenario (read file, write answer file) worked (2026-11-26)
- Pressure-test prompts not saved to disk can't be rerun exactly -> save every scenario file in the scratchpad at creation (2026-11-26)
## state
- Routing skill at .claude/skills/respect-partner-model-rule (committed; branch kept, remote recreated by push). Tests: pre-fix B runs haiku, sonnet x3 (baseline opus); v2 text (2026-11-27, 1 rep each) A haiku, B sonnet + opus note, C haiku + sonnet offer. 2026-11-28 review fix added model-only rules to "covers" and past-error handling; v3 B on that text (2026-11-28, 3 reps, ~71k tokens each): sonnet x3, RULE partner, every note names opus. Pass; stable. v3 A haiku (note none), v3 C haiku (note mentions past errors, offers sonnet) — 1 rep each, all RULE partner; all scenarios pass on current text.
- Disabled 11 unused synced plugins via "<name>@synced": false in .claude/settings.json (verified 2026-11-28: their skills no longer load; Canva MCP tools still appear, from the connector not the plugin).
- Diagnosis workspace: /root/.superpowers/diagnosing-superpowers/4bcb0feb-9293-5326-bb0a-da70bf496648/ (report.md, §7 likely; closest issues obra/superpowers #2096, #2034, #2710).
- Todos live in TASKS.md (repo root, productivity task-management format); user chose this 2026-11-28. Diagnosis parked (Someday in TASKS.md). Next: TASKS.md Active is empty; wait for the user's next task.
