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
OVERRIDE='This flag turns off a release guard. Only the release owner can agree to it.'
RELEASE_TAG='(^|:)(tags/)?v?[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta|rc|candidate)[.0-9]*)?(:|$)'

# One word per line, without its quotes, and ';' between commands. Quoted text
# stays one word, so the words in a commit message do not count. The text that a
# heredoc gives to cat does not count either. A $(...) in double quotes runs, so
# its commands follow at the end. An apostrophe in a comment or a heredoc body
# must not hide the command after it.
split_words() {
  jq -Rrs '
    def words:
      match("(?<![^\\s;&|()])#[^\n]*|(?:[^\\s;&|()\"\u0027\\\\]++|\\\\[^\n]|\"(?:[^\"\\\\]++|\\\\[\\s\\S])*+\"|\u0027[^\u0027]*+\u0027)++|[;&|()\n]"; "g").string
      | select(startswith("#") | not);
    def plain:
      if test("^[;&|()\n]$") then ";" else gsub("[\"\u0027\\\\]"; "") | gsub("\n"; " ") end;
    gsub("\\\\\n"; " ")
    | gsub("(?<cat>\\bcat\\b[^\n;&|]*)?(?<open><<-?[ \t]*[\"\u0027]?(?<end>\\w+)[\"\u0027]?[^\n]*\n)(?<body>(?:[^\n]*\n)*?)(?<close>[ \t]*\\k<end>(?=[\n)]|$))";
        (.cat // "") + .open + (if .cat then "" else .body | gsub("[\"\u0027]"; "") end) + .close)
    | [words]
    | (.[] | plain),
      (.[] | select(test("^[^\"\u0027]*\u0027") | not)
        | match("\\$\\(([^()]*)\\)"; "g").captures[0].string
        | ";", (words | plain))'
}

ASK=0
judge() {
  while [[ "$1" =~ ^[A-Za-z_][A-Za-z0-9_]*= || "$1" =~ ^(command|env|exec|time|nohup)$ ]]; do shift; done
  local WORD SUBCOMMAND READ_ONLY=0 POSITIONAL=0 DELETE=0 RELEASE=0
  case "$1" in
    yarn)
      case " $* " in *" release:tag "*) ;; *) return ;; esac
      for WORD in "$@"; do
        case "$WORD" in --force|--allow-unverified-ref|--allow-missing-translations) ASK=1 ;; esac
      done
      ;;
    git|*/git)
      shift
      while [[ "$1" == -* ]]; do
        case "$1" in -C|-c) shift 2 || return ;; *) shift ;; esac
      done
      SUBCOMMAND="$1"
      shift
      case "$SUBCOMMAND" in
        tag)
          while [ $# -gt 0 ]; do
            case "$1" in
              # The next word is the value of the option.
              -m|-F|-u|-[asf]m|-[asf]F|--message|--file|--local-user|--cleanup|--sort|--format) shift ;;
              -l|--list|-d|--delete|-v|--verify|-n*|--contains*|--no-contains*|--merged*|--no-merged*|--points-at*) READ_ONLY=1 ;;
              [0-9]*">"*|">"*|"<"*) break ;;
              -*) ;;
              *) POSITIONAL=1 ;;
            esac
            shift
          done
          [ "$READ_ONLY" = 0 ] && [ "$POSITIONAL" = 1 ] && decide deny "$MANUAL"
          ;;
        push)
          while [ $# -gt 0 ]; do
            WORD="${1#+}"
            case "$WORD" in
              -o|--push-option|--receive-pack|--exec|--repo) shift ;;
              -d|--delete) DELETE=1 ;;
              --tags|--follow-tags|--mirror) RELEASE=1 ;;
              :*) ;;
              *refs/tags/*) RELEASE=1 ;;
              *) [[ "$WORD" =~ $RELEASE_TAG ]] && RELEASE=1 ;;
            esac
            shift
          done
          [ "$DELETE" = 0 ] && [ "$RELEASE" = 1 ] && decide deny "$MANUAL"
          ;;
      esac
      ;;
  esac
}

WORDS=()
while IFS= read -r WORD; do
  if [ "$WORD" = ";" ]; then
    judge "${WORDS[@]}"
    WORDS=()
  else
    WORDS+=("$WORD")
  fi
done < <(printf '%s\n;' "$COMMAND" | split_words)
judge "${WORDS[@]}"
[ "$ASK" = 1 ] && decide ask "$OVERRIDE"
exit 0
