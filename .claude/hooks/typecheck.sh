#!/bin/bash
# Type-check the checkout (main or worktree) that owns an edited .ts/.tsx file.
# Runs as an asyncRewake hook: edits never wait on tsc, and errors reach the
# model by exiting 2 with them on stderr. Async hook stdout is discarded.

INPUT=$(cat)
FILE_PATH=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty')

if [[ "$FILE_PATH" != *.ts && "$FILE_PATH" != *.tsx ]] || [ ! -f "$FILE_PATH" ]; then
  exit 0
fi

FILE_DIR=$(dirname "$FILE_PATH")
CHECKOUT=$(git -C "$FILE_DIR" rev-parse --show-toplevel 2>/dev/null) || exit 0
FILE_REPO=$(git -C "$FILE_DIR" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
PROJECT_REPO=$(git -C "$CLAUDE_PROJECT_DIR" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
if [ -z "$FILE_REPO" ] || [ "$FILE_REPO" != "$PROJECT_REPO" ]; then
  exit 0
fi

cd "$CHECKOUT" 2>/dev/null || exit 0
if [ -x node_modules/@typescript/native/bin/tsc ] && [ -f tsconfig.check.json ]; then
  CHECK=(node_modules/@typescript/native/bin/tsc -p tsconfig.check.json)
elif [ -x node_modules/.bin/tsc ]; then
  # An older branch or install has no TypeScript 7. A slow check beats none.
  CHECK=(node_modules/.bin/tsc --noEmit)
else
  # A worktree without node_modules cannot resolve types; skip rather than
  # report thousands of missing-module errors.
  exit 0
fi

# Latest edit wins: a run superseded by a newer edit stays silent, so a
# multi-step refactor reports only the state after its last edit.
STAMP="${TMPDIR:-/tmp}/claude-typecheck-$(echo "$CHECKOUT" | cksum | cut -d' ' -f1)"
TOKEN="$$.$RANDOM"
echo "$TOKEN" > "$STAMP"
is_latest() { [ "$(cat "$STAMP" 2>/dev/null)" = "$TOKEN" ]; }

# A project check needs about 1 GB, so a burst of edits must not start one each.
sleep "${TYPECHECK_WAIT:-3}"
is_latest || exit 0

# TypeScript doesn't support single-file checking well, so check the project.
OUT=$(mktemp) || exit 0
trap 'rm -f "$OUT"' EXIT
# The launcher runs the compiler in a child process. Job control gives both one
# process group, so that one signal stops them.
set -m
"${CHECK[@]}" --pretty false > "$OUT" 2>&1 &
TSC=$!
while kill -0 "$TSC" 2>/dev/null; do
  is_latest || { kill -- "-$TSC" 2>/dev/null; exit 0; }
  sleep 0.5
done
ERRORS=$(head -20 "$OUT")

if [ -n "$ERRORS" ] && is_latest; then
  printf 'Type check in %s (after editing %s):\n%s\n' "$CHECKOUT" "$FILE_PATH" "$ERRORS" >&2
  exit 2
fi

exit 0
