// Golden capture: status code and normalized HTML for every benchmark URL.
//
//   node golden.mjs capture --base http://127.0.0.1:8787 --dir <golden dir>
//   node golden.mjs compare --base http://127.0.0.1:8787 --dir <golden dir>
//
// "capture" writes <dir>/statuses.json and one normalized .html per URL. "compare" fetches again and
// reports every URL whose status or normalized HTML differs. A later loop uses compare to prove a change
// kept the pages the same. The golden files stay on the bench machine and are not committed.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { allUrls } from "./urls.mjs";
import { normalize } from "./normalize.mjs";

const [mode, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const base = args.base ?? "http://127.0.0.1:8787";
const dir = args.dir;
if (!["capture", "compare"].includes(mode) || !dir) { console.error("usage: golden.mjs capture|compare --dir <dir> [--base <url>]"); process.exit(2); }

const file = (url) => `${dir}/${createHash("sha1").update(url).digest("hex").slice(0, 16)}.html`;

async function fetchPage(url) {
  const res = await fetch(base + url, { redirect: "manual" });
  const text = await res.text();
  const location = res.headers.get("location");
  return { status: res.status, html: normalize(text), location };
}

if (mode === "capture") {
  mkdirSync(dir, { recursive: true });
  const statuses = [];
  for (const { group, url } of allUrls()) {
    const p = await fetchPage(url);
    writeFileSync(file(url), p.html);
    statuses.push({ group, url, status: p.status, location: p.location });
  }
  writeFileSync(`${dir}/statuses.json`, JSON.stringify(statuses, null, 2));
  const counts = {};
  for (const s of statuses) counts[s.status] = (counts[s.status] ?? 0) + 1;
  console.log(`[golden] captured ${statuses.length} pages into ${dir}: ${JSON.stringify(counts)}`);
} else {
  const statuses = JSON.parse(readFileSync(`${dir}/statuses.json`, "utf8"));
  let diffs = 0;
  for (const s of statuses) {
    const p = await fetchPage(s.url);
    const want = existsSync(file(s.url)) ? readFileSync(file(s.url), "utf8") : null;
    const problems = [];
    if (p.status !== s.status) problems.push(`status ${s.status} -> ${p.status}`);
    if (want !== p.html) {
      const a = want ?? ""; const b = p.html;
      let i = 0; while (i < a.length && a[i] === b[i]) i++;
      problems.push(`html differs at ${i}: ${JSON.stringify(a.slice(i, i + 80))} vs ${JSON.stringify(b.slice(i, i + 80))}`);
    }
    if (problems.length) { diffs++; console.log(`[golden] DIFF ${s.url}: ${problems.join("; ")}`); }
  }
  console.log(`[golden] compared ${statuses.length} pages: ${statuses.length - diffs} match, ${diffs} differ`);
  process.exit(diffs ? 1 : 0);
}
