#!/bin/bash
# PostToolUse hook (Edit|Write): after Claude edits token-meter's code or
# types, run the same checks as its CI job: `claude plugin test .` in the
# plugin, then the pinned tsc type check from the repo root.
# Exit 2 sends the failures back to Claude. Other edits exit 0 at once.
# On failure, the shared report-failures.sh lists every failing test first.
# Takes about 2-5 seconds (the first tsc run also downloads TypeScript).
set -uo pipefail

file=$(jq -r '.tool_input.file_path // empty' 2>/dev/null) || exit 0
[ -n "$file" ] || exit 0

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[ -n "$root" ] || exit 0
rel="${file#"$root"/}"

echo "$rel" | grep -qE '^(plugins/token-meter/(hooks/|types/|tsconfig\.json$)|tools/types/|tools/tsconfig\.token-meter\.json$)' || exit 0

. "$root/.claude/hooks/report-failures.sh"

fail() {
  report_failures "$1" '^\(fail\)|error TS[0-9]+'
  echo "$2 failed after editing $rel. Fix it before going on." >&2
  exit 2
}

if command -v claude >/dev/null 2>&1; then
  out=$(cd "$root/plugins/token-meter" && claude plugin test . 2>&1) || fail "$out" "token-meter plugin tests"
else
  echo "token-meter: claude CLI not found, plugin tests skipped (CI runs them)." >&2
fi

if command -v npx >/dev/null 2>&1; then
  out=$(cd "$root" && npm_config_update_notifier=false npx -y -p typescript@5.6.3 tsc -p tools/tsconfig.token-meter.json 2>&1) || fail "$out" "token-meter type check"
else
  echo "token-meter: npx not found, type check skipped (CI runs it)." >&2
fi
exit 0
