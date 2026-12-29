import { expect, test, vi } from "vitest";
import { forgetAllKept, forgetWithKept, keep } from "./kept";

const counter = () => {
  let n = 0;
  return vi.fn(async () => ({ value: ++n }));
};

test("a value is kept for ttlMs, then read again", async () => {
  const load = counter();
  const k = keep(load, { ttlMs: 1000 });
  expect(await k.get(undefined, 0)).toBe(1);
  expect(await k.get(undefined, 999)).toBe(1);
  expect(await k.get(undefined, 1000)).toBe(2);
  expect(load).toHaveBeenCalledTimes(2);
});

test("a read can keep its answer for less (a failed read is retried sooner) or for good", async () => {
  const answers = [{ value: null, keepMs: 60 }, { value: "file" }, { value: "file", keepMs: Infinity }];
  const k = keep<string | null>(async () => answers.shift()!, { ttlMs: 300 });
  expect(await k.get(undefined, 0)).toBeNull();
  expect(await k.get(undefined, 59)).toBeNull();
  expect(await k.get(undefined, 60)).toBe("file");
  expect(await k.get(undefined, 360)).toBe("file");
  expect(k.fresh(1e12)?.value).toBe("file");
});

test("the read is handed the last entry, fresh or not, and the caller's argument", async () => {
  const load = vi.fn(async (arg: string, last: { value: string } | null) => ({ value: `${arg}<-${last?.value ?? "none"}` }));
  const k = keep(load, { ttlMs: 10 });
  expect(await k.get("a", 0)).toBe("a<-none");
  expect(await k.get("b", 10)).toBe("b<-a<-none");
  expect(k.last()?.at).toBe(10);
});

test("callers that arrive during a read share it; with share off each reads on its own", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const load = vi.fn(async () => { await gate; return { value: load.mock.calls.length }; });
  const shared = keep(load, { ttlMs: 1000 });
  const both = Promise.all([shared.get(undefined, 0), shared.get(undefined, 0)]);
  release();
  expect(await both).toEqual([1, 1]);
  expect(load).toHaveBeenCalledTimes(1);

  const own = vi.fn(async () => ({ value: own.mock.calls.length }));
  const apart = keep(own, { ttlMs: 1000, share: false });
  await Promise.all([apart.get(undefined, 0), apart.get(undefined, 0)]);
  expect(own).toHaveBeenCalledTimes(2);
});

test("a read that throws keeps nothing, rethrows, and the next call reads again", async () => {
  const load = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ value: "up" });
  const k = keep<string>(load, { ttlMs: 1000 });
  await expect(k.get(undefined, 0)).rejects.toThrow("down");
  expect(k.last()).toBeNull();
  expect(await k.get(undefined, 1)).toBe("up");
});

test("stale-while-refresh answers with the expired value and reads again behind it", async () => {
  const load = counter();
  const k = keep(load, { ttlMs: 10, staleWhileRefresh: true });
  expect(await k.get(undefined, 0)).toBe(1);
  expect(await k.get(undefined, 20)).toBe(1);
  await vi.waitFor(() => expect(k.fresh(21)?.value).toBe(2));
  expect(load).toHaveBeenCalledTimes(2);
});

test("forget drops the entry", async () => {
  const load = counter();
  const k = keep(load, { ttlMs: 1000 });
  await k.get(undefined, 0);
  k.forget();
  expect(k.last()).toBeNull();
  expect(await k.get(undefined, 1)).toBe(2);
});

test("set keeps a value the caller already holds, for ttlMs or its own keepMs, without a read", async () => {
  const load = counter();
  const k = keep(load, { ttlMs: 1000 });
  k.set({ value: 7 }, 0);
  expect(await k.get(undefined, 999)).toBe(7);
  expect(load).not.toHaveBeenCalled();
  k.set({ value: 8, keepMs: 10 }, 1000);
  expect(k.fresh(1009)?.value).toBe(8);
  expect(await k.get(undefined, 1010)).toBe(1);
});

test("forgetAllKept empties every keeper, so the next get reads again", async () => {
  let reads = 0;
  const a = keep(async () => ({ value: ++reads }), { ttlMs: 60_000 });
  const b = keep(async () => ({ value: "b" }), { ttlMs: 60_000 });
  expect(await a.get(undefined, 0)).toBe(1);
  await b.get(undefined, 0);
  expect(a.fresh(1)?.value).toBe(1);
  forgetAllKept();
  expect(a.last()).toBeNull();
  expect(b.last()).toBeNull();
  expect(await a.get(undefined, 2)).toBe(2);
});

test("forgetAllKept also empties a memo registered with forgetWithKept", () => {
  let memo: number[] | null = [1, 2, 3];
  forgetWithKept(() => { memo = null; });
  forgetAllKept();
  expect(memo).toBeNull();
});

test("a slow read that finishes after a later read or set does not put its older value back", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const answers = ["old", "new"];
  const k = keep<string>(async () => {
    const value = answers.shift()!;
    if (value === "old") await gate;
    return { value };
  }, { ttlMs: 1000, share: false });
  const slow = k.get(undefined, 0);
  expect(await k.reload(undefined, 0)).toBe("new");
  release();
  // The slow read still answers its own caller, but the newer entry stays kept.
  expect(await slow).toBe("old");
  expect(k.last()?.value).toBe("new");
  expect(await k.get(undefined, 1)).toBe("new");

  const later = keep<string>(async () => { await new Promise((r) => setTimeout(r, 5)); return { value: "read" }; }, { ttlMs: 1000, share: false });
  const reading = later.get(undefined, 0);
  later.set({ value: "written" }, 1);
  await reading;
  expect(later.last()?.value).toBe("written");
});

