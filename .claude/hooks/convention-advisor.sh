#!/bin/bash
# Say the repo convention when a command or a new file goes against it.
# This hook advises. It does not block.

INPUT=$(cat)
COMMAND=$(jq -r '.tool_input.command // empty' <<<"$INPUT" 2>/dev/null)
FILE_PATH=$(jq -r '.tool_input.file_path // empty' <<<"$INPUT" 2>/dev/null)
ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
MESSAGE=""

if [[ "$COMMAND" =~ (^|[\;\&\|\(]|$'\n')[[:space:]]*npx[[:space:]]+jest($|[[:space:]]) ]]; then
  MESSAGE='Run specs with "yarn test <path>". A bare npx jest skips the flags and the display wrapper of the test script (docs/testing.md).'
fi

case "${FILE_PATH#"$ROOT"/}" in
  CLAUDE.md|CLAUDE.local.md|.claude/CLAUDE.md)
    MESSAGE='This repo keeps its agent guide in AGENTS.md. With a CLAUDE.md or CLAUDE.local.md here, Claude Code skips AGENTS.md by default. Put the text in AGENTS.md or the matching doc, and remove this file.' ;;
esac

[ -n "$MESSAGE" ] && jq -n --arg m "$MESSAGE" \
  '{hookSpecificOutput:{hookEventName:"PreToolUse",additionalContext:$m}}'
exit 0
