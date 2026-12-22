#!/usr/bin/env node
// Memory of one whole snapshot pass in the built cron Worker, at several retained-market sizes (#2085):
//
//   npm run bench:cron-memory                         sizes 1, 4, 7 and 10 MiB (MARKET_MAX_BYTES) under a 128 MiB heap
//   npm run bench:cron-memory -- --sizes 3.2 --cap 0  one size, no cap
//
// It bundles the Worker as a deploy would (`wrangler deploy --dry-run`; `cf:build` runs first when .open-next is
// missing, so rebuild after a code change), runs it in workerd through Miniflare, and sends the request the cron
// sends. R2 and the upload index are synthetic and live in this process: nothing leaves the machine, and no
// credential is read. V8's inspector is asked for the heap about every 10 ms.
//
//   --sizes   retained market sizes in MiB, comma separated    --cap     V8 heap cap in MiB, 0 for none (128)
//   --houses  auction houses, 3 to 15 (15)                     --uploads new uploads the pass folds (100)
//   --bundle  a bundle directory to use instead of building    --json    write the rows to this file
//   --measured  one more size in MiB: calibration at the size production's market.json has. The maintainer supplies it.
//
// The local cap is not Cloudflare's limit: V8's heap is one part of what the platform counts, and the platform lets an
// isolate pass 128 MB for a moment. So when a size runs in production and fails here, the failure is recorded as the
// offset between the two (the lowest cap that passes, found by --measured), not as a broken Worker.
//
// Reading the table: `idle` is the started isolate before any request. `loaded` is the first storage call, when the
// server has loaded and no data is read yet: what a pass adds is the peak above it. Heap figures include garbage V8
// has not collected yet. The corpus, completion and census snapshots start empty, so only the market's size is
// modelled. `crashed` means the process ended during the pass; under a cap that is V8 out of memory, and its own
// message is on stderr.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { auctionUpload, retainedMarket } from "./bench-market-fixture.mjs";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const MIB = 1024 * 1024;
const SECRET = "synthetic-cron-secret";
const { values: args } = parseArgs({ options: {
  sizes: { type: "string", default: "1,4,7,10" }, cap: { type: "string", default: "128" }, houses: { type: "string", default: "15" },
  uploads: { type: "string", default: "100" }, bundle: { type: "string" }, json: { type: "string" }, measured: { type: "string" },
} });
const number = (name, min, max) => {
  const n = Number(args[name]);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`--${name} must be a whole number from ${min} to ${max}`);
  return n;
};
const cap = number("cap", 0, 4096), houses = number("houses", 3, 15), uploads = number("uploads", 1, 1500);
const measured = args.measured === undefined ? null : Number(args.measured);
const sizes = [...args.sizes.split(",").map(Number), ...(measured === null ? [] : [measured])];
if (sizes.some((s) => !(s > 0 && s <= 10))) throw new Error("sizes are MiB, above 0 and at most 10 (MARKET_MAX_BYTES)");

function run(command, argv) {
  const done = spawnSync(process.execPath, [command, ...argv], { cwd: WEB, stdio: ["ignore", "ignore", "inherit"] });
  if (done.status !== 0) throw new Error(`${relative(WEB, command)} ${argv.join(" ")} failed`);
}

/** The cron Worker's modules, as a deploy uploads them. */
function bundle() {
  let dir = args.bundle, temporary = null;
  if (!dir) {
    if (!existsSync(join(WEB, ".open-next/cf-entry.mjs"))) {
      console.error("building the Worker (several minutes) ...");
      const built = spawnSync("npm run cf:build", { cwd: WEB, stdio: ["ignore", "ignore", "inherit"], shell: true });
      if (built.status !== 0) throw new Error("npm run cf:build failed");
    }
    dir = temporary = mkdtempSync(join(tmpdir(), "bench-cron-"));
    run(join(WEB, "node_modules/wrangler/bin/wrangler.js"), ["deploy", "--dry-run", "--outdir", dir, "-c", "wrangler.cron.jsonc"]);
  }
  const typeOf = (name) => name === "cf-entry.js" ? "ESModule" : name.endsWith(".wasm") ? "CompiledWasm" : name.endsWith(".bin") ? "Data" : name.startsWith("repo/") ? "Text" : null;
  const modules = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).flatMap((f) => {
    const path = join(f.parentPath, f.name);
    const type = typeOf(relative(dir, path).replaceAll("\\", "/"));
    return type ? [{ type, path, contents: readFileSync(path) }] : [];
  }).sort((a, b) => Number(b.type === "ESModule") - Number(a.type === "ESModule"));
  if (temporary) rmSync(temporary, { recursive: true, force: true });
  if (modules[0]?.type !== "ESModule") throw new Error(`no cf-entry.js in ${dir}`);
  return { dir, modules };
}

