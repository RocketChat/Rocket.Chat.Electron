#!/bin/bash
# Release tags come only from 'yarn release:tag'. A tag push starts a public
# release build, and a tag made by hand skips the branch, version and
# translation guards. Deny a manual tag, and ask before a guard is overridden.
# Listing and deleting tags stay allowed (the ship-release skill needs both).

COMMAND=$(jq -r '.tool_input.command // empty' 2>/dev/null)
case "$COMMAND" in *tag*|*push*) ;; *) exit 0 ;; esac

decide() {
  jq -n --arg d "$1" --arg r "$2" \
    '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:$d,permissionDecisionReason:$r}}'
  exit 0
}
MANUAL='Create release tags with yarn release:tag. A tag made by hand skips its guards (docs/release-process.md).'

set -f
# Judge each command on its own, so the words in a commit message do not count.
while IFS= read -r SEGMENT; do
  # shellcheck disable=SC2086
  set -- $SEGMENT
  while [[ "$1" =~ ^[A-Za-z_][A-Za-z0-9_]*= || "$1" =~ ^\(*(command|env|exec|time|nohup)?$ && $# -gt 0 ]]; do shift; done
  case "${1#(}" in
    yarn)
      case " $* " in *" release:tag"*) ;; *) continue ;; esac
      case " $*" in
        *" --force"*|*" --allow-unverified-ref"*|*" --allow-missing-translations"*)
          decide ask 'This flag turns off a release guard. Only the release owner can agree to it.' ;;
      esac
      ;;
    git|*/git)
      shift
      while [[ "$1" == -* ]]; do
        case "$1" in -C|-c) shift 2 || break ;; *) shift ;; esac
      done
      SUBCOMMAND="$1"
      shift
      case "$SUBCOMMAND" in
        tag)
          READ_ONLY=0 POSITIONAL=0
          for WORD in "$@"; do
            case "$WORD" in
              -l|--list|-d|--delete|-v|--verify|-n*|--contains*|--no-contains*|--merged*|--no-merged*|--points-at*) READ_ONLY=1 ;;
              [0-9]*">"*|">"*|"<"*) break ;;
              -*) ;;
              *) POSITIONAL=1 ;;
            esac
          done
          [ "$READ_ONLY" = 0 ] && [ "$POSITIONAL" = 1 ] && decide deny "$MANUAL"
          ;;
        push)
          case " $* " in *" --delete "*|*" -d "*) continue ;; esac
          for WORD in "$@"; do
            WORD="${WORD//[\"\']/}"
            case "$WORD" in
              --tags|--follow-tags|--mirror) decide deny "$MANUAL" ;;
              :*) ;;
              *refs/tags/*) decide deny "$MANUAL" ;;
              *) [[ "$WORD" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+ ]] && decide deny "$MANUAL" ;;
            esac
          done
          ;;
      esac
      ;;
  esac
done < <(printf '%s\n' "${COMMAND//[&|;]/$'\n'}")
exit 0
