#!/bin/bash
# PreToolUse hook (Edit|Write|MultiEdit|NotebookEdit): refuse edits to files
# that a tool writes, so Claude changes their source or regenerates them
# instead. Exit 2 blocks the edit and tells Claude why. Others exit 0.
set -uo pipefail

file=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' 2>/dev/null) || exit 0
[ -n "$file" ] || exit 0

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[ -n "$root" ] || exit 0
root=$(realpath -m "$root")
case "$file" in /*) ;; *) file="$root/$file" ;; esac
file=$(realpath -m "$file")   # resolves .. and symlinks, so they can't dodge the rules
rel="${file#"$root"/}"
[ "$rel" != "$file" ] || exit 0   # outside the project

block() {
  echo "Blocked: $rel is generated. $1" >&2
  exit 2
}

case "$rel" in
  plugins/*/.claude-plugin/types/*)
    block "Claude Code writes it each time it loads the plugin (gitignored). Change the plugin's own types/ or hooks/ instead." ;;
  tools/types/claude-code.d.ts)
    block "It is a copy of the plugin-authoring skill's types/claude-code.d.ts, written by the Claude Code version pinned in .github/workflows/tests.yml. Refresh it by copying that file with Bash when you bump the pin, never by hand (tools/check_plugins.py checks the version line)." ;;
  .claude/token-efficiency-stats.json|.claude/token-efficiency-stats.json.lock)
    block "The token-efficiency-routing plugin writes it at runtime (gitignored). Leave it alone." ;;
  */__pycache__/*|*.pyc)
    block "Python writes it. Edit the .py source instead." ;;
esac
exit 0
