// Golden capture: status code, redirect target and normalized HTML for every benchmark URL.
//
//   node golden.mjs capture --base http://127.0.0.1:8787 --dir <new golden dir> [--sha <commit>]
//   node golden.mjs compare --base http://127.0.0.1:8787 --dir <golden dir>
//
// "capture" writes <dir>/statuses.json (with the commit it was taken from) and one normalized .html per
// URL; every benchmark URL must answer 200 (a 404 from a broken seed is not a page), and it refuses a
// non-empty dir. "compare" first checks that the golden set covers exactly the benchmark URLs, all with
// status 200, then fetches every URL again and reports each one whose status, redirect target or
// normalized HTML differs. A later loop uses compare to prove a change kept the pages the same.
// The golden files stay on the bench machine and are not committed.
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { allUrls } from "./urls.mjs";
import { normalize } from "./normalize.mjs";

const [mode, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const base = args.base ?? "http://127.0.0.1:8787";
const dir = args.dir;
if (!["capture", "compare"].includes(mode) || !dir) { console.error("usage: golden.mjs capture|compare --dir <dir> [--base <url>] [--sha <commit>]"); process.exit(2); }

const file = (url) => `${dir}/${createHash("sha1").update(url).digest("hex").slice(0, 16)}.html`;
const URLS = allUrls();

async function fetchPage(url) {
  const res = await fetch(base + url, { redirect: "manual" });
  const text = await res.text();
  return { status: res.status, html: normalize(text), location: res.headers.get("location") };
}

if (mode === "capture") {
  if (existsSync(dir) && readdirSync(dir).length) { console.error(`[golden] ${dir} is not empty; capture into a new folder`); process.exit(1); }
  mkdirSync(dir, { recursive: true });
  const pages = [];
  for (const { group, url } of URLS) {
    const p = await fetchPage(url);
    writeFileSync(file(url), p.html);
    pages.push({ group, url, status: p.status, location: p.location });
  }
  const counts = {};
  for (const s of pages) counts[s.status] = (counts[s.status] ?? 0) + 1;
  // The current workload is all real pages: anything but 200 (404 from a broken seed, a redirect, 5xx) fails.
  const errors = pages.filter((s) => s.status !== 200);
  writeFileSync(`${dir}/statuses.json`, JSON.stringify({ sha: args.sha ?? null, at: new Date().toISOString(), base, count: pages.length, pages }, null, 2));
  console.log(`[golden] captured ${pages.length} pages into ${dir}: ${JSON.stringify(counts)}`);
  if (errors.length) {
    for (const e of errors) console.log(`[golden] ERROR ${e.status} ${e.url}`);
    console.log(`[golden] capture INVALID: ${errors.length} pages did not answer 200`);
    process.exit(1);
  }
} else {
  const golden = JSON.parse(readFileSync(`${dir}/statuses.json`, "utf8"));
  const pages = golden.pages ?? [];
  // Coverage: the golden set must be exactly the benchmark URL set, each with its saved HTML.
  const want = new Set(URLS.map((u) => u.url));
  const have = new Set(pages.map((p) => p.url));
  const missing = [...want].filter((u) => !have.has(u));
  const extra = [...have].filter((u) => !want.has(u));
  const noHtml = pages.filter((p) => !existsSync(file(p.url))).map((p) => p.url);
  const not200 = pages.filter((p) => p.status !== 200).map((p) => p.url);
  if (!pages.length || missing.length || extra.length || noHtml.length || not200.length || have.size !== pages.length) {
    console.log(`[golden] coverage FAILED: ${pages.length} golden pages for ${want.size} benchmark URLs; missing ${missing.length}, extra ${extra.length}, duplicates ${pages.length - have.size}, without html ${noHtml.length}, not 200 ${not200.length}`);
    for (const u of [...missing, ...extra, ...noHtml, ...not200].slice(0, 10)) console.log(`[golden]   ${u}`);
    process.exit(1);
  }
  console.log(`[golden] baseline ${golden.sha ?? "(unknown)"} captured ${golden.at ?? "?"}; coverage ${pages.length}/${want.size}`);
  let diffs = 0;
  for (const s of pages) {
    const p = await fetchPage(s.url);
    const wantHtml = readFileSync(file(s.url), "utf8");
    const problems = [];
    if (p.status !== 200) problems.push(`status ${p.status}, must be 200`);
    else if (p.status !== s.status) problems.push(`status ${s.status} -> ${p.status}`);
    if ((p.location ?? null) !== (s.location ?? null)) problems.push(`location ${s.location} -> ${p.location}`);
    if (wantHtml !== p.html) {
      let i = 0; while (i < wantHtml.length && wantHtml[i] === p.html[i]) i++;
      problems.push(`html differs at ${i}: ${JSON.stringify(wantHtml.slice(i, i + 80))} vs ${JSON.stringify(p.html.slice(i, i + 80))}`);
    }
    if (problems.length) { diffs++; console.log(`[golden] DIFF ${s.url}: ${problems.join("; ")}`); }
  }
  console.log(`[golden] compared ${pages.length} pages: ${pages.length - diffs} match, ${diffs} differ`);
  process.exit(diffs ? 1 : 0);
}
