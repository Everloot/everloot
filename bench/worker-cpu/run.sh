#!/usr/bin/env bash
# Runs inside the bench container (see bench.sh), which sits on a Docker network with no route out.
#   run.sh setup            build the base local state: prerendered pages (populateCache local)
#   run.sh pass <n>         one measured pass on a fresh persist folder
#   run.sh golden capture|compare
#   run.sh preview          AC-1: `opennextjs-cloudflare preview` starts and serves one page
#   run.sh probe            AC-1: one outside request, which must be blocked
# Layout inside the container: $BENCH_SRC = an Everloot checkout with web/ built (npm run cf:build), mounted
# at its host path; /kit = this folder; /local = bench-only files that are never committed (env, D1 SQL,
# runs, golden HTML).
set -euo pipefail
export WRANGLER_SEND_METRICS=false NEXT_TELEMETRY_DISABLED=1 HOME=/tmp CI=1
WEB=${BENCH_SRC:?BENCH_SRC not set}/web; KIT=/kit; LOCAL=/local
ENV_FILE=$LOCAL/env/bench.env
PORT=8787
cd "$WEB"

start_proxy() {
  if ! (exec 3<>/dev/tcp/127.0.0.1/54321) 2>/dev/null; then
    UPSTREAM=http://bench-rest:3000 PORT=54321 node "$KIT/proxy.mjs" > "$LOCAL/runs/proxy.log" 2>&1 &
    sleep 1
  fi
}

fresh_state() { # $1 = persist folder; copies the base state (build output only) and loads the release into D1
  local p=$1
  rm -rf "$p"; mkdir -p "$p"
  cp -a "$LOCAL/base-state/." "$p/"
  for f in "$LOCAL"/d1/*.sql; do
    npx wrangler d1 execute KNOWLEDGE_D1 --local --persist-to "$p" --file "$f" -y > /dev/null
  done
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

mkdir -p "$LOCAL/runs"
case "${1:-}" in
  setup)
    rm -rf "$LOCAL/base-state"; mkdir -p "$LOCAL/base-state"
    rm -rf .wrangler/state
    npx opennextjs-cloudflare populateCache local > "$LOCAL/runs/setup.log" 2>&1 || { tail -n 30 "$LOCAL/runs/setup.log"; exit 1; }
    tail -n 3 "$LOCAL/runs/setup.log"
    cp -a .wrangler/state/. "$LOCAL/base-state/"
    echo "[setup] base state in $LOCAL/base-state"
    ;;
  pass)
    n=${2:?pass number}
    stamp=$(date -u +%Y%m%dT%H%M%SZ)
    run="$LOCAL/runs/$stamp-pass$n"; mkdir -p "$run"
    persist="$run/persist"
    fresh_state "$persist"
    start_proxy
    start_dev "$persist" "$run/wrangler.log"
    node "$KIT/score.mjs" --base http://127.0.0.1:$PORT --persist "$persist" --out "$run/pass.json" | tee "$run/score.log"
    stop_dev
    ;;
  golden)
    mode=${2:?capture or compare}
    run="$LOCAL/runs/$(date -u +%Y%m%dT%H%M%SZ)-golden-$mode"; mkdir -p "$run"
    fresh_state "$run/persist"
    start_proxy
    start_dev "$run/persist" "$run/wrangler.log"
    set +e
    node "$KIT/golden.mjs" "$mode" --base http://127.0.0.1:$PORT --dir "$LOCAL/golden" | tee "$run/golden.log"
    code=${PIPESTATUS[0]}
    stop_dev
    exit "$code"
    ;;
  preview)
    run="$LOCAL/runs/$(date -u +%Y%m%dT%H%M%SZ)-preview"; mkdir -p "$run"
    fresh_state "$run/persist"   # same D1 release and prerendered pages as a pass
    start_proxy
    # The preview CLI does not hand --env-file to `wrangler dev` and turns off wrangler's .env loading, so
    # each bench value goes in as a `--var` (local values only; nothing is written into the checkout).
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
    node -e 'const t=Date.now();fetch("https://everloot.app/",{signal:AbortSignal.timeout(8000)}).then(r=>console.log("[probe] NOT BLOCKED: outside request returned",r.status)).catch(e=>console.log("[probe] blocked: outside request to https://everloot.app/ failed after",Date.now()-t,"ms:",e.cause?.code??e.name,e.cause?.message??e.message))'
    ;;
  *) echo "usage: run.sh setup|pass <n>|golden capture|compare|preview|probe"; exit 2 ;;
esac
