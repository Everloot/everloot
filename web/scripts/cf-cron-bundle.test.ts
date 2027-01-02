import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { CF_CRONS } from "../src/lib/cf-crons";
import { chunkIds, cronPages, pruneHandler, swap, writeCronBundle } from "./cf-cron-bundle.mjs";

const CRON = "app/api/cron/snapshot/route.js";
const ERROR = "app/_global-error/page.js";

/** OpenNext's handler.mjs in small: a module per page and chunk, and the three lookups it generates for them. */
function handler(pages: Record<string, string>, chunks: Record<string, string>) {
  const names = Object.keys(pages);
  const wrap = (name: string, body: string) => `var require_${name}=__commonJS({"${name}.js"(exports,module){${body}}});`;
  return [
    "var __commonJS=(cb,mod)=>function(){return mod||cb[Object.keys(cb)[0]]((mod={exports:{}}).exports,mod),mod.exports};",
    ...Object.entries(chunks).map(([id, body]) => wrap(`c${id}`, body)),
    ...names.map((page, i) => wrap(`p${i}`, pages[page])),
    `function requirePage(p){${names.map((page, i) => `if(p.replaceAll("\\\\","/").endsWith("${page}"))return require_p${i}()`).join(";")}}`,
    `function requireChunk(c){switch(c){${Object.keys(chunks).map((id) => `case"./chunks/${id}.js":return require_c${id}();`).join("")}default:throw new Error("no chunk "+c)}}`,
    'var v1a=["shared"],v2b={"nested":v1a},v3c=["unused, only the home page"];function evalManifest(p){p=p.replaceAll("\\\\","/");',
    ...names.filter((page) => page.startsWith("app/")).map((page) =>
      `if(p.endsWith("server/${page.slice(0, -3)}_client-reference-manifest.js"))return {"page":"${page}","values":${page === "app/page.js" ? "v3c" : "v2b"}};`),
    'if(p.endsWith("_client-reference-manifest.js"))return {"page":null};throw new Error("no manifest "+p)}',
    "export{requirePage,requireChunk,evalManifest};",
  ].join("");
}

const chunks = { "10": 'module.exports="ten"', "11": 'module.exports="only the home page"' };
const pages = {
  "pages/_error.js": 'module.exports="error"', [ERROR]: 'module.exports="global error"',
  [CRON]: "/*x.X(0,[10],()=>1)*/module.exports=\"snapshot \"+requireChunk(\"./chunks/10.js\")", "app/page.js": 'module.exports="home"',
};

