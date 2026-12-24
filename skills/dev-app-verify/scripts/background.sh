#!/bin/sh
# Starts the built app (app/) as a background instance: no window on screen,
# never the active app, own profile, own inspector port. Run `yarn build` first.
# Usage: background.sh [inspector port, default 9340] [profile dir]
set -eu
port=${1:-9340}
profile=${2:-${TMPDIR:-/tmp}/rc-desktop-verify-profile}
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "background: port $port is in use. Pass a free port." >&2
  exit 1
fi
[ -f "$root/app/main.js" ] || { echo "background: no app/main.js. Run yarn build." >&2; exit 1; }
mkdir -p "$profile"
cd "$root"
exec node_modules/.bin/electron -r "$here/background.cjs" --inspect="$port" . --user-data-dir="$profile"
