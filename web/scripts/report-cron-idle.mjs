#!/usr/bin/env node
// What the cron Worker holds in memory before a job starts, with the site's whole bundle and with its own (#2086):
//
//   npm run report:cron-idle                 idle heap, top bundle contributors, and every job's output on both
//   npm run report:cron-idle -- --starts 5   more cold starts per bundle (3)
//   npm run report:cron-idle -- --build      build first: needed after a code change, and done when .open-next is missing
//
// It writes the cron bundle (scripts/cf-cron-bundle.mjs) and bundles both as a deploy would (`wrangler deploy --dry-run`).
// Each runs in workerd through Miniflare. Storage, the database and every other host are synthetic and answered by this
// process. The build and this script refuse any connection to another machine, and the build gets no storage credential
// (scripts/offline.mjs).
//
// `idle` is V8's used heap of a started isolate before any request, the median of the starts. `loaded` is the same
// after one small job (/api/cron/profiles), when the server has been evaluated. Garbage V8 has not collected yet counts.
// The comparison sends every cron route to both bundles and holds the answers and all outgoing requests (method, URL,
// body) and cache tags equal, with times and run ids masked. It exits 1 on a difference, or when a job does not answer 200.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { cronPages, writeCronBundle } from "./cf-cron-bundle.mjs";
import { buildOffline, offlineEnv } from "./offline.mjs";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const SECRET = "synthetic-cron-secret";
const { values: args } = parseArgs({ options: { starts: { type: "string", default: "3" }, build: { type: "boolean", default: false } } });
const starts = Number(args.starts);
if (!Number.isInteger(starts) || starts < 1 || starts > 20) throw new Error("--starts must be a whole number from 1 to 20");
process.chdir(WEB);

const mib = (bytes) => +(bytes / 1024 / 1024).toFixed(1);
const median = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];
const freePort = () => new Promise((ok, fail) => {
  const server = createServer().once("error", fail).listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => ok(port)); });
});

/** The Worker's modules with this entry, as a deploy uploads them. */
async function bundle(entry, dir) {
  const [status] = await once(spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "deploy", `.open-next/${entry}.mjs`, "--dry-run", "--outdir", dir, "-c", "wrangler.cron.jsonc"], { env: offlineEnv(), stdio: ["ignore", "ignore", "inherit"] }), "exit");
  if (status !== 0) throw new Error(`wrangler could not bundle ${entry}`);
  const typeOf = (name) => name === `${entry}.js` ? "ESModule" : name.endsWith(".wasm") ? "CompiledWasm" : name.endsWith(".bin") ? "Data" : name.startsWith("repo/") ? "Text" : null;
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).flatMap((f) => {
    const path = join(f.parentPath, f.name);
    const type = typeOf(relative(dir, path).replaceAll("\\", "/"));
    return type ? [{ type, path, contents: readFileSync(path) }] : [];
  }).sort((a, b) => Number(b.type === "ESModule") - Number(a.type === "ESModule"));
}

/** Bundle bytes per part of the server, largest first. */
function contributors(code) {
  const wrappers = [...code.matchAll(/__commonJS\d*\(\{\s*"([^"]+)"\s*\(/g)];
  const sizes = new Map([["everything else (OpenNext, middleware, entry)", wrappers[0]?.index ?? code.length]]);
  wrappers.forEach((m, i) => {
    const path = m[1].replaceAll("\\", "/");
    const group = /\.next\/server\/chunks\/\d/.test(path) ? "shared server chunks (.next/server/chunks)"
      : /\.next\/server\/app\/api\/cron\//.test(path) ? "cron routes"
      : /\.next\/server\/(?:app|pages)\//.test(path) ? "other pages and routes"
      : /load-manifest/.test(path) ? "Next's build manifests"
      : /node_modules\/(?:next|react|react-dom)\//.test(path) ? "Next and React" : "other modules";
    sizes.set(group, (sizes.get(group) ?? 0) + (wrappers[i + 1]?.index ?? code.length) - m.index);
  });
  return sizes;
}

/** A session on the Worker's V8 inspector: used heap, in bytes. */
async function heapReader(port) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const target = targets.find((t) => t.webSocketDebuggerUrl && t.title?.includes("everloot-cron"));
  if (!target) throw new Error("the inspector does not list the Worker");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = () => fail(new Error("no inspector")); });
  const waiting = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => { const m = JSON.parse(data), done = waiting.get(m.id); waiting.delete(m.id); if (typeof done === "function") done(m.result); };
  const send = (method) => new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error(`${method} timed out`)), 20_000);
    waiting.set(++id, (result) => { clearTimeout(timer); ok(result); });
    socket.send(JSON.stringify({ id, method }));
  });
  await send("Runtime.enable");
  return { used: async () => (await send("Runtime.getHeapUsage")).usedSize, close: () => socket.close() };
}

