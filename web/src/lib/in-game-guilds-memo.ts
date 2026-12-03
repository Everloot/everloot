/**
 * What the in-game guild feed (in-game-guilds.ts) keeps per isolate: the armory scan per region and ruleset and the
 * built directory per realm. Its own module so the hide routes can forget it without loading the guild stores.
 */
import { forgetWithKept } from "./kept";

/** Keys kept per map at once; past it the map starts over (the realm parameter is free text). */
const KEYS_KEPT = 64;

/** A value kept until `until`, or the read in flight that every caller of the key waits on. */
export type Memo<T> = { until: number; value?: T; pending?: Promise<T> };

const maps = new Set<Map<string, unknown>>();

/**
 * Forget every kept armory scan and realm directory in this isolate. The guild and armory hide routes call it, next to
 * their revalidateTag, so a hide or a member who leaves the armory counts is out of this isolate's next answer; other
 * isolates drop theirs within ARMORY_KEPT_MS.
 */
export function forgetInGameGuilds(): void {
  for (const map of maps) map.clear();
}
forgetWithKept(forgetInGameGuilds);

/**
 * The kept value of `key` while fresh, else one read shared by every caller that arrives before it ends (the in-flight
 * pattern of #1577). `load` says how long its answer is kept; 0 keeps nothing. A throw keeps nothing and rethrows.
 */
export function remembered<T>(kept: Map<string, Memo<T>>, key: string, load: () => Promise<{ value: T; keepMs: number }>): Promise<T> {
  maps.add(kept);
  const now = Date.now();
  const memo = kept.get(key);
  if (memo?.pending) return memo.pending;
  if (memo && "value" in memo && now < memo.until) return Promise.resolve(memo.value as T);
  if (!memo && kept.size >= KEYS_KEPT) kept.clear();
  const entry: Memo<T> = { until: 0 };
  const pending = load().then(({ value, keepMs }) => {
    if (kept.get(key) === entry) {
      if (keepMs > 0) kept.set(key, { until: now + keepMs, value });
      else kept.delete(key);
    }
    return value;
  }, (err: unknown) => {
    if (kept.get(key) === entry) kept.delete(key);
    throw err;
  });
  entry.pending = pending;
  kept.set(key, entry);
  return pending;
}
