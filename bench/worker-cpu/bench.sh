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

# Mounts. Fixed inputs are read only for the app under test: LOCAL/env (bench.env, image), LOCAL/d1
# (pinned release SQL) and LOCAL/golden (baseline pages). Each step gets one new writable folder,
# LOCAL/runs/<stamp>-<sha>-<step>.<random>, created atomically by mktemp so two runs started in the same
# second never share it, mounted at /out; nothing else in LOCAL is writable. The disposable copy
# LOCAL/build/<sha> stays writable (it is this commit's own output). The build output embeds absolute paths
# (e.g. the @vercel/og wasm and font imports in handler.mjs), so the copy is mounted at its own host path.
RUNS=()
new_run() {
  mkdir -p "$LOCAL/runs"
  RUN=$(mktemp -d "$LOCAL/runs/$(date -u +%Y%m%dT%H%M%SZ)-$SHA-$1.XXXXXX") || { echo "cannot create a run folder" >&2; exit 1; }
  chmod 755 "$RUN"; RUNS+=("$RUN")
}
container() { # $@ = run.sh arguments; EXTRA = extra docker args (golden capture only)
  mkdir -p "$LOCAL/golden"
  docker run --rm --network bench-net --user "$(id -u):$(id -g)" \
    -e BENCH_SRC="$BUILD" -e BENCH_SHA="$SHA" -e BENCH_RUN=/out ${GOLDEN:+-e GOLDEN="$GOLDEN"} \
    -v "$BUILD:$BUILD" -v "$here:/kit:ro" \
    -v "$LOCAL/env:/local/env:ro" -v "$LOCAL/d1:/local/d1:ro" -v "$LOCAL/golden:/local/golden:ro" \
    "${EXTRA[@]}" -v "$RUN:/out" -v /etc/ssl/certs:/etc/ssl/certs:ro \
    "$IMAGE" bash /kit/run.sh "$@"
}
in_container() { # $1 = step label for the run folder, rest = run.sh arguments
  require_internal_net
  [ -d "$BUILD/web/.open-next" ] || { echo "no build for $SHA; run ./bench.sh build $REF first" >&2; exit 1; }
  local step=$1; shift
  new_run "$step"
  container "$@"
}

EXTRA=()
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
    # Dependencies: the only step with outside network (npm registry), no bench env and no LOCAL mount.
    # web links packages/protocol (file:) and imports kb/src, so all three lock files are installed.
    # Install scripts are skipped: the Worker bundle only uses JavaScript and the prebuilt workerd/esbuild
    # platform packages, and the native SQLite module (Node-only tooling) would need a compiler.
    for d in packages/protocol kb web; do
      [ -f "$BUILD/$d/package-lock.json" ] || continue
      echo "[build] npm ci in $d"
      docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$BUILD:$BUILD" -w "$BUILD/$d" "$IMAGE" \
        npm ci --no-audit --no-fund --loglevel=error --ignore-scripts
    done
    # Build: internal network, bench env only (read only).
    new_run build
    container build
    ;;
  golden)
    if [ "${2:-}" = capture ]; then
      # Explicit operator step: the only one that writes golden pages. The destination LOCAL/golden/<sha>
      # is the single writable golden folder; the rest of LOCAL/golden stays read only.
      dest=$LOCAL/golden/$SHA
      if [ -e "$dest" ] && [ -n "$(ls -A "$dest")" ]; then echo "[golden] $dest is not empty; refusing" >&2; exit 1; fi
      mkdir -p "$dest"
      EXTRA=(-v "$dest:/local/golden/$SHA")
      set +e; in_container golden-capture golden capture; code=$?; set -e
      # The first successful capture becomes the baseline (written here, on the host).
      if [ "$code" = 0 ] && [ ! -f "$LOCAL/golden/BASELINE" ]; then
        echo "$SHA" > "$LOCAL/golden/BASELINE"; echo "[golden] baseline set to $SHA"
      fi
      exit "$code"
    fi
    in_container "golden-${2:-}" "$@"
    ;;
  sample)
    n=${2:-3}
    in_container probe probe
    in_container golden-compare golden compare
    for i in $(seq 1 "$n"); do in_container "pass$i" pass "$i"; done
    passes=(); for r in "${RUNS[@]}"; do case "$r" in *-pass[0-9]*) passes+=("/local/runs/${r##*/}/pass.json") ;; esac; done
    docker run --rm --network none -v "$here:/kit:ro" -v "$LOCAL/runs:/local/runs:ro" "$IMAGE" \
      node /kit/summary.mjs "${passes[@]}"
    ;;
  teardown)
    # Removes this commit's disposable copy only. The containers, network and LOCAL files are removed by
    # hand (README "Teardown"), because they are shared by every commit under test.
    [ -d "$BUILD" ] && rm -rf "$BUILD" && echo "[teardown] removed $BUILD"
    ;;
  pass) in_container "pass${2:?pass number}" "$@" ;;
  ""|-h|--help) echo "usage: bench.sh build|golden capture|golden compare|pass <n>|sample <n>|preview|probe|teardown"; exit 2 ;;
  *) in_container "$1" "$@" ;;
esac