/** Synthetic R2 and upload index. Keeps what the Worker writes. */
function storage(now, market) {
  const objects = new Map([["snapshots/market.json", { body: Buffer.from(market), etag: '"retained"' }]]);
  const rows = Array.from({ length: uploads }, (_, n) => ({ id: `u${n}`, object_key: `uploads/${n}.json`, received_at: new Date(now - (uploads - n) * 1000).toISOString() }));
  let writes = 0, asked = false;
  const index = (params) => {
    const picked = rows.filter((row) => params.getAll("received_at").every((filter) => {
      const [op, ...rest] = filter.split(".");
      const a = Date.parse(row.received_at), b = Date.parse(rest.join("."));
      return op === "gte" ? a >= b : op === "gt" ? a > b : op === "lte" ? a <= b : op === "lt" ? a < b : true;
    }));
    const offset = Number(params.get("offset") ?? 0);
    return Response.json(picked.slice(offset, offset + Number(params.get("limit") ?? 1000)));
  };
  const list = (prefix) => `<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>${[...objects].filter(([key]) => key.startsWith(prefix))
    .map(([key, o]) => `<Contents><Key>${key}</Key><Size>${o.body.length}</Size></Contents>`).join("")}</ListBucketResult>`;
  return { objects, asked: () => asked, async handler(request) {
    asked = true;
    const url = new URL(request.url);
    if (url.hostname === "index.invalid") {
      if (request.method !== "GET") return new Response(null, { status: 201 });
      return url.pathname === "/rest/v1/uploads" ? index(url.searchParams) : Response.json([]);
    }
    if (url.hostname !== "bench.r2.cloudflarestorage.com") return new Response("the benchmark has no network", { status: 502 });
    const key = decodeURIComponent(url.pathname.replace(/^\/bench\/?/, ""));
    if (!key) return new Response(list(url.searchParams.get("prefix") ?? ""), { headers: { "content-type": "application/xml" } });
    const upload = /^uploads\/(\d+)\.json$/.exec(key);
    if (upload) return Response.json(auctionUpload(Number(upload[1]), { now, houses }));
    const have = objects.get(key);
    if (request.method === "PUT") {
      const match = request.headers.get("if-match");
      if ((match && have?.etag !== match) || (request.headers.get("if-none-match") === "*" && have)) return new Response(null, { status: 412 });
      const etag = `"w${++writes}"`;
      objects.set(key, { body: Buffer.from(await request.arrayBuffer()), etag });
      return new Response(null, { headers: { etag } });
    }
    if (request.method === "DELETE") { objects.delete(key); return new Response(null, { status: 204 }); }
    return have ? new Response(request.method === "HEAD" ? null : have.body, { headers: { etag: have.etag } }) : new Response("missing", { status: 404 });
  } };
}

const freePort = () => new Promise((ok, fail) => {
  const server = createServer().once("error", fail).listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => ok(port)); });
});

/** A session on the Worker's V8 inspector. */
async function inspect(port) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const target = targets.find((t) => t.webSocketDebuggerUrl && t.title?.includes("everloot-cron"));
  if (!target) throw new Error(`the inspector lists no everloot-cron: ${targets.map((t) => t.title).join(", ")}`);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = () => fail(new Error("no inspector")); });
  const waiting = new Map();
  let id = 0, open = true;
  const end = () => { open = false; for (const { fail } of waiting.values()) fail(new Error("the Worker is gone")); waiting.clear(); };
  socket.onclose = end;
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.ok(m.result ?? {}); waiting.delete(m.id); };
  return {
    send: (method) => new Promise((ok, fail) => {
      if (!open) return fail(new Error("the Worker is gone"));
      const timer = setTimeout(() => fail(new Error(`${method} timed out`)), 20_000);
      const settle = (done) => (value) => { clearTimeout(timer); done(value); };
      waiting.set(++id, { ok: settle(ok), fail: settle(fail) });
      socket.send(JSON.stringify({ id, method }));
    }),
    gone: () => !open,
    close: () => { end(); socket.close(); },
  };
}