const vars = JSON.parse(readFileSync("wrangler.cron.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, "")).vars;
async function start({ dir, modules }, outboundService) {
  const inspectorPort = await freePort();
  const mf = new Miniflare(convertV4MiniflareOptions({
    inspectorPort,
    workers: [{
      name: "everloot-cron", modulesRoot: dir, modules, compatibilityDate: "2026-10-01", compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
      bindings: {
        ...vars, CRON_SECRET: SECRET, R2_ACCOUNT_ID: "bench", R2_BUCKET: "bench", R2_ACCESS_KEY_ID: "synthetic", R2_SECRET_ACCESS_KEY: "synthetic",
        SUPABASE_URL: "https://index.invalid", SUPABASE_SERVICE_ROLE_KEY: "synthetic", EVERLOOT_OPS_HMAC_SECRET: "synthetic ".repeat(4),
      },
      serviceBindings: { WORKER_SELF_REFERENCE: "everloot-cron" }, r2Buckets: ["NEXT_INC_CACHE_R2_BUCKET"],
      d1Databases: ["NEXT_TAG_CACHE_D1", "KNOWLEDGE_D1"], durableObjects: { NEXT_CACHE_DO_QUEUE: "DOQueueHandler" }, outboundService,
    }],
  }));
  await mf.ready;
  const call = async (path) => {
    const res = await mf.dispatchFetch(`https://everloot.app${path}`, { headers: { authorization: `Bearer ${SECRET}` }, signal: AbortSignal.timeout(60_000) });
    return { status: res.status, body: await res.text() };
  };
  return { mf, inspectorPort, call };
}

/** One upload: a two-part auction scan, a looted corpse and a vendor, so the corpus and the market both have work. */
function upload(n, now) {
  const installId = `00000000-0000-4000-8000-${String(n + 1).padStart(12, "0")}`;
  const at = { installId, capturedAt: new Date(now - 60_000).toISOString() };
  const scans = [0, 1].map((p) => ({
    kind: "auction_snapshot", eventId: `report-${n}-${p}`, ...at, realm: "Whitemane", house: n % 2 ? "Horde" : "Alliance",
    scanId: `${installId}:report-${n}`, part: p + 1, parts: 2, items: Array.from({ length: 40 }, (_, k) => [2589 + p * 40 + k, 3, 60, 1000 + n * 7 + k, 1200 + n * 7 + k]),
  }));
  return { reporter: (0xa000 + n).toString(16).padStart(16, "0"), records: [...scans,
    { kind: "loot", eventId: `report-loot-${n}`, ...at, sourceNpcId: 448, sourceEvidence: "loot-api", lootType: "kill", items: [{ itemId: 2589, count: 1 }] },
    { kind: "npc_sighting", eventId: `report-npc-${n}`, ...at, npcId: 295, name: "Innkeeper Farley", mapId: 1429, x: 0.4, y: 0.6, positionKind: "interaction", role: "vendor" },
  ] };
}

/** Synthetic hosts. Records every request the Worker sends, with its body. */
function world(now) {
  const uploads = 12, sent = [];
  const objects = new Map(Array.from({ length: uploads }, (_, n) => [`uploads/${n}.json`, { body: Buffer.from(JSON.stringify(upload(n, now))), etag: `"u${n}"` }]));
  const rows = Array.from({ length: uploads }, (_, n) => ({ id: `u${n}`, object_key: `uploads/${n}.json`, received_at: new Date(now - (uploads - n) * 1000).toISOString() }));
  const blue = (name, type) => new Response(readFileSync(`../kb/test/fixtures/blue/${name}`), { headers: { "content-type": type } });
  let writes = 0;
  const storage = (request, url, body) => {
    const key = decodeURIComponent(url.pathname.replace(/^\/bench\/?/, ""));
    if (!key) {
      const found = [...objects].filter(([k]) => k.startsWith(url.searchParams.get("prefix") ?? ""));
      return new Response(`<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>${found.map(([k, o]) => `<Contents><Key>${k}</Key><Size>${o.body.length}</Size></Contents>`).join("")}</ListBucketResult>`, { headers: { "content-type": "application/xml" } });
    }
    const have = objects.get(key);
    if (request.method === "PUT") {
      const match = request.headers.get("if-match");
      if ((match && have?.etag !== match) || (request.headers.get("if-none-match") === "*" && have)) return new Response(null, { status: 412 });
      const etag = `"w${++writes}"`;
      objects.set(key, { body, etag });
      return new Response(null, { headers: { etag } });
    }
    if (request.method === "DELETE") { objects.delete(key); return new Response(null, { status: 204 }); }
    return have ? new Response(request.method === "HEAD" ? null : have.body, { headers: { etag: have.etag } }) : new Response("missing", { status: 404 });
  };
  return { sent, async handler(request) {
    const url = new URL(request.url);
    const body = Buffer.from(await request.arrayBuffer());
    const text = body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body).toString("utf8") : body.toString("utf8");
    sent.push(`${request.method} ${url.href.replace(/([?&]X-Amz-[\w-]+=)[^&]*/gi, "$1*")} ${text}`);
    if (url.hostname === "bench.r2.cloudflarestorage.com") return storage(request, url, body);
    if (url.hostname === "index.invalid") {
      if (url.pathname.startsWith("/rest/v1/rpc/")) return Response.json(0);
      if (request.method !== "GET") return new Response(null, { status: 201 });
      if (url.pathname !== "/rest/v1/uploads") return Response.json([]);
      const picked = rows.filter((row) => url.searchParams.getAll("received_at").every((filter) => {
        const [op, ...rest] = filter.split(".");
        const a = Date.parse(row.received_at), b = Date.parse(rest.join("."));
        return op === "gte" ? a >= b : op === "gt" ? a > b : op === "lte" ? a <= b : op === "lt" ? a < b : true;
      }));
      const offset = Number(url.searchParams.get("offset") ?? 0);
      return Response.json(picked.slice(offset, offset + Number(url.searchParams.get("limit") ?? 1000)));
    }
    if (url.pathname === "/robots.txt") return blue("robots.txt", "text/plain");
    if (url.hostname.endsWith("bsky.app")) return blue("bluesky-feed.json", "application/json");
    if (url.pathname.endsWith("/about.json")) return Response.json({ users: [] });
    if (url.pathname.includes("/t/2415068")) return blue("november-refund.json", "application/json");
    if (url.pathname.endsWith("/latest.json")) return Response.json({ topic_list: { topics: !url.pathname.includes("/346/") ? [] : [
      { id: 2415068, category_id: 352, bumped_at: "2026-11-14T01:36:48.839Z", first_tracked_post: { group: "community-manager", post_number: 1 } },
    ] } });
    if (url.pathname.includes("/article/")) return blue("news-article.html", "text/html");
    if (url.hostname === "news.blizzard.com") return blue("news-index.html", "text/html");
    return new Response("not found", { status: 404 });
  } };
}

// Times, and the corpus parts' folder, which each run names after the time and a random id.
const mask = (text) => text.replace(/\b\d{8}T\d{9}Z-[0-9a-f]{8}\b/g, "<run>").replace(/\d{4}-\d\d-\d\d(?:T|%20| )\d\d(?::|%3A)\d\d(?::|%3A)\d\d(?:\.\d+)?(?:Z|%2B00%3A00|\+00:00)?/g, "<time>").replace(/\b1[789]\d{11}\b/g, "<ms>");

/** Every cron route, in the schedule's order, on one isolate. */
async function runJobs(built, now) {
  const hosts = world(now);
  const worker = await start(built, hosts.handler);
  const jobs = new Map();
  try {
    // OpenNext's tag table, which a deploy creates: revalidateTag writes here.
    const tags = await worker.mf.getD1Database("NEXT_TAG_CACHE_D1", "everloot-cron");
    await tags.exec("CREATE TABLE revalidations (tag TEXT NOT NULL, revalidatedAt INTEGER NOT NULL, stale INTEGER, expire INTEGER default NULL, UNIQUE(tag) ON CONFLICT REPLACE)");
    for (const page of cronPages()) {
      const path = page.slice("app".length, -"/route.js".length);
      hosts.sent.length = 0;
      const answer = await worker.call(path);
      // Jobs send some requests at the same time, so their order is not part of the output.
      jobs.set(path, { status: answer.status, body: mask(answer.body), sent: hosts.sent.map(mask).sort() });
      const { results } = await tags.prepare("SELECT tag FROM revalidations ORDER BY tag").all();
      jobs.get(path).tags = results.map((row) => row.tag);
    }
  } finally {
    await worker.mf.dispose();
  }
  return jobs;
}

/** Cold starts of one bundle: the heap before a request, and after the server has loaded. */
async function measure(built) {
  const idle = [], loaded = [];
  for (let i = 0; i < starts; i++) {
    const worker = await start(built, world(Date.now()).handler);
    const heap = await heapReader(worker.inspectorPort);
    try {
      idle.push(await heap.used());
      await worker.call("/api/cron/profiles");
      loaded.push(await heap.used());
    } finally {
      heap.close();
      await worker.mf.dispose();
    }
  }
  return { idle: median(idle), loaded: median(loaded) };
}

if (args.build || !existsSync(".open-next/cf-entry.mjs")) {
  buildOffline(WEB);
}
const kept = await writeCronBundle();
const temporary = mkdtempSync(join(tmpdir(), "cron-idle-"));
try {
  const built = await Promise.all(["cf-entry", "cron-entry"].map(async (entry) => {
    const dir = join(temporary, entry);
    return { dir, modules: await bundle(entry, dir) };
  }));
  // One at a time, so the starts do not disturb each other's heap.
  const heap = [];
  for (const b of built) heap.push(await measure(b));
  const now = Date.now();
  const jobs = await Promise.all(built.map((b) => runJobs(b, now)));

  const [before, after] = built.map((b) => b.modules[0].contents.toString("utf8"));
  const row = (label, a, b) => ({ part: label, before: mib(a), after: mib(b), change: `${Math.round((b / a - 1) * 100)}%` });
  console.log(`\nCron server: ${kept.pages} of ${kept.ofPages} pages and ${kept.chunks} of ${kept.ofChunks} chunks kept. MiB, median of ${starts} cold starts:`);
  console.table([row("idle heap", heap[0].idle, heap[1].idle), row("heap, server loaded", heap[0].loaded, heap[1].loaded), row("bundle", before.length, after.length)]);
  const [was, is] = [contributors(before), contributors(after)];
  console.log("Top bundle contributors, MiB:");
  console.table([...was].sort((a, b) => b[1] - a[1]).map(([name, size]) => row(name, size, is.get(name) ?? 0)));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b) ? "same" : "DIFFERENT";
  const rows = [...jobs[0]].map(([path, a]) => {
    const b = jobs[1].get(path);
    return { job: path, status: a.status, answer: same([a.status, a.body], [b.status, b.body]), requests: a.sent.length, outgoing: same(a.sent, b.sent), tags: same(a.tags, b.tags) };
  });
  console.log("Each job on both bundles, with synthetic storage:");
  console.table(rows);
  for (const [path, a] of jobs[0]) if (a.status !== 200) console.log(`${path} ${a.status}: ${a.body.slice(0, 300)}`);
  for (const [path, a] of jobs[0]) {
    const other = jobs[1].get(path).sent;
    const at = a.sent.findIndex((line, i) => line !== other[i]);
    if (at >= 0 || other.length !== a.sent.length) console.log(`${path} first difference:\n  ${a.sent[at]?.slice(0, 300)}\n  ${other[at < 0 ? a.sent.length : at]?.slice(0, 300)}`);
  }
  if (rows.some((r) => r.status !== 200 || [r.answer, r.outgoing, r.tags].includes("DIFFERENT"))) process.exitCode = 1;
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
