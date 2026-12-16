#!/bin/bash
# PostToolUse hook (Edit|Write): after Claude edits a Python file in
# plugins/token-efficiency-routing/, run the same checks as its CI job
# (py_compile, then tests/test_hooks.py with python3, never pytest).
# Exit 2 sends the failures back to Claude (failing tests first, via
# report-failures.sh). Other edits exit 0 at once.
# The suite takes about 1-2 seconds.
set -uo pipefail

file=$(jq -r '.tool_input.file_path // empty' 2>/dev/null) || exit 0
[ -n "$file" ] || exit 0

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[ -n "$root" ] || exit 0
rel="${file#"$root"/}"

echo "$rel" | grep -qE '^plugins/token-efficiency-routing/(scripts|tests)/[^/]+\.py$' || exit 0

cd "$root/plugins/token-efficiency-routing" || exit 0
if ! out=$( { python3 -m py_compile scripts/*.py tests/*.py && python3 -B tests/test_hooks.py; } 2>&1 ); then
  . "$root/.claude/hooks/report-failures.sh"
  report_failures "$out" '^FAIL '
  echo "token-efficiency-routing tests failed after editing $rel. Fix them before going on." >&2
  exit 2
fi
exit 0