const { dir, modules } = bundle();
const { Miniflare, convertV4MiniflareOptions } = await import("miniflare");
const vars = JSON.parse(readFileSync(join(WEB, "wrangler.cron.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "")).vars;

/** One cold isolate, one pass. */
async function pass(size, heapCap) {
  const now = Date.now();
  // 60,000 open scans are over 5 MiB on their own: a market below 7 MiB holds fewer, in proportion.
  const openEntries = Math.min(60_000, Math.floor((size / 7) * 60_000));
  const fixture = retainedMarket({ now, bytes: Math.floor(size * MIB), houses, openEntries, lastReceivedAt: new Date(now - 3_600_000).toISOString(), lastIds: ["before"] });
  const store = storage(now, fixture.body);
  const inspectorPort = await freePort();
  if (heapCap) process.env.MINIFLARE_WORKERD_V8_FLAGS = `--max-heap-size=${heapCap}`;
  else delete process.env.MINIFLARE_WORKERD_V8_FLAGS;
  const mf = new Miniflare(convertV4MiniflareOptions({
    inspectorPort,
    workers: [{
      name: "everloot-cron", modulesRoot: dir, modules, compatibilityDate: "2026-10-01", compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
      bindings: {
        ...vars, CRON_SECRET: SECRET, R2_ACCOUNT_ID: "bench", R2_BUCKET: "bench", R2_ACCESS_KEY_ID: "synthetic", R2_SECRET_ACCESS_KEY: "synthetic",
        SUPABASE_URL: "https://index.invalid", SUPABASE_SERVICE_ROLE_KEY: "synthetic",
      },
      serviceBindings: { WORKER_SELF_REFERENCE: "everloot-cron" }, r2Buckets: ["NEXT_INC_CACHE_R2_BUCKET"],
      d1Databases: ["NEXT_TAG_CACHE_D1", "KNOWLEDGE_D1"], durableObjects: { NEXT_CACHE_DO_QUEUE: "DOQueueHandler" }, outboundService: store.handler,
    }],
  }));
  const peak = { used: 0, committed: 0, external: 0 };
  let idle = 0, loaded = null, crashed = false, answer = null, sampling = true, inspector = null;
  try {
    await mf.ready;
    inspector = await inspect(inspectorPort);
    await inspector.send("Runtime.enable");
    idle = (await inspector.send("Runtime.getHeapUsage")).usedSize;
    const sampler = (async () => {
      while (sampling) {
        const asked = store.asked();
        const heap = await inspector.send("Runtime.getHeapUsage").catch(() => null);
        if (!heap) return;
        if (asked) loaded ??= heap.usedSize;
        peak.used = Math.max(peak.used, heap.usedSize);
        peak.committed = Math.max(peak.committed, heap.totalSize);
        peak.external = Math.max(peak.external, heap.backingStorageSize ?? 0);
        await new Promise((ok) => setTimeout(ok, 10));
      }
    })();
    try {
      const res = await mf.dispatchFetch("https://everloot.app/api/cron/snapshot", { headers: { authorization: `Bearer ${SECRET}` }, signal: AbortSignal.timeout(120_000) });
      answer = await res.json();
    } catch { /* out of memory ends the process, and the request with it */ }
    sampling = false;
    await sampler;
    crashed = inspector.gone();
  } finally {
    inspector?.close();
    await mf.dispose().catch(() => {});
  }
  const written = store.objects.get("snapshots/market.json");
  // Every step has to succeed: `ok` is only true when the corpus, market, completion and census all wrote and the heartbeat followed.
  const ok = answer?.ok === true && answer.market?.added === uploads && written.etag !== '"retained"';
  const mib = (bytes) => +(bytes / MIB).toFixed(1);
  return {
    retainedMiB: +(fixture.bytes / MIB).toFixed(2), houses, openScans: fixture.openEntries, closedDays: fixture.closedDays, heapCapMiB: heapCap || null,
    result: ok ? "ok" : crashed ? "crashed" : "failed",
    idleMiB: mib(idle), loadedMiB: loaded === null ? null : mib(loaded), peakUsedMiB: mib(peak.used), peakCommittedMiB: mib(peak.committed), peakBuffersMiB: mib(peak.external),
    writtenMiB: ok ? +(written.body.length / MIB).toFixed(2) : null, released: answer?.market?.released ?? null, trimmedDays: answer?.market?.trimmedDays ?? null,
    ...(ok ? {} : { detail: answer ? JSON.stringify(answer) : "no answer" }),
  };
}

const rows = [];
for (const size of sizes) rows.push(await pass(size, cap));
console.table(rows.map(({ detail: _detail, closedDays: _closed, ...row }) => row));
for (const row of rows) if (row.detail) console.log(`${row.retainedMiB} MiB ${row.result}: ${row.detail}`);
if (measured !== null) {
  const local = rows.at(-1);
  let passing = local.result === "ok" ? cap : null;
  for (let tryCap = Math.max(cap, 96) + 16; passing === null && tryCap <= 320; tryCap += 16) if ((await pass(measured, tryCap)).result === "ok") passing = tryCap;
  console.log(local.result === "ok"
    ? `calibration: ${measured} MiB passes at the ${cap || "un"}${cap ? " MiB cap" : "capped heap"}, as in production: no offset to record`
    : `calibration: ${measured} MiB fails at ${cap} MiB and passes at ${passing ?? "none up to 320"} MiB. If production runs this size, record an offset of ${passing === null ? "more than 192" : passing - cap} MiB`);
}
if (args.json) writeFileSync(args.json, JSON.stringify(rows, null, 2));
if (rows.some((r) => r.result !== "ok")) process.exitCode = 1;
