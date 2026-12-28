#!/bin/bash
# Tests for typecheck.sh with a fake tsc that records each start and finish.
# Usage: bash .claude/hooks/typecheck.test.sh [path/to/hook]

HOOK="${1:-$(cd "$(dirname "$0")" && pwd)/typecheck.sh}"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 TMPDIR="$TMP" LOG="$TMP/log"
export CLAUDE_PROJECT_DIR="$TMP/repo"

git init -q "$CLAUDE_PROJECT_DIR"
TSC_BIN="$CLAUDE_PROJECT_DIR/node_modules/@typescript/native/bin/tsc"
mkdir -p "$(dirname "$TSC_BIN")"
touch "$CLAUDE_PROJECT_DIR/a.ts" "$CLAUDE_PROJECT_DIR/tsconfig.check.json"
cat > "$TSC_BIN" <<'TSC'
#!/bin/bash
# Like the real launcher, it does the work in a child process.
{
  sh -c 'echo "$PPID"' >> "$LOG.pids"
  echo start >> "$LOG"
  sleep "$FAKE_TSC_SECONDS"
  echo finish >> "$LOG"
  echo "a.ts(1,1): error TS1: fake"
} &
wait
TSC
chmod +x "$TSC_BIN"

edit() {
  jq -n --arg f "$CLAUDE_PROJECT_DIR/a.ts" '{tool_input: {file_path: $f}}' | bash "$HOOK" 2> "$TMP/err.$1"
  echo $? > "$TMP/exit.$1"
}
FAIL=0
check() {
  if [ "$2" = "$3" ]; then echo "ok   - $1"; else echo "FAIL - $1 (expected '$2', got '$3')"; FAIL=1; fi
}
count() { grep -c "$1" "$LOG"; }
token() { cat "$TMP"/claude-typecheck-* 2>/dev/null; }
# Wait for a real event, so that a slow machine cannot change the result.
wait_until() {
  for _ in $(seq 200); do "$@" && return; sleep 0.1; done
  echo "FAIL - timed out: $*"; exit 1
}
token_changed() { [ -n "$(token)" ] && [ "$(token)" != "$BEFORE" ]; }
edit_and_register() { BEFORE=$(token); edit "$1" & wait_until token_changed; }
started() { [ -s "$LOG" ]; }

: > "$LOG"
export TYPECHECK_WAIT=5 FAKE_TSC_SECONDS=0
edit_and_register 1; edit_and_register 2; edit_and_register 3; wait
check "a burst of edits starts one check" 1 "$(count start)"
check "the last edit reports the error" 2 "$(cat "$TMP/exit.3")"
check "the error text reaches stderr" 1 "$(grep -c 'error TS1' "$TMP/err.3")"

: > "$LOG"; : > "$LOG.pids"
export TYPECHECK_WAIT=0
FAKE_TSC_SECONDS=20 edit 1 & wait_until started; edit 2 & wait
check "a newer edit stops the running check" "2 1" "$(count start) $(count finish)"
COMPILER=$(head -1 "$LOG.pids")
check "the stopped check leaves no compiler running" "started, stopped" "${COMPILER:+started}, $(kill -0 "$COMPILER" 2>/dev/null || echo stopped)"
check "the stopped check stays silent" 0 "$(cat "$TMP/exit.1")"
check "the newer check reports the error" 2 "$(cat "$TMP/exit.2")"

# An older branch or install has only TypeScript 5.
mkdir -p "$CLAUDE_PROJECT_DIR/node_modules/.bin"
printf '#!/bin/bash\necho "a.ts(1,1): error TS5: $*"\n' > "$CLAUDE_PROJECT_DIR/node_modules/.bin/tsc"
chmod +x "$CLAUDE_PROJECT_DIR/node_modules/.bin/tsc"
rm "$CLAUDE_PROJECT_DIR/tsconfig.check.json"
edit 4
check "a branch without the TypeScript 7 config uses TypeScript 5" "2 1" "$(cat "$TMP/exit.4") $(grep -c 'error TS5: --noEmit' "$TMP/err.4")"
touch "$CLAUDE_PROJECT_DIR/tsconfig.check.json"; rm "$TSC_BIN"
edit 5
check "an install without TypeScript 7 uses TypeScript 5" "2 1" "$(cat "$TMP/exit.5") $(grep -c 'error TS5: --noEmit' "$TMP/err.5")"
rm -r "$CLAUDE_PROJECT_DIR/node_modules"
edit 6
check "a checkout without node_modules is skipped" 0 "$(cat "$TMP/exit.6")"

exit $FAIL
