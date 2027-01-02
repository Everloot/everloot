/**
 * The cron Worker's own server bundle (#2086). OpenNext writes one server file with every page, and the cron Worker
 * calls a handful of API routes: a Worker holds its script's source in memory, so the pages it never serves took about
 * half of its 128 MB before a job began.
 *
 * This writes .open-next/server-functions/cron/handler.mjs: OpenNext's handler.mjs without the pages, chunks and page
 * manifests that no cron route reaches. The routes that stay are the ones in src/lib/cf-crons.ts, with Next's own
 * not-found and error pages, and their code is not changed. Next's build traces (route.js.nft.json) say which chunks
 * they use. A chunk that kept code names and the trace does not, or an OpenNext file in a shape this does not know,
 * stops with an error: never a bundle that fails at run time.
 *
 * .open-next/cron-entry.mjs is the entry that uses it, for wrangler.cron.jsonc's `main`.
 * Run from web/ after a build: node scripts/cf-cron-bundle.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { transform } from "esbuild";
import { CF_CRONS } from "../src/lib/cf-crons.ts";

const PAGE = /if\(\w+\.replaceAll\("\\\\","\/"\)\.endsWith\("([^"]+)"\)\)return require_\w+\(\)(?:;|(?=\}))/g;
const CHUNK = /case"\.\/chunks\/([\w-]+)\.js":return require_\w+\(\)(?:;|(?=\}))/g;
const PAGE_MANIFEST = /if\((\w+)\.endsWith\("server\/([^"]+)_client-reference-manifest\.js"\)\)return /g;
const ANY_MANIFEST = /if\(\w+\.endsWith\("_client-reference-manifest\.js"\)\)return/;
const MANIFEST_VALUES = /\bvar (?=v[0-9a-f]+=[[{])(.*?)(?=;function evalManifest\()/s;
const WRAPPER = /((?:var |,)require_\w+=)(?=__commonJS\()/g;

/** Pages Next itself may ask for, whatever the route. */
const isNextOwn = (page) => page.startsWith("pages/") || page === "app/_not-found/page.js" || page === "app/_global-error/page.js";

/** The app pages of the cron jobs, as OpenNext names them. */
export const cronPages = () => [...new Set(Object.values(CF_CRONS).flat())].map((path) => `app${path}/route.js`);

