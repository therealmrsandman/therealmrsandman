#!/bin/bash
# PostToolUse hook (Edit|Write): after Claude edits a file that
# tools/check_plugins.py reads, run the check right away.
# Exit 2 sends the check's output back to Claude so it fixes the drift
# before it reaches a commit or CI. Other edits exit 0 at once.
set -uo pipefail

file=$(jq -r '.tool_input.file_path // empty' 2>/dev/null) || exit 0
[ -n "$file" ] || exit 0

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[ -n "$root" ] || exit 0
rel="${file#"$root"/}"

# Same paths as .githooks/pre-commit.
echo "$rel" | grep -qE '^(plugins/|\.claude-plugin/|README\.md$|\.github/workflows/tests\.yml$|tools/types/|tools/check_plugins\.py$)' || exit 0

if ! out=$(python3 "$root/tools/check_plugins.py" 2>&1); then
  echo "$out" >&2
  echo "Plugin metadata is out of sync after editing $rel. Fix the items above (see the plugin-checklist skill)." >&2
  exit 2
fi
exit 0
