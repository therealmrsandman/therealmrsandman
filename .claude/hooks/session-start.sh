#!/bin/bash
# Installs what this repo's tests need in Claude Code cloud sessions.
set -euo pipefail

# Run in the background so the session starts without waiting for npm.
echo '{"async": true, "asyncTimeout": 300000}'

cd "${CLAUDE_PROJECT_DIR:-.}"

# Every session: run .githooks/pre-commit (plugin metadata check) before commits.
git config core.hooksPath .githooks 2>/dev/null || true

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

# osint plugin: npm dependencies, reinstalled only when its manifest changes.
osint=plugins/osint
hashes=$osint/node_modules/.session-start.sha256
if ! sha256sum --check --status "$hashes" 2>/dev/null; then
  rm -f "$hashes"
  (cd "$osint" && npm install --no-audit --no-fund)
  sha256sum .claude/hooks/session-start.sh "$osint/package.json" "$osint/package-lock.json" > "$hashes" || rm -f "$hashes"
fi
