import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The armory pages once sent a Server-Timing header naming their internal reads (db-<function>, r2-<file>). It was a
// measuring aid; no response carries it now.
describe("worker entry", () => {
  it("does not wrap responses with a Server-Timing header", () => {
    const entry = readFileSync(new URL("./cf-entry.mjs", import.meta.url), "utf8");
    expect(entry).not.toMatch(/server-timing|ServerTiming/i);
    expect(existsSync(new URL("../src/lib/server-timing.ts", import.meta.url))).toBe(false);
  });

  // #1923: a cache HIT on a new isolate must not evaluate OpenNext's worker (middleware, Next's request context).
  it("imports OpenNext's worker only when a request needs it, and the Durable Objects from the modules the worker re-exports", () => {
    const entry = readFileSync(new URL("./cf-entry.mjs", import.meta.url), "utf8");
    expect(entry).not.toMatch(/^\s*(?:import|export)[^;]*from\s+["']\.\/worker\.js["']/m);
    expect(entry).toMatch(/import\(\s*["']\.\/worker\.js["']\s*\)/);
    // The same Durable Object exports, from the same files, as OpenNext's own worker: an upgrade that moves them fails here.
    const template = readFileSync(new URL("../node_modules/@opennextjs/cloudflare/dist/cli/templates/worker.js", import.meta.url), "utf8");
    const exportsOf = (text: string) => [...text.matchAll(/^export\s*\{\s*(\w+)\s*\}\s*from\s*["']([^"']+)["']/gm)].map((m) => `${m[1]} ${m[2]}`).sort();
    expect(exportsOf(template).length).toBeGreaterThan(0);
    expect(exportsOf(entry)).toEqual(exportsOf(template));
  });
});

// The real entry file, run beside stand-ins for the files a build writes next to it.
describe("PerplexityBot's limit (#2175)", () => {
  const BOT = "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)";
  const openNext = vi.fn(async () => new Response("page", { headers: { "cache-control": "public, s-maxage=60" } }));
  const loaded = vi.fn();
  const cache = { match: vi.fn(async () => undefined), put: vi.fn(async () => undefined) };
  const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() };
  let dir: string;
  let entry: { fetch(request: Request, env: object, ctx: object): Promise<Response> };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "cf-entry-"));
    mkdirSync(join(dir, ".build", "durable-objects"), { recursive: true });
    for (const [file, name] of [["queue", "DOQueueHandler"], ["sharded-tag-cache", "DOShardedTagCache"], ["bucket-cache-purge", "BucketCachePurge"]]) {
      writeFileSync(join(dir, ".build", "durable-objects", `${file}.js`), `export class ${name} {}\n`);
    }
    writeFileSync(join(dir, "cache-versions.json"), JSON.stringify({ template: "t", data: "d", knowledge: "k", addon: "a" }));
    writeFileSync(join(dir, "worker.js"), "globalThis.__entryTest.loaded();\nexport default { fetch: (...args) => globalThis.__entryTest.openNext(...args) };\n");
    const lib = fileURLToPath(new URL("../src/lib/", import.meta.url)).replaceAll("\\", "/");
    writeFileSync(join(dir, "cf-entry.mjs"), readFileSync(new URL("./cf-entry.mjs", import.meta.url), "utf8").replaceAll("../src/lib/", lib));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.stubGlobal("__entryTest", { openNext, loaded });
    vi.stubGlobal("caches", { default: cache });
    entry = (await import(/* @vite-ignore */ pathToFileURL(join(dir, "cf-entry.mjs")).href)).default;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const get = (agent: string, env: object, path = "/map") => entry.fetch(new Request(`https://everloot.app${path}`, { headers: { "user-agent": agent } }), env, ctx);
  const answering = (success: boolean) => ({ PERPLEXITY_BOT_LIMIT: { limit: vi.fn(async () => ({ success })) } });

  it("over the limit answers 429 without the page cache or OpenNext's worker", async () => {
    const response = await get(BOT, answering(false));
    expect(response.status).toBe(429);
    expect(cache.match).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
    expect(ctx.waitUntil).not.toHaveBeenCalled();
    expect(loaded).not.toHaveBeenCalled();
    expect(openNext).not.toHaveBeenCalled();
  });

  it.each([
    ["under the limit", () => answering(true)],
    ["with no limiter", () => ({})],
    ["with a failing limiter", () => ({ PERPLEXITY_BOT_LIMIT: { limit: vi.fn(async () => { throw new Error("down"); }) } })],
  ])("%s the crawler gets the page a browser gets", async (_, env) => {
    const response = await get(BOT, env());
    expect([response.status, await response.text()]).toEqual([200, "page"]);
    expect(openNext).toHaveBeenCalledTimes(1);
  });

  it("serves a browser without asking the limiter", async () => {
    const env = answering(false);
    expect((await get("Mozilla/5.0 Chrome/141.0.0.0", env)).status).toBe(200);
    expect(env.PERPLEXITY_BOT_LIMIT.limit).not.toHaveBeenCalled();
  });

  // #2340 AC-5: Next keeps the home page for minutes, so a page from before a hide is asked for again as Next's own refresh.
  describe("the home page after a hide", () => {
    const REVISION = "2";
    const stamped = (n: string) => new Response(`<html><meta name="everloot-hide-revision" content="${n}"/></html>`, { headers: { "cdn-cache-control": "max-age=300", "content-type": "text/html" } });
    const env = { SUPABASE_URL: "https://db.example.test", SUPABASE_SERVICE_ROLE_KEY: "made-up" };
    beforeEach(() => {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ revision: Number(REVISION) }])));
    });
    afterEach(() => vi.unstubAllEnvs());

    it("is asked for once more with the build's refresh id, and without the mark of the queue's own refresh", async () => {
      vi.stubEnv("NEXT_PREVIEW_MODE_ID", "refresh-id");
      openNext.mockResolvedValueOnce(stamped("1")).mockResolvedValueOnce(stamped(REVISION));
      const response = await get("Mozilla/5.0", env, "/");
      expect(await response.text()).toContain(`content="${REVISION}"`);
      expect(openNext).toHaveBeenCalledTimes(2);
      const [first, second] = openNext.mock.calls.map((call) => (call as unknown as [Request])[0]);
      expect(first.headers.has("x-prerender-revalidate")).toBe(false);
      expect(second.headers.get("x-prerender-revalidate")).toBe("refresh-id");
      expect(second.headers.has("x-isr")).toBe(false);
      expect([...response.headers.values()].join(" ")).not.toContain("refresh-id");
    });

    it("is not sent when the build has no refresh id", async () => {
      vi.stubEnv("NEXT_PREVIEW_MODE_ID", "");
      openNext.mockResolvedValueOnce(stamped("1"));
      const res = await get("Mozilla/5.0", env, "/");
      expect(res.status).toBe(503);
      expect(await res.text()).not.toContain('content="1"');
      expect(openNext).toHaveBeenCalledTimes(1);
      expect(cache.put).not.toHaveBeenCalled();
    });
  });
});
