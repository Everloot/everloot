import { expect, test } from "vitest";
import { calibrate } from "./bench-calibration.mjs";

/** Calibration of a size that ends as `results[cap]`, and the caps it tried. */
async function run(results, cap = 128) {
  const tried = [];
  const text = await calibrate({ retainedMiB: 9, result: results[cap] }, cap, async (next) => { tried.push(next); return { result: results[next] ?? results.rest }; });
  return { text, tried };
}

test("a size that passes has no offset", async () => {
  expect(await run({ 128: "ok" })).toEqual({ text: "calibration: 9 MiB passes at the 128 MiB cap: no offset to record", tried: [] });
});

test("a refused write is not a memory result: no search and no offset", async () => {
  const { text, tried } = await run({ 128: "failed", rest: "ok" });
  expect(tried).toEqual([]);
  expect(text).toMatch(/not from memory.*No offset to record/);
});

test("running out of memory gives the distance to the first cap that passes", async () => {
  const { text, tried } = await run({ 128: "crashed", 144: "crashed", 160: "ok" });
  expect(tried).toEqual([144, 160]);
  expect(text).toContain("offset of at most 32 MiB");
});

test("a low cap is searched from that cap", async () => {
  expect((await run({ 64: "crashed", 80: "ok" }, 64)).text).toContain("offset of at most 16 MiB");
});

test("a search that ends on a refused write gives no offset", async () => {
  const { text, tried } = await run({ 128: "crashed", 144: "failed", rest: "ok" });
  expect(tried).toEqual([144]);
  expect(text).toMatch(/failed at 144 MiB, and not from memory.*No offset to record/);
});

test("a size that no cap holds, or that crashes without one, is said so", async () => {
  expect((await run({ 128: "crashed", rest: "crashed" })).text).toContain("offset of more than 192 MiB");
  expect((await run({ 0: "crashed" }, 0)).text).toContain("crashed without a cap: no offset to record");
});
