#!/bin/bash
# SessionStart hook: runs at every session start, resume, clear and compact.
set -euo pipefail

cd "${CLAUDE_PROJECT_DIR:-.}"

# Every session: run .githooks/pre-commit (plugin metadata check) before commits.
git config core.hooksPath .githooks 2>/dev/null || true

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

# Cloud sessions: install dependencies here when the repo gains any.
# Skip an install whose inputs haven't changed: keep a sha256sum of the
# manifest and this script inside the directory the install fills, and
# run the install only when `sha256sum --check` fails.
