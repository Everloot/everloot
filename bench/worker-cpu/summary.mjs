// Combines pass.json files into the benchmark result: the median pass score and the noise across passes.
//   node summary.mjs <pass.json> [<pass.json> ...]
import { readFileSync } from "node:fs";

const passes = process.argv.slice(2).map((f) => ({ file: f, ...JSON.parse(readFileSync(f, "utf8")) }));
if (!passes.length) { console.error("usage: summary.mjs <pass.json>..."); process.exit(2); }
const bad = passes.filter((p) => p.valid !== true || typeof p.score !== "number");
if (bad.length) { for (const p of bad) console.error(`[summary] invalid pass, not summarized: ${p.file}`); process.exit(1); }
const shas = new Set(passes.map((p) => p.sha));
if (shas.size !== 1) { console.error(`[summary] passes come from different commits: ${[...shas].join(", ")}`); process.exit(1); }
console.log(`commit ${passes[0].sha}`);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const scores = passes.map((p) => p.score);
const med = median(scores);
const spread = Math.max(...scores) - Math.min(...scores);
console.log("| pass | weighted CPU-ms/render | idle CPU-ms/s | wall p50 ms | cache hits | persist folder |");
console.log("|---|---|---|---|---|---|");
passes.forEach((p, i) => console.log(`| ${i + 1} | ${p.score.toFixed(2)} | ${p.idleCpuMsPerSec.toFixed(2)} | ${p.wallMsP50.toFixed(1)} | ${p.cacheHits} | ${p.persist} |`));
console.log("");
console.log(`score (median of ${passes.length}): ${med.toFixed(2)} CPU-ms per weighted render`);
console.log(`noise: range ${spread.toFixed(2)} CPU-ms = ${(100 * spread / med).toFixed(1)}% of the median`);
console.log("");
console.log("| group | weight | n | CPU-ms mean (median of passes) | wall p50 ms | statuses (pass 1) |");
console.log("|---|---|---|---|---|---|");
for (const g of passes[0].groups) {
  const per = passes.map((p) => p.groups.find((x) => x.name === g.name));
  console.log(`| ${g.name} | ${g.weight}% | ${g.n} | ${median(per.map((x) => x.cpuMsMean)).toFixed(2)} | ${median(per.map((x) => x.wallMsP50)).toFixed(1)} | ${JSON.stringify(g.statuses)} |`);
}
