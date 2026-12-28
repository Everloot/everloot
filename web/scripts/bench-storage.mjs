// The storage a benchmarked snapshot pass sees (#2085), and whether the pass wrote everything it should have.
// Used by bench-cron-memory.mjs and its test. It lives in this process: no network, no production data.
import { auctionUpload } from "./bench-market-fixture.mjs";

/** The object each step of a pass writes last. */
export const STEPS = {
  corpus: "snapshots/corpus.json", market: "snapshots/market.json", completion: "snapshots/completion.json",
  census: "snapshots/census/index.json", heartbeat: "cron/last-run.json",
};

/**
 * Synthetic R2 and upload index for one pass. Keeps what the Worker writes. `uploads` new uploads wait beside a retained
 * market.json (`market`); writes for the step named by `fail` answer 500.
 */
export function syntheticStorage({ now, market, uploads, houses, fail = null }) {
  const objects = new Map([[STEPS.market, { body: Buffer.from(market), etag: '"retained"' }]]);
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
      if (fail && key === STEPS[fail]) return new Response("the benchmark refused this write", { status: 500 });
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

/** The steps of a pass that wrote nothing. The route answers `ok` when the census fails, so its answer is not enough. */
export const unwritten = (objects) => Object.keys(STEPS).filter((step) => !objects.get(STEPS[step])?.etag.startsWith('"w'));
