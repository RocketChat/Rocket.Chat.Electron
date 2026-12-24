#!/bin/bash
# Tests for guard-release-tags.sh. Usage: bash .claude/hooks/guard-release-tags.test.sh
# Set HOOK_SHELL=/bin/bash to run the hook under the macOS system bash 3.2.

HOOK="$(cd "$(dirname "$0")" && pwd)/guard-release-tags.sh"
FAIL=0

run_case() {
  local EXPECT="$1" CMD="$2" GOT
  GOT=$(jq -n --arg c "$CMD" '{tool_input:{command:$c}}' | "${HOOK_SHELL:-bash}" "$HOOK" |
    jq -r '.hookSpecificOutput.permissionDecision // empty')
  GOT="${GOT:-allow}"
  if [ "$GOT" = "$EXPECT" ]; then echo "ok   - $GOT: $CMD"; else
    FAIL=$((FAIL + 1))
    echo "FAIL - expected $EXPECT, got $GOT: $CMD"
  fi
}

run_case deny 'git tag 4.20.0'
run_case deny 'git tag -a 4.20.0 -m release'
run_case deny 'git -C ../wt tag -f 4.20.0'
run_case deny 'cd ../wt && git tag 4.20.0 && echo done'
run_case deny 'FOO=1 git tag 4.20.0'
run_case deny 'git push --tags'
run_case deny 'git push origin --follow-tags'
run_case deny 'git push origin 4.20.0'
run_case deny 'git push origin refs/tags/4.20.0'
run_case ask 'yarn release:tag --yes --allow-missing-translations'
run_case ask '(cd "$RELEASE_WT" && yarn release:tag --force)'
run_case ask 'yarn release:tag --allow-unverified-ref'
run_case allow 'yarn release:tag --yes'
run_case allow 'git tag'
run_case allow 'git tag 2>/dev/null'
run_case allow "git -c versionsort.suffix=- tag --list '[0-9]*' --sort=-v:refname | head -5"
run_case allow 'git tag --contains abc123'
run_case allow 'git -C "$RELEASE_WT" tag -d 4.20.0 2>/dev/null || true'
run_case allow 'git push origin :refs/tags/4.20.0'
run_case allow 'git push --delete origin 4.20.0'
run_case allow 'git push -u origin chore/release-4.20.0'
run_case allow 'git fetch origin dev master --tags'
run_case allow 'git commit -m "docs: say when to use git tag 4.20.0"'
run_case allow 'git push --force-with-lease origin fix/tag-list'

[ "$FAIL" = 0 ] && echo "All passed." || { echo "$FAIL failed."; exit 1; }