/** A keeper with a bounded wait, whose reads the test answers one by one. */
const waiting = () => {
  const reads: { answer: (fresh: { value: string; keepMs?: number }) => void; fail: (err: Error) => void; signal?: AbortSignal }[] = [];
  const k = keep<string>((_arg, _last, _now, signal) => new Promise((answer, fail) => { reads.push({ answer, fail, signal }); }), { ttlMs: 300_000, wait: { ms: 5_000, late: (last) => last?.value ?? "late" } });
  return { k, reads };
};

test("with a bounded wait, a shared read that fails is replaced by one new read for everyone waiting", async () => {
  const { k, reads } = waiting();
  const starter = k.get(undefined, 0);
  const pages = [k.get(undefined, 0), k.get(undefined, 0), k.get(undefined, 0)];
  reads[0].fail(new Error("the request that started this read has ended"));
  await vi.waitFor(() => expect(reads).toHaveLength(2));
  reads[1].answer({ value: "file" });
  expect(await Promise.all(pages)).toEqual(["file", "file", "file"]);
  expect(await starter).toBe("late");
  expect(reads).toHaveLength(2);
  expect(await k.get(undefined, 299_999)).toBe("file");
});

test("with a bounded wait, a replaced read that answers late never puts its older value over the newer one", async () => {
  vi.useFakeTimers();
  try {
    const { k, reads } = waiting();
    void k.get(undefined, 0);
    const page = k.get(undefined, 1);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(reads).toHaveLength(2);
    reads[1].answer({ value: "newer" });
    expect(await page).toBe("newer");
    reads[0].answer({ value: "older" });
    await vi.advanceTimersByTimeAsync(0);
    expect(await k.get(undefined, 2)).toBe("newer");
  } finally { vi.useRealTimers(); }
});

test("with a bounded wait, a failed or stopped read never replaces a fresh value, and a late answer is not kept", async () => {
  vi.useFakeTimers();
  try {
    const { k, reads } = waiting();
    void k.get(undefined, 0);
    const page = k.get(undefined, 1);
    await vi.advanceTimersByTimeAsync(2_500);
    reads[0].answer({ value: "file" });
    await vi.advanceTimersByTimeAsync(0);
    reads[1].answer({ value: "failed", keepMs: 60_000 });
    await page;
    expect(await k.get(undefined, 2)).toBe("file");

    k.forget();
    const slow = k.get(undefined, 0);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await slow).toBe("late");
    expect(reads[2].signal?.aborted).toBe(true);
    reads[2].answer({ value: "stopped" });
    await vi.advanceTimersByTimeAsync(0);
    expect(k.last()).toBeNull();
  } finally { vi.useRealTimers(); }
});

/** A read past half its wait and the one that replaced it, both still open. */
const replaced = async () => {
  const { k, reads } = waiting();
  const first = k.get(undefined, 0);
  const second = k.get(undefined, 1);
  await vi.advanceTimersByTimeAsync(2_500);
  expect(reads).toHaveLength(2);
  const settle = async (i: number, fresh: { value: string; keepMs?: number }) => { reads[i].answer(fresh); await vi.advanceTimersByTimeAsync(0); };
  return { k, reads, first, second, settle };
};
const failed = { value: "failed", keepMs: 60_000 };

test.each([
  ["the replacement fails first", [1, 0]],
  ["the replacement fails last", [0, 1]],
])("with a bounded wait, a replaced read that succeeds is kept when its replacement fails: %s", async (_, order) => {
  vi.useFakeTimers();
  try {
    const { k, reads, first, settle } = await replaced();
    for (const i of order) await settle(i, i === 0 ? { value: "file" } : failed);
    expect(await first).toBe("file");
    expect(await k.get(undefined, 2)).toBe("file");
    expect(await k.get(undefined, 299_999)).toBe("file");
    expect(reads).toHaveLength(2);
  } finally { vi.useRealTimers(); }
});

test("with a bounded wait, a failed read is kept for its retry time when the other one fails too", async () => {
  vi.useFakeTimers();
  try {
    const { k, reads, settle } = await replaced();
    await settle(1, failed);
    await settle(0, { value: "failed too", keepMs: 60_000 });
    expect(await k.get(undefined, 59_999)).toBe("failed");
    expect(reads).toHaveLength(2);
    void k.get(undefined, 60_001);
    expect(reads).toHaveLength(3);
  } finally { vi.useRealTimers(); }
});

test("with a bounded wait, an older read never replaces a newer success or a set, whatever failed in between", async () => {
  vi.useFakeTimers();
  try {
    const later = await replaced();
    await later.settle(1, failed);
    void later.k.get(undefined, 60_001);
    expect(later.reads).toHaveLength(3);
    await later.settle(2, { value: "newer" });
    await later.settle(0, { value: "older" });
    expect(later.k.last()?.value).toBe("newer");

    // A set counts as a set however short it is kept.
    for (const keepMs of [undefined, 1_000]) {
      const { k, settle } = await replaced();
      await settle(1, failed);
      k.set({ value: "written", keepMs }, 2);
      await settle(0, { value: "older" });
      expect(k.last()?.value).toBe("written");
    }
  } finally { vi.useRealTimers(); }
});
