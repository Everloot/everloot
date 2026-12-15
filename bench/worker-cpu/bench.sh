#!/usr/bin/env bash
# Host side. Every step runs in a throwaway container. The checkout in SRC is only read (git clone);
# the build, its dependencies and all Wrangler state live in a disposable copy under LOCAL/build/<sha>.
#
#   SRC=<everloot checkout> LOCAL=<bench-only folder> ./bench.sh build [<git ref>]
#   SRC=... LOCAL=... [REF=<git ref>] ./bench.sh <run.sh arguments>
#   SRC=... LOCAL=... [REF=<git ref>] ./bench.sh sample 3     probe + golden compare + 3 passes + summary
#
# Only the dependency install (`npm ci`) uses the default Docker network, to reach the npm registry.
# The build, golden captures, passes and preview run on the internal network "bench-net", whose only
# other hosts are the local Postgres (bench-pg) and PostgREST (bench-rest). See README.md.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
SRC=${SRC:?set SRC to an Everloot checkout}
LOCAL=${LOCAL:?set LOCAL to the bench-only folder}
# Pin the image by digest in LOCAL/env/image (see README); the tag is only a fallback.
IMAGE=${IMAGE:-$(cat "$LOCAL/env/image" 2>/dev/null || echo node:24-bookworm)}
SRC=$(cd "$SRC" && pwd); LOCAL=$(cd "$LOCAL" && pwd)
REF=${REF:-HEAD}
SHA=$(git -C "$SRC" rev-parse --verify "$REF^{commit}")
BUILD=$LOCAL/build/$SHA

# Fail closed unless bench-net exists and is internal (no route out).
require_internal_net() {
  [ "$(docker network inspect -f '{{.Internal}}' bench-net 2>/dev/null)" = "true" ] || {
    echo "bench-net is missing or not --internal; refusing to run" >&2; exit 1; }
}

# The build output embeds absolute paths (e.g. the @vercel/og wasm and font imports in handler.mjs), so
# the disposable copy is mounted at its own host path.
in_container() {
  require_internal_net
  [ -d "$BUILD/web/.open-next" ] || { echo "no build for $SHA; run ./bench.sh build $REF first" >&2; exit 1; }
  docker run --rm --network bench-net --user "$(id -u):$(id -g)" -e BENCH_SRC="$BUILD" -e BENCH_SHA="$SHA" \
    -v "$BUILD:$BUILD" -v "$here:/kit:ro" -v "$LOCAL:/local" \
    -v /etc/ssl/certs:/etc/ssl/certs:ro \
    "$IMAGE" bash /kit/run.sh "$@"
}

case "${1:-}" in
  build)
    require_internal_net
    if [ -e "$BUILD" ]; then echo "[build] $BUILD exists; remove it to rebuild" >&2; exit 1; fi
    mkdir -p "$LOCAL/build"
    # A separate clone (the build's cache-version step reads the git file list), detached at SHA and with
    # no remote, so nothing in it can be pushed and SRC is never written.
    git clone --quiet --no-hardlinks --no-checkout "$SRC" "$BUILD"
    git -C "$BUILD" remote remove origin
    git -C "$BUILD" -c advice.detachedHead=false checkout --quiet --detach "$SHA"
    echo "[build] $SHA cloned to $BUILD"
    # Dependencies: the only step with outside network (npm registry), no bench env, no app code run
    # beyond npm's own install scripts.
    # web links packages/protocol (file:) and imports kb/src, so all three lock files are installed.
    # Install scripts are skipped: the Worker bundle only uses JavaScript and the prebuilt workerd/esbuild
    # platform packages, and the native SQLite module (Node-only tooling) would need a compiler.
    for d in packages/protocol kb web; do
      [ -f "$BUILD/$d/package-lock.json" ] || continue
      echo "[build] npm ci in $d"
      docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$BUILD:$BUILD" -w "$BUILD/$d" "$IMAGE" \
        npm ci --no-audit --no-fund --loglevel=error --ignore-scripts
    done
    # Build: internal network, bench env only.
    docker run --rm --network bench-net --user "$(id -u):$(id -g)" -e BENCH_SRC="$BUILD" -e BENCH_SHA="$SHA" \
      -v "$BUILD:$BUILD" -v "$here:/kit:ro" -v "$LOCAL:/local" -v /etc/ssl/certs:/etc/ssl/certs:ro \
      "$IMAGE" bash /kit/run.sh build
    ;;
  sample)
    n=${2:-3}
    in_container probe
    in_container golden compare
    for i in $(seq 1 "$n"); do in_container pass "$i"; done
    docker run --rm --network none -v "$here:/kit:ro" -v "$LOCAL:/local:ro" "$IMAGE" node /kit/summary.mjs \
      $(cd "$LOCAL" && ls -1d runs/*-"$SHA"-pass* | tail -n "$n" | sed 's|^|/local/|; s|$|/pass.json|')
    ;;
  teardown)
    # Removes this commit's disposable copy only. The containers, network and LOCAL files are removed by
    # hand (README "Teardown"), because they are shared by every commit under test.
    [ -d "$BUILD" ] && rm -rf "$BUILD" && echo "[teardown] removed $BUILD"
    ;;
  *) in_container "$@" ;;
esac
