import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
