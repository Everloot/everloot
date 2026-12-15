#!/usr/bin/env bash
# Runs inside the bench container (see bench.sh), on the internal Docker network "bench-net" (no route out).
#   run.sh build            npm run cf:build in the disposable copy, with the bench env only
#   run.sh pass <n>         one measured pass on a fresh, empty persist folder
#   run.sh golden capture   capture golden pages for this commit into /local/golden/<sha>
#   run.sh golden compare   compare this commit against the baseline golden (/local/golden/BASELINE)
#   run.sh preview          AC-1: `opennextjs-cloudflare preview` starts and serves one page
#   run.sh probe            AC-1: outside requests to non-production canaries must all fail
# Layout inside the container: $BENCH_SRC = the disposable copy of one commit ($BENCH_SHA), mounted at its
# host path; /kit = this folder (read only); /local = bench-only files that are never committed (env,
# pinned D1 SQL, runs, golden HTML).
set -euo pipefail
export WRANGLER_SEND_METRICS=false NEXT_TELEMETRY_DISABLED=1 HOME=/tmp CI=1
WEB=${BENCH_SRC:?BENCH_SRC not set}/web; SHA=${BENCH_SHA:?BENCH_SHA not set}; KIT=/kit; LOCAL=/local
ENV_FILE=$LOCAL/env/bench.env
PORT=8787
cd "$WEB"
mkdir -p "$LOCAL/runs"
stamp() { date -u +%Y%m%dT%H%M%SZ; }

start_proxy() {
  if ! (exec 3<>/dev/tcp/127.0.0.1/54321) 2>/dev/null; then
    UPSTREAM=http://bench-rest:3000 PORT=54321 node "$KIT/proxy.mjs" > "$LOCAL/runs/proxy.log" 2>&1 &
    sleep 1
  fi
}

