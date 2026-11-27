#!/bin/bash
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

# Quiet: everything this hook prints lands in the session's context and is
# paid for on every turn, so npm's audit/fund chatter stays out.
npm install --no-audit --no-fund --loglevel=error >/dev/null

# Whose session this is (TENPLUS_USER), then their last /handoff opens the day
# — only while it's fresh. Never
# fails the start.
node "$CLAUDE_PROJECT_DIR/scripts/person.mjs" 2>/dev/null || true
# What the OS has settled lately (relationships retired, facts Hendra told a
# chat) comes first, so no chat raises them as open.
node --no-warnings "$CLAUDE_PROJECT_DIR/scripts/relationship.mjs" settled 2>/dev/null || true
node "$CLAUDE_PROJECT_DIR/scripts/handoff.mjs" latest 2>/dev/null || true
