// Stands in for Supabase's API gateway: the site calls `${SUPABASE_URL}/rest/v1/...`, PostgREST serves the
// same API at `/...`. Strips the prefix and forwards to the local PostgREST. Local network only.
//   UPSTREAM=http://bench-rest:3000 PORT=54321 node proxy.mjs
import { createServer, request } from "node:http";

const upstream = new URL(process.env.UPSTREAM ?? "http://bench-rest:3000");
const port = Number(process.env.PORT ?? 54321);

createServer((req, res) => {
  const path = req.url.startsWith("/rest/v1") ? req.url.slice("/rest/v1".length) || "/" : null;
  if (path === null) { res.writeHead(404).end(); return; }
  const headers = { ...req.headers, host: upstream.host };
  const up = request({ hostname: upstream.hostname, port: upstream.port, method: req.method, path, headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(up);
}).listen(port, "127.0.0.1", () => console.log(`[proxy] 127.0.0.1:${port}/rest/v1 -> ${upstream.origin}`));
