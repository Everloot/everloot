// One measured pass: per-request CPU of the workerd processes, read from Linux schedstat.
//
//   node score.mjs --base http://127.0.0.1:8787 --golden <golden dir> --persist <dir> --out <pass.json>
//
// A pass is invalid (no score, exit 1) if any measured URL answers anything but 200, differs from the
// golden status, or is served from a cache.
//
// Requests are sent one at a time, so the CPU the workerd processes use between "before" and "after"
// belongs to that request (plus idle background work, which is measured first and subtracted).
// schedstat's first field is on-CPU time in nanoseconds, summed over every thread of every workerd.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { GROUPS, WARMUP, allUrls } from "./urls.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const base = args.base ?? "http://127.0.0.1:8787";
const IDLE_MS = Number(args["idle-ms"] ?? 5000);
const SETTLE_MS = Number(args["settle-ms"] ?? 50);

function workerdPids() {
  const pids = [];
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try { if (readFileSync(`/proc/${d}/comm`, "utf8").trim() === "workerd") pids.push(d); } catch { /* exited */ }
  }
  if (!pids.length) throw new Error("no workerd process found");
  return pids;
}

let PIDS = [];
function cpuNs() {
  let total = 0n;
  for (const pid of PIDS) {
    let tasks = [];
    try { tasks = readdirSync(`/proc/${pid}/task`); } catch { continue; }
    for (const t of tasks) {
      try { total += BigInt(readFileSync(`/proc/${pid}/task/${t}/schedstat`, "utf8").split(" ")[0]); } catch { /* thread exited */ }
    }
  }
  return total;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function hit(url) {
  const before = cpuNs();
  const t0 = performance.now();
  const res = await fetch(base + url, { redirect: "manual", headers: { "accept-encoding": "identity" } });
  const body = await res.arrayBuffer();
  const wall = performance.now() - t0;
  // Let work the page scheduled after its response (cache writes, waitUntil) finish inside this
  // request's window; the idle rate over the whole window is subtracted below.
  await sleep(SETTLE_MS);
  const after = cpuNs();
  const windowMs = performance.now() - t0;
  return { status: res.status, bytes: body.byteLength, wallMs: wall, windowMs, cpuNs: Number(after - before),
    edge: res.headers.get("x-everloot-edge-cache"), next: res.headers.get("x-nextjs-cache") };
}
// A response served from a cache is not a render; the pass is then invalid.
const isCacheHit = (r) => /^(HIT|STALE)$/i.test(r.edge ?? "") || /^(HIT|STALE)$/i.test(r.next ?? "");

const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

// The golden statuses say what each URL must return; a pass whose responses differ is not scored.
if (!args.golden) { console.error("[score] --golden <golden dir> is required (statuses.json)"); process.exit(2); }
const goldenPages = JSON.parse(readFileSync(`${args.golden}/statuses.json`, "utf8")).pages ?? [];
const expected = new Map(goldenPages.map((p) => [p.url, p.status]));

PIDS = workerdPids();
console.log(`[score] base ${base}`);
console.log(`[score] persist folder ${args.persist ?? "(not given)"}`);
console.log(`[score] workerd pids ${PIDS.join(",")}`);

for (const url of WARMUP) await hit(url);

// Idle: background CPU per wall-millisecond with no request in flight.
const i0 = cpuNs(); const w0 = performance.now();
await sleep(IDLE_MS);
const idleNsPerMs = Number(cpuNs() - i0) / (performance.now() - w0);
console.log(`[score] idle ${(idleNsPerMs / 1e6 * 1000).toFixed(2)} CPU-ms per second`);

const rows = [];
for (const { group, url } of allUrls()) {
  const r = await hit(url);
  const cpuMs = Math.max(0, r.cpuNs - idleNsPerMs * r.windowMs) / 1e6;
  const problems = [];
  // Every URL in the current workload is a real page: a 404 (e.g. a broken seed) or redirect is not a render.
  if (r.status !== 200) problems.push(`status ${r.status}, must be 200`);
  if (!expected.has(url)) problems.push("not in the golden set");
  else if (r.status === 200 && expected.get(url) !== r.status) problems.push(`status ${r.status}, golden ${expected.get(url)}`);
  if (isCacheHit(r)) problems.push(`cache hit (edge ${r.edge}, next ${r.next})`);
  rows.push({ group, url, status: r.status, bytes: r.bytes, wallMs: +r.wallMs.toFixed(2), cpuMs: +cpuMs.toFixed(3),
    edge: r.edge, next: r.next, problems });
  if (problems.length) console.log(`[score] INVALID ${url}: ${problems.join("; ")}`);
}
const invalid = rows.filter((r) => r.problems.length);

const groups = GROUPS.map((g) => {
  const gr = rows.filter((r) => r.group === g.name);
  const statuses = {};
  for (const r of gr) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
  return { name: g.name, weight: g.weight, n: gr.length, cpuMsMean: +mean(gr.map((r) => r.cpuMs)).toFixed(3),
    cpuMsP50: +pct(gr.map((r) => r.cpuMs), 0.5).toFixed(3), wallMsP50: +pct(gr.map((r) => r.wallMs), 0.5).toFixed(2), statuses };
});
const valid = invalid.length === 0;
const score = groups.reduce((s, g) => s + (g.weight / 100) * g.cpuMsMean, 0);
const result = {
  at: new Date().toISOString(), base, persist: args.persist ?? null, sha: args.sha ?? null,
  valid, invalidRequests: invalid.length,
  score: valid ? +score.toFixed(3) : null, idleCpuMsPerSec: +(idleNsPerMs / 1e3).toFixed(3),
  wallMsP50: +pct(rows.map((r) => r.wallMs), 0.5).toFixed(2), requests: rows.length,
  cacheHits: rows.filter(isCacheHit).length, groups, rows,
};
if (args.out) writeFileSync(args.out, JSON.stringify(result, null, 2));

if (!valid) {
  console.log(`[score] pass INVALID: ${invalid.length} of ${rows.length} requests were errors, differed from golden or came from a cache; no score`);
  process.exit(1);
}
console.log(`[score] weighted CPU-ms per render ${result.score}`);
console.log(`[score] idle CPU-ms per second ${result.idleCpuMsPerSec}`);
console.log(`[score] wall p50 ms ${result.wallMsP50} over ${result.requests} requests, cache hits ${result.cacheHits}`);
console.log("[score] group     weight  n   cpu-ms mean  cpu-ms p50  wall p50  statuses");
for (const g of groups) {
  console.log(`[score] ${g.name.padEnd(9)} ${String(g.weight).padStart(5)}% ${String(g.n).padStart(3)} ${g.cpuMsMean.toFixed(2).padStart(12)} ${g.cpuMsP50.toFixed(2).padStart(11)} ${g.wallMsP50.toFixed(1).padStart(9)}  ${JSON.stringify(g.statuses)}`);
}
