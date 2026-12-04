import { afterEach, expect, test, vi } from "vitest";
import { checkRevision, forgetInGameGuilds, type Memo, remembered, REVISION_KEPT_MS } from "./in-game-guilds-memo";

afterEach(() => { vi.restoreAllMocks(); forgetInGameGuilds(); });

const settle = <T>(value: T, keepMs = 60_000) => async () => ({ value, keepMs });

test("an answer past its time leaves the map instead of staying reachable", async () => {
  let clock = 1_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => clock);
  const kept = new Map<string, Memo<string>>();
  expect(await remembered(kept, "realm a", settle("a"))).toBe("a");
  expect(await remembered(kept, "realm a", settle("not read"))).toBe("a");
  clock += 60_000;
  // Any call sweeps it, whatever key it asks for.
  expect(await remembered(kept, "realm b", settle("b"))).toBe("b");
  expect([...kept.keys()]).toEqual(["realm b"]);
  expect(await remembered(kept, "realm a", settle("a again"))).toBe("a again");
});

test("at capacity settled answers are dropped and a build in flight is kept for the callers waiting on it", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  const kept = new Map<string, Memo<string>>();
  let finish!: (value: { value: string; keepMs: number }) => void;
  const load = vi.fn(() => new Promise<{ value: string; keepMs: number }>((resolve) => { finish = resolve; }));
  const first = remembered(kept, "pending realm", load);
  for (let i = 0; i < 63; i++) await remembered(kept, `realm ${i}`, settle(String(i)));
  expect(kept.size).toBe(64);
  // The 65th key clears the 63 settled answers, not the build every caller of "pending realm" shares.
  await remembered(kept, "realm 64", settle("64"));
  expect([...kept.keys()].sort()).toEqual(["pending realm", "realm 64"]);
  const second = remembered(kept, "pending realm", load);
  finish({ value: "built once", keepMs: 60_000 });
  expect(await Promise.all([first, second])).toEqual(["built once", "built once"]);
  expect(load).toHaveBeenCalledTimes(1);
  expect(await remembered(kept, "pending realm", settle("not read"))).toBe("built once");
});

test("a moved revision drops what was kept; an unknown one keeps it; the revision is read once per window", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  const kept = new Map<string, Memo<string>>();
  let revision: number | null = 3;
  const read = vi.fn(async () => revision);
  let now = 5_000_000;
  await checkRevision(read, now);
  await remembered(kept, "realm", settle("before"));
  await checkRevision(read, now + 1);
  expect(read).toHaveBeenCalledTimes(1);
  expect(kept.size).toBe(1);
  revision = 4;
  await checkRevision(read, now + REVISION_KEPT_MS - 1);
  expect(kept.size).toBe(1);
  now += REVISION_KEPT_MS;
  await checkRevision(read, now);
  expect(read).toHaveBeenCalledTimes(2);
  expect(kept.size).toBe(0);
  // Storage out of reach: keep serving what is kept until it runs out on its own clock.
  await remembered(kept, "realm", settle("after"));
  revision = null;
  await checkRevision(read, now + REVISION_KEPT_MS);
  expect(kept.size).toBe(1);
});