# A new, empty persist folder with only the pinned release loaded into local D1. No incremental cache,
# no prerendered pages: every benchmark request is a cold render (score.mjs rejects any cache hit).
fresh_state() {
  local p=$1
  [ ! -e "$p" ] || { echo "persist folder $p already exists" >&2; exit 1; }
  mkdir -p "$p"
  for f in "$LOCAL"/d1/*.sql; do
    npx wrangler d1 execute KNOWLEDGE_D1 --local --persist-to "$p" --file "$f" -y > /dev/null
  done
  echo "[state] fresh persist folder $p (D1 release only)"
}

golden_dir() { # the baseline golden set, unless GOLDEN names another commit
  local g=${GOLDEN:-$(cat "$LOCAL/golden/BASELINE" 2>/dev/null || true)}
  [ -n "$g" ] && [ -f "$LOCAL/golden/$g/statuses.json" ] || { echo "no golden set; run 'golden capture' on the baseline first" >&2; exit 1; }
  echo "$LOCAL/golden/$g"
}

start_dev() { # $1 = persist folder, $2 = log
  npx wrangler dev --local --ip 127.0.0.1 --port $PORT --persist-to "$1" --env-file "$ENV_FILE" \
    --show-interactive-dev-session=false > "$2" 2>&1 &
  DEV_PID=$!
  for _ in $(seq 1 120); do
    if curl_ok; then return 0; fi
    sleep 1
  done
  echo "wrangler dev did not start; see $2"; tail -n 30 "$2"; exit 1
}
curl_ok() { node -e 'fetch("http://127.0.0.1:'$PORT'/robots.txt").then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))'; }
stop_dev() {
  kill "$DEV_PID" 2>/dev/null || true; wait "$DEV_PID" 2>/dev/null || true
  for p in /proc/[0-9]*; do [ "$(cat "$p/comm" 2>/dev/null)" = workerd ] && kill "${p#/proc/}" 2>/dev/null; done; sleep 1
}

case "${1:-}" in
  build)
    run="$LOCAL/runs/$(stamp)-$SHA-build"; mkdir -p "$run"
    set -a; . "$ENV_FILE"; set +a   # bench values only; no R2 or production keys, so fetch-release skips
    start_proxy
    echo "[build] $SHA in $BENCH_SRC; log $run/build.log"
    npm run cf:build > "$run/build.log" 2>&1 || { tail -n 40 "$run/build.log"; exit 1; }
    tail -n 5 "$run/build.log"
    ;;
  pass)
    n=${2:?pass number}
    g=$(golden_dir)
    run="$LOCAL/runs/$(stamp)-$SHA-pass$n"; mkdir -p "$run"
    persist="$run/persist"
    fresh_state "$persist"
    start_proxy
    start_dev "$persist" "$run/wrangler.log"
    set +e
    node "$KIT/score.mjs" --base http://127.0.0.1:$PORT --persist "$persist" --golden "$g" --sha "$SHA" --out "$run/pass.json" | tee "$run/score.log"
    code=${PIPESTATUS[0]}
    stop_dev
    exit "$code"
    ;;
  golden)
    mode=${2:?capture or compare}
    run="$LOCAL/runs/$(stamp)-$SHA-golden-$mode"; mkdir -p "$run"
    if [ "$mode" = capture ]; then dir="$LOCAL/golden/$SHA"; else dir=$(golden_dir); fi
    fresh_state "$run/persist"
    start_proxy
    start_dev "$run/persist" "$run/wrangler.log"
    set +e
    node "$KIT/golden.mjs" "$mode" --base http://127.0.0.1:$PORT --dir "$dir" --sha "$SHA" | tee "$run/golden.log"
    code=${PIPESTATUS[0]}
    stop_dev
    # The first successful capture becomes the baseline that every later commit is compared against.
    if [ "$mode" = capture ] && [ "$code" = 0 ] && [ ! -f "$LOCAL/golden/BASELINE" ]; then
      echo "$SHA" > "$LOCAL/golden/BASELINE"; echo "[golden] baseline set to $SHA"
    fi
    exit "$code"
    ;;
  preview)
    run="$LOCAL/runs/$(stamp)-$SHA-preview"; mkdir -p "$run"
    fresh_state "$run/persist"
    start_proxy
    # The preview CLI does not hand --env-file to `wrangler dev` and turns off wrangler's .env loading, so
    # each bench value goes in as a `--var` (local values only; nothing is written into the copy).
    vars=(); while IFS= read -r line; do
      case "$line" in ''|'#'*) continue ;; esac
      vars+=("--var=${line%%=*}:${line#*=}")
    done < "$ENV_FILE"
    npx opennextjs-cloudflare preview --ip=127.0.0.1 --port=$PORT --persist-to="$run/persist" "${vars[@]}" > "$run/preview.log" 2>&1 &
    DEV_PID=$!
    for _ in $(seq 1 180); do curl_ok && break; sleep 1; done
    node -e 'fetch("http://127.0.0.1:'$PORT'/armory/us/guilds/iron-vigil").then(async r=>{const t=await r.text();require("fs").writeFileSync(process.argv[1],t);console.log("[preview] GET /armory/us/guilds/iron-vigil ->",r.status,t.length,"bytes, title:",(t.match(/<title>([^<]*)/)||[])[1],/Iron Vigil/.test(t)?"(guild name rendered)":"(guild name missing)")})' "$run/page.html" | tee -a "$run/preview.log"
    stop_dev
    echo "[preview] log $run/preview.log"
    ;;
  probe)
    # Non-production canaries only: a public test domain and a bare public IP (no DNS needed). Any answer
    # at all, even an error status, means the network is open, and the probe fails.
    node -e '
      const targets = ["https://example.com/", "http://1.1.1.1/"];
      Promise.all(targets.map(async (u) => {
        const t = Date.now();
        try { const r = await fetch(u, { signal: AbortSignal.timeout(8000), redirect: "manual" });
          console.log("[probe] OPEN:", u, "answered", r.status); return false; }
        catch (e) { console.log("[probe] blocked:", u, "failed after", Date.now() - t, "ms:", e.cause?.code ?? e.name, e.cause?.message ?? e.message); return true; }
      })).then((ok) => { if (ok.every(Boolean)) console.log("[probe] PASS: no outside request got through");
        else { console.log("[probe] FAIL: the network is not closed"); process.exit(1); } });'
    ;;
  *) echo "usage: run.sh build|pass <n>|golden capture|compare|preview|probe"; exit 2 ;;
esac
