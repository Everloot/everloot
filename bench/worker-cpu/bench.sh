#!/usr/bin/env bash
# Host side: runs run.sh in a throwaway container on the internal Docker network "bench-net"
# (created with --internal: no route to the internet). Postgres (bench-pg) and PostgREST (bench-rest)
# are the only other hosts on that network. See README.md for the one-time setup.
#
#   SRC=<everloot checkout> LOCAL=<bench-only folder> ./bench.sh <run.sh arguments>
#   ./bench.sh sample 3      setup + golden capture/compare + 3 passes + summary
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
SRC=${SRC:?set SRC to an Everloot checkout with web/ built}
LOCAL=${LOCAL:?set LOCAL to the bench-only folder}
IMAGE=${IMAGE:-node:24-bookworm-slim}

SRC=$(cd "$SRC" && pwd)

# The source is mounted at its host path because the OpenNext build output embeds absolute paths
# (e.g. the @vercel/og wasm and font imports in handler.mjs); a different mount point breaks wrangler.
in_container() {
  docker run --rm --network bench-net --user "$(id -u):$(id -g)" -e BENCH_SRC="$SRC" \
    -v "$SRC:$SRC" -v "$here:/kit:ro" -v "$LOCAL:/local" \
    -v /etc/ssl/certs:/etc/ssl/certs:ro \
    "$IMAGE" bash /kit/run.sh "$@"
}

if [ "${1:-}" = "sample" ]; then
  n=${2:-3}
  in_container probe
  in_container setup
  in_container golden capture
  in_container golden compare
  for i in $(seq 1 "$n"); do in_container pass "$i"; done
  node "$here/summary.mjs" $(ls -1d "$LOCAL"/runs/*-pass* | tail -n "$n" | sed 's|$|/pass.json|')
else
  in_container "$@"
fi
