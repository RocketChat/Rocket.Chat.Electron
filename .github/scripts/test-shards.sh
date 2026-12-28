#!/usr/bin/env bash
# Runs the full Jest suite as several processes at once, one shard each.
#
#   test-shards.sh <yarn script> <number of shards>
#
# The Electron runner of Jest accepts one worker only, so one process leaves
# most of the CPU idle. Each shard prints its output in one block when it ends.
#
# Not for Windows: with three shards on one runner, the window process of a test
# ended in 5 of 24 runs, and the Electron runner of Jest then waits forever.
set -uo pipefail

script="$1"
count="$2"
logs="$(mktemp -d)"

# When the job times out, show how far each shard came.
trap 'tail -n 40 "$logs"/*.log; exit 1' INT TERM

# Electron unpacks itself on its first start. Shards that do this at the same
# time can wait for each other forever, so do it once before they start.
node node_modules/electron/install.js || exit 1

pids=()
for i in $(seq "$count"); do
  yarn "$script" --shard="$i/$count" --coverageDirectory="coverage/shard-$i" \
    > "$logs/shard-$i.log" 2>&1 &
  pids+=("$!")
done

failed=0
for i in $(seq "$count"); do
  code=0
  wait "${pids[$((i - 1))]}" || code=$?
  if [ "$code" -eq 0 ]; then
    echo "::group::Shard $i/$count passed after ${SECONDS}s"
    cat "$logs/shard-$i.log"
    echo '::endgroup::'
  else
    failed=1
    cat "$logs/shard-$i.log"
    echo "::error::Shard $i/$count failed with exit code $code"
  fi
done
exit "$failed"