/** Chunk ids the code names: `x.X(0,[1,2],…)` (needed to start) and `x.e(3)` (loaded later). */
export function chunkIds(code) {
  const ids = new Set();
  for (const [, list] of code.matchAll(/\.X\((?:0|void 0),\[([\d,]*)\]/g)) for (const id of list.split(",")) if (id) ids.add(id);
  for (const [, id] of code.matchAll(/\.e\((\d+)\)/g)) ids.add(id);
  return ids;
}

/** OpenNext's handler with only `pages` and `chunks` reachable. Throws when the file does not look as expected. */
export function pruneHandler(source, { pages, chunks }) {
  const seen = { pages: new Set(), chunks: new Set(), manifests: 0 };
  let code = source.replace(PAGE, (branch, page) => {
    seen.pages.add(page);
    return isNextOwn(page) || pages.has(page) ? branch : "";
  });
  code = code.replace(CHUNK, (branch, id) => {
    seen.chunks.add(id);
    return chunks.has(id) ? branch : "";
  });
  // One branch per page up to the next one; the last is OpenNext's own answer for a page without a manifest.
  const marks = [...code.matchAll(PAGE_MANIFEST)];
  if (marks.length) {
    const end = marks.at(-1).index + code.slice(marks.at(-1).index).search(ANY_MANIFEST);
    if (end <= marks.at(-1).index) throw new Error("no fallback after the page manifests");
    let kept = "";
    marks.forEach((mark, i) => {
      const branch = code.slice(mark.index, marks[i + 1]?.index ?? end);
      if (!branch.endsWith(";") && !branch.endsWith("}")) throw new Error(`unexpected page manifest: ${mark[2]}`);
      seen.manifests++;
      const page = `${mark[2]}.js`;
      if (isNextOwn(page) || pages.has(page)) kept += branch;
    });
    code = code.slice(0, marks[0].index) + kept + code.slice(end);
  }
  const missing = [...[...pages].filter((p) => !seen.pages.has(p)), ...[...chunks].filter((c) => !seen.chunks.has(c)).map((c) => `chunk ${c}`)];
  if (missing.length) throw new Error(`the server bundle has no ${missing.join(", ")}`);
  if (!seen.manifests) throw new Error("the server bundle has no page manifests where they were expected");
  code = dropUnusedValues(code);
  // A module wrapper has no effect until it is called, so one nothing requires any more can go.
  return code.replace(WRAPPER, "$1/* @__PURE__ */");
}

/** OpenNext shares the values page manifests have in common as `var v1a=[…],v2b={…}`: keep the ones still named. */
function dropUnusedValues(code) {
  const list = code.match(MANIFEST_VALUES);
  if (!list) throw new Error("no shared manifest values where they were expected");
  const from = list.index;
  const to = from + list[0].length;
  const parts = list[1].split(/,(?=v[0-9a-f]+=[[{])/);
  const values = new Map(parts.map((part) => [part.slice(0, part.indexOf("=")), part]));
  const kept = new Set();
  const keepNamedIn = (text) => {
    for (const [name] of text.matchAll(/\bv[0-9a-f]+\b/g)) {
      if (!values.has(name) || kept.has(name)) continue;
      kept.add(name);
      keepNamedIn(values.get(name).slice(name.length));
    }
  };
  keepNamedIn(code.slice(0, from));
  keepNamedIn(code.slice(to));
  const left = [...values].filter(([name]) => kept.has(name)).map(([, part]) => part);
  return `${code.slice(0, from)}${left.length ? `var ${left.join(",")}` : ""}${code.slice(to)}`;
}

/** Read what the build traced for a page: the ids of the chunks it can load. */
function tracedChunks(root, page) {
  const trace = join(root, "server", `${page}.nft.json`);
  if (!existsSync(trace)) throw new Error(`no build trace for ${page}`);
  return JSON.parse(readFileSync(trace, "utf8")).files.filter((f) => /\/chunks\/[\w-]+\.js$/.test(f)).map((f) => basename(f, ".js"));
}

/** `text` with its one `from` replaced; throws when the file changed so that it is not there exactly once. */
export function swap(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`expected one ${from}`);
  return text.replace(from, () => to);
}

/** Write the cron bundle next to the full one, with the worker and the entry that import it. */
export async function writeCronBundle({ openNext = ".open-next", next = ".next" } = {}) {
  const from = join(openNext, "server-functions/default/handler.mjs");
  const source = readFileSync(from, "utf8");
  const all = [...source.matchAll(PAGE)].map((m) => m[1]);
  const wanted = new Set(cronPages());
  const kept = [...new Set(all)].filter((page) => wanted.has(page) || isNextOwn(page));
  const inBundle = new Set([...source.matchAll(CHUNK)].map((m) => m[1]));
  const chunks = new Set(kept.flatMap((page) => tracedChunks(next, page)).filter((id) => inBundle.has(id)));
  const pruned = pruneHandler(source, { pages: wanted, chunks });
  const { code } = await transform(pruned, { loader: "js", format: "esm", target: "esnext", minifyWhitespace: true, treeShaking: true, legalComments: "none" });
  const lost = [...chunkIds(code)].filter((id) => inBundle.has(id) && !chunks.has(id));
  if (lost.length) throw new Error(`cron code names chunks the build trace does not list: ${lost.join(", ")}`);
  const to = join(openNext, "server-functions/cron/handler.mjs");
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, code);
  // The same worker and entry as the site's, one import apart.
  const read = (name) => readFileSync(join(openNext, name), "utf8");
  writeFileSync(join(openNext, "cron-worker.js"), swap(read("worker.js"), '"./server-functions/default/handler.mjs"', '"./server-functions/cron/handler.mjs"'));
  writeFileSync(join(openNext, "cron-entry.mjs"), swap(read("cf-entry.mjs"), 'import("./worker.js")', 'import("./cron-worker.js")'));
  return { from: source.length, to: code.length, pages: kept.length, ofPages: new Set(all).size, chunks: chunks.size, ofChunks: inBundle.size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await writeCronBundle();
  console.log(`Cron server bundle: ${(r.to / 1e6).toFixed(1)} MB of ${(r.from / 1e6).toFixed(1)}, ${r.pages} of ${r.ofPages} pages, ${r.chunks} of ${r.ofChunks} chunks`);
}
