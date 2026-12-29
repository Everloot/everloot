import { readShared, type SharedReads } from "./shared-read";

/**
 * One value a server instance keeps between requests: the stored files the cron writes (aggregates, map pins,
 * professions, the item view, auction history, the guild ladder) and the knowledge release. Each store used to
 * hand-roll the same `let kept = { at, ... }` block; this is that block once.
 *
 * - `get` returns the kept value while it is fresh, and otherwise reads it again with `load`.
 * - `load` receives the last kept entry (fresh or not), so a store can send its ETag or keep a set it already read,
 *   and says how long its answer stays fresh: `keepMs` defaults to `ttlMs`; a failed read usually asks for less.
 * - `share` (default on) lets callers that arrive during a read wait on that read instead of starting their own.
 *   Off where a Worker would cancel one request's work awaited by another (release.ts says why).
 * - `wait` bounds that sharing, for a file too large for every waiting page to read its own copy: on Workers a read
 *   whose request has ended never answers the others, or fails for them, so a page waits on it for half of `wait.ms`,
 *   then one page reads again and the rest join that read (shared-read.ts). `get` then never rejects.
 * - `staleWhileRefresh` (default off) answers with the expired value at once and reads again in the background.
 *
 * A `load` that throws keeps nothing and rethrows; the last entry stays for the next `load` to see. A read that
 * finishes after a later-started read or a `set` has kept its value returns its own value but keeps nothing; with
 * `wait`, a later read that failed (kept for less than `ttlMs`) does not count. The stores that must never throw catch
 * inside their `load`.
 */

export interface Kept<T> {
  value: T;
  /** When the read that produced it started, by the caller's clock. */
  at: number;
  /** Until when it is fresh (exclusive). */
  until: number;
}

export interface Fresh<T> {
  value: T;
  /** How long this answer stays fresh, from when its read started. Defaults to the keeper's `ttlMs`. */
  keepMs?: number;
}

export interface KeepOptions<T = unknown> {
  ttlMs: number;
  share?: boolean;
  /**
   * The longest a `get` takes in all, and what it answers when no read did by then (given the last entry); that answer
   * is not kept, so the next `get` reads again. `load`'s signal is aborted at the same time. Not for use with
   * `share: false` or `staleWhileRefresh`.
   */
  wait?: { ms: number; late: (last: Kept<T> | null) => T };
  staleWhileRefresh?: boolean;
}

export interface Keeper<T, A> {
  /** The kept value while fresh, else a new read. `now` is the caller's clock (tests pass their own). */
  get(arg: A, now?: number): Promise<T>;
  /** The kept entry while fresh, else null; reads nothing. */
  fresh(now?: number): Kept<T> | null;
  /** The last entry kept, fresh or not. */
  last(): Kept<T> | null;
  /** Keep a value the caller already holds (a store that just wrote it), as if a read starting at `now` had returned it. */
  set(fresh: Fresh<T>, now?: number): void;
  /** A new read now, fresh entry or not: for a caller that knows the kept value is out of date. */
  reload(arg: A, now?: number): Promise<T>;
  /** Forget the entry and any read in flight (tests, and forgetAllKept). */
  forget(): void;
}

/** Every keeper made, so forgetAllKept can empty them. */
const keepers = new Set<{ forget(): void }>();

/**
 * Forget every kept value in this instance. The snapshot cron calls it between its steps: on the cron Worker no page
 * reads them, and each kept file is megabytes that would otherwise stay beside the next step's work (#1354).
 */
export function forgetAllKept(): void {
  for (const keeper of keepers) keeper.forget();
}

/** A memo kept outside `keep` (one per corpus version, say) that forgetAllKept empties too. */
export function forgetWithKept(forget: () => void): void {
  keepers.add({ forget });
}

export function keep<T, A = void>(load: (arg: A, last: Kept<T> | null, now: number, signal?: AbortSignal) => Promise<Fresh<T>>, opts: KeepOptions<T>): Keeper<T, A> {
  const share = opts.share ?? true;
  let kept: Kept<T> | null = null;
  let pending: Promise<T> | null = null;
  // Each read and set takes the next number; the entry kept is from the latest one to finish among those started after
  // it, so a slow read that started before a newer read or set never puts its older value back over theirs.
  let started = 0;
  let keptNo = 0;
  const reads: SharedReads<T> = new Map();
  const forget = () => { kept = null; pending = null; keptNo = 0; reads.clear(); };
  keepers.add({ forget });

  const read = (arg: A, now: number): Promise<T> => {
    const no = ++started;
    const run = load(arg, kept, now).then((fresh) => {
      if (no > keptNo) {
        kept = { value: fresh.value, at: now, until: now + (fresh.keepMs ?? opts.ttlMs) };
        keptNo = no;
      }
      return fresh.value;
    });
    if (!share) return run;
    const shared: Promise<T> = run.finally(() => { if (pending === shared) pending = null; });
    pending = shared;
    return shared;
  };

  /** One read of its own request, stopped after `ms`. */
  const readWithin = async (arg: A, now: number, ms: number): Promise<T> => {
    const no = ++started;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), ms);
    try {
      const fresh = await load(arg, kept, now, stop.signal);
      const keepMs = fresh.keepMs ?? opts.ttlMs;
      // A read that was stopped says nothing about the file, and a failed one (kept for less) leaves a fresh entry alone:
      // the read this one replaced can still have answered.
      const spare = stop.signal.aborted || (keepMs < opts.ttlMs && kept !== null && now < kept.until);
      if (no > keptNo && !spare) {
        kept = { value: fresh.value, at: now, until: now + keepMs };
        // A failed read does not take its number, so a read it replaced that still succeeds is kept over it.
        if (keepMs >= opts.ttlMs) keptNo = no;
      }
      return fresh.value;
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    get(arg, now = Date.now()) {
      if (kept && now < kept.until) return Promise.resolve(kept.value);
      if (opts.wait) {
        const late = opts.wait.late(kept);
        return readShared(reads, "", opts.wait.ms, late, () => (kept && now < kept.until ? kept.value : undefined), (ms) => readWithin(arg, now, ms));
      }
      if (share && pending) return opts.staleWhileRefresh && kept ? Promise.resolve(kept.value) : pending;
      if (opts.staleWhileRefresh && kept) {
        const stale = kept.value;
        read(arg, now).catch(() => {});
        return Promise.resolve(stale);
      }
      return read(arg, now);
    },
    fresh(now = Date.now()) {
      return kept && now < kept.until ? kept : null;
    },
    last: () => kept,
    set(fresh, now = Date.now()) {
      kept = { value: fresh.value, at: now, until: now + (fresh.keepMs ?? opts.ttlMs) };
      keptNo = ++started;
    },
    reload(arg, now = Date.now()) {
      return read(arg, now);
    },
    forget,
  };
}