const temporary: string[] = [];
afterEach(() => { for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function folder(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "cron-bundle-"));
  temporary.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

type Handler = { requirePage(p: string): unknown; requireChunk(c: string): unknown; evalManifest(p: string): { page: string | null; values?: unknown } };
const load = async (code: string) => await import(/* @vite-ignore */ pathToFileURL(join(folder({ "handler.mjs": code }), "handler.mjs")).href) as Handler;

describe("cron server bundle", () => {
  it("has the route of every scheduled job", () => {
    const routes = cronPages();
    expect(routes).toContain(CRON);
    for (const path of Object.values(CF_CRONS).flat()) expect(routes).toContain(`app${path}/route.js`);
  });

  it("still serves the cron route, Next's error pages and their chunks and manifests, and nothing else", async () => {
    const pruned = await load(pruneHandler(handler(pages, chunks), { pages: new Set([CRON]), chunks: new Set(["10"]) }));
    expect(pruned.requirePage(`/x/${CRON}`)).toBe("snapshot ten");
    expect(pruned.requirePage("/x/pages/_error.js")).toBe("error");
    expect(pruned.requirePage(`/x/${ERROR}`)).toBe("global error");
    expect(pruned.requirePage("/x/app/page.js")).toBeUndefined();
    expect(() => pruned.requireChunk("./chunks/11.js")).toThrow("no chunk");
    // A value a manifest reaches only through another shared value stays.
    expect(pruned.evalManifest("/x/server/app/api/cron/snapshot/route_client-reference-manifest.js")).toEqual({ page: CRON, values: { nested: ["shared"] } });
    expect(pruned.evalManifest("/x/server/app/page_client-reference-manifest.js")).toEqual({ page: null });
  });

  it("refuses a bundle without a cron route, a chunk it needs, or the generated code it knows", () => {
    const source = handler(pages, chunks);
    const keep = { pages: new Set([CRON]), chunks: new Set(["10"]) };
    expect(() => pruneHandler(source, { ...keep, pages: new Set([CRON, "app/api/cron/new/route.js"]) })).toThrow("app/api/cron/new/route.js");
    expect(() => pruneHandler(source, { ...keep, chunks: new Set(["12"]) })).toThrow("chunk 12");
    expect(() => pruneHandler(source.replaceAll("_client-reference-manifest", "_other-manifest"), keep)).toThrow("no page manifests");
    expect(() => pruneHandler(source.replace("function evalManifest(", "function other("), keep)).toThrow("shared manifest values");
  });

  it("finds the chunks code asks for, at its start and later", () => {
    expect([...chunkIds("x.X(0,[10,11],()=>1);x.X(void 0,[12],()=>2);await x.e(13)")].sort()).toEqual(["10", "11", "12", "13"]);
  });

  it("changes an import only where it is there exactly once", () => {
    expect(swap('import("./worker.js")', "./worker.js", "./cron-worker.js")).toBe('import("./cron-worker.js")');
    expect(() => swap("", "./worker.js", "./cron-worker.js")).toThrow("expected one");
    expect(() => swap("aa", "a", "b")).toThrow("expected one");
  });

  // The entry the deploy uses is copied into .open-next as it is: the import this swaps has to be in it.
  it("knows the site's own worker entry", () => {
    const entry = readFileSync(new URL("./cf-entry.mjs", import.meta.url), "utf8");
    expect(swap(entry, 'import("./worker.js")', 'import("./cron-worker.js")')).toContain('import("./cron-worker.js")');
  });

  describe("from a build", () => {
    /** A build with every cron route; `listed` is what its trace says the snapshot route loads. */
    const build = (listed: string[]) => {
      const all = { ...pages, ...Object.fromEntries(cronPages().filter((p) => p !== CRON).map((p) => [p, `module.exports="${p}"`])) };
      const loads = { ...all, [CRON]: 'x=>x.X(0,[10],()=>1);module.exports="snapshot "+requireChunk("./chunks/10.js")' };
      const kept = Object.keys(all).filter((p) => p !== "app/page.js");
      const dir = folder({
        "open-next/server-functions/default/handler.mjs": handler(loads, chunks),
        "open-next/worker.js": 'import("./server-functions/default/handler.mjs")', "open-next/cf-entry.mjs": 'import("./worker.js")',
        ...Object.fromEntries(kept.map((p) => [`next/server/${p}.nft.json`, JSON.stringify({ files: p === CRON ? listed.map((id) => `../../chunks/${id}.js`) : [] })])),
      });
      return { openNext: join(dir, "open-next"), next: join(dir, "next") };
    };

    it("writes a smaller handler and an entry that reaches it, and leaves the site's files alone", async () => {
      const paths = build(["10"]);
      const site = () => ["server-functions/default/handler.mjs", "worker.js", "cf-entry.mjs"].map((f) => readFileSync(join(paths.openNext, f), "utf8"));
      const before = site();
      const result = await writeCronBundle(paths);
      expect(result).toMatchObject({ pages: cronPages().length + 2, ofPages: cronPages().length + 3, chunks: 1, ofChunks: 2 });
      expect(site()).toEqual(before);
      expect(readFileSync(join(paths.openNext, "cron-entry.mjs"), "utf8")).toBe('import("./cron-worker.js")');
      expect(readFileSync(join(paths.openNext, "cron-worker.js"), "utf8")).toBe('import("./server-functions/cron/handler.mjs")');
      const code = readFileSync(join(paths.openNext, "server-functions/cron/handler.mjs"), "utf8");
      // Not only out of reach: the code of dropped pages, chunks and manifests is gone.
      expect(code).not.toContain("home");
      expect((await load(code)).requirePage(CRON)).toBe("snapshot ten");
    });

    it("stops when kept code loads a chunk the build trace does not list", async () => {
      await expect(writeCronBundle(build([]))).rejects.toThrow("chunks the build trace does not list: 10");
    });
  });
});
