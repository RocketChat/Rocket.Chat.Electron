#!/bin/sh
# Starts the built app (app/) as a background instance: no window on screen,
# never the active app, own profile, own inspector port. Run `yarn build` first.
# Returns when the app is ready. The app keeps running: stop it with
# `cdp.mjs --port <port> quit`.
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
log=$profile/background.log
: >"$log"
token=$$-$(date +%s)
RC_VERIFY_LAUNCH=$token nohup node_modules/.bin/electron -r "$here/background.cjs" \
  --inspect="$port" . --user-data-dir="$profile" >>"$log" 2>&1 </dev/null &
pid=$!

# Ready = the app menu of this launch. A hidden temporary window loads
# app/index.html earlier, and a quit before the menu can hang. The token refuses
# another instance that took the port: the checks would run on its build.
ready="return process.env.RC_VERIFY_LAUNCH === '$token' && !!electron.Menu.getApplicationMenu()?.getMenuItemById('addNewServer')"
tries=0
while [ "$tries" -lt 45 ] && kill -0 "$pid" 2>/dev/null; do
  if node "$here/cdp.mjs" --port "$port" --timeout 3000 main "$ready" 2>/dev/null | grep -q true; then
    echo "background: ready on port $port. Log: $log"
    exit 0
  fi
  tries=$((tries + 1))
  sleep 1
done
echo "background: the app is not ready (pid $pid). Last lines of $log:" >&2
tail -20 "$log" >&2
exit 1
