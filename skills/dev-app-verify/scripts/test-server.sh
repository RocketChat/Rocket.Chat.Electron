#!/bin/sh
# Starts the local test server (test-server/compose.yml) and returns when it
# answers on http://localhost:3300. RC_PORT sets another port. Starts Docker
# Desktop when it is not running.
# Stop it with: docker compose -f skills/dev-app-verify/test-server/compose.yml stop
set -eu
here=$(cd "$(dirname "$0")" && pwd)
port=${RC_PORT:-3300}
started=
if ! docker info >/dev/null 2>&1; then
  started=1
  open -g -j -a Docker
fi
# Docker Desktop opens its window in front of the user, also with -g -j, and
# some seconds after Docker answers. So hide it on each turn of both loops.
hide_docker() {
  [ -z "$started" ] || osascript -e 'tell application "System Events" to set visible of process "Docker Desktop" to false' >/dev/null 2>&1 || true
}
tries=0
until docker info >/dev/null 2>&1; do
  tries=$((tries + 1))
  [ "$tries" -lt 60 ] || { echo "test-server: Docker did not start." >&2; exit 1; }
  hide_docker
  sleep 1
done
docker compose -f "$here/../test-server/compose.yml" up -d --quiet-pull
tries=0
until curl -sf -m 3 -o /dev/null "localhost:$port/api/info"; do
  tries=$((tries + 1))
  [ "$tries" -lt 120 ] || { echo "test-server: no answer on port $port. Read: docker logs desktop-verify-rocketchat-1" >&2; exit 1; }
  hide_docker
  sleep 1
done
hide_docker
echo "test-server: ready on http://localhost:$port"
