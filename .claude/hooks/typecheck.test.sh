#!/bin/bash
# Tests for typecheck.sh with a fake tsc that records each start and finish.
# Usage: bash .claude/hooks/typecheck.test.sh [path/to/hook]

HOOK="${1:-$(cd "$(dirname "$0")" && pwd)/typecheck.sh}"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 TMPDIR="$TMP" LOG="$TMP/log"
export CLAUDE_PROJECT_DIR="$TMP/repo"

git init -q "$CLAUDE_PROJECT_DIR"
mkdir -p "$CLAUDE_PROJECT_DIR/node_modules/.bin"
touch "$CLAUDE_PROJECT_DIR/a.ts"
cat > "$CLAUDE_PROJECT_DIR/node_modules/.bin/tsc" <<'TSC'
#!/bin/bash
echo start >> "$LOG"
sleep 2
echo finish >> "$LOG"
echo "a.ts(1,1): error TS1: fake"
TSC
chmod +x "$CLAUDE_PROJECT_DIR/node_modules/.bin/tsc"

edit() {
  jq -n --arg f "$CLAUDE_PROJECT_DIR/a.ts" '{tool_input: {file_path: $f}}' | bash "$HOOK" 2> "$TMP/err.$1"
  echo $? > "$TMP/exit.$1"
}
FAIL=0
check() {
  if [ "$2" = "$3" ]; then echo "ok   - $1"; else echo "FAIL - $1 (expected '$2', got '$3')"; FAIL=1; fi
}
count() { grep -c "$1" "$LOG"; }

: > "$LOG"
export TYPECHECK_WAIT=1
edit 1 & edit 2 & sleep 0.3; edit 3 & wait
check "a burst of edits starts one check" 1 "$(count start)"
check "the last edit reports the error" 2 "$(cat "$TMP/exit.3")"
check "the error text reaches stderr" 1 "$(grep -c 'error TS1' "$TMP/err.3")"

: > "$LOG"
edit 1 & sleep 2; edit 2 & wait
check "a newer edit stops the running check" "2 1" "$(count start) $(count finish)"
check "the stopped check stays silent" 0 "$(cat "$TMP/exit.1")"
check "the newer check reports the error" 2 "$(cat "$TMP/exit.2")"

exit $FAIL
