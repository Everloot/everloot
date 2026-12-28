// One read of a file for the requests that want it at the same time. On Workers a read belongs to the request that
// started it: when that request ends first, its promise never settles, or it rejects, for everyone else. So a request
// waits on another's read for a bounded time only, drops one that is dead, and then reads for itself.

/** A read in progress and when it began. */
export interface SharedRead<T> { at: number; read: Promise<T> }
/** The reads in progress, by file. */
export type SharedReads<T> = Map<string, SharedRead<T>>;

const NO_SHARED_READ: unique symbol = Symbol("no shared read answered");

export const WAITED_TOO_LONG: unique symbol = Symbol("waited too long");
/** `read`'s value, or WAITED_TOO_LONG after `ms`. Rejects when `read` does. */
export async function waitAtMost<T>(read: Promise<T>, ms: number): Promise<T | typeof WAITED_TOO_LONG> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([read, new Promise<typeof WAITED_TOO_LONG>((resolve) => { timer = setTimeout(() => resolve(WAITED_TOO_LONG), Math.max(0, ms)); })])
    .finally(() => clearTimeout(timer));
}

/**
 * The value of the read in progress for `key`. NO_SHARED_READ when there is none, when it rejects, or when it is older
 * than `ageMs`; it then leaves the map, so the next request does not wait on it. `waitMs` caps this caller's own wait.
 */
async function joinRead<T>(reads: SharedReads<T>, key: string, ageMs: number, waitMs: number): Promise<T | typeof NO_SHARED_READ> {
  const other = reads.get(key);
  if (!other) return NO_SHARED_READ;
  const left = other.at + ageMs - Date.now();
  try {
    const value = await waitAtMost(other.read, Math.min(left, waitMs));
    if (value !== WAITED_TOO_LONG) return value;
    // Only this caller ran out of time: the read may still answer the others.
    if (waitMs < left) return NO_SHARED_READ;
  } catch {
    // Its request has ended. The caller reads for itself.
  }
  if (reads.get(key) === other) reads.delete(key);
  return NO_SHARED_READ;
}

/** Lets other requests join `read` until it settles. */
function shareRead<T>(reads: SharedReads<T>, key: string, read: Promise<T>): Promise<T> {
  const entry: SharedRead<T> = { at: Date.now(), read: read.finally(() => { if (reads.get(key) === entry) reads.delete(key); }) };
  reads.set(key, entry);
  return entry.read;
}

/** A value kept from a read. `order` is that read's place among all reads: a later read has a higher one. */
export interface KeptRead<T> { at: number; value: T; order: number }

/**
 * Keeps what a read found, unless another read's answer must stay: a read that others stopped waiting on can still
 * finish, after a later one saved a newer file. `current` is the value that may still be reused, if any. An answer from
 * a later read stays, and a failure never replaces an answer. False when `entry` was not kept.
 */
export function keepRead<T, E extends KeptRead<T>>(map: Map<string, E>, key: string, entry: E, current: E | undefined, failed: (value: T) => boolean): boolean {
  if (current && !failed(current.value) && (current.order > entry.order || failed(entry.value))) return false;
  map.set(key, entry);
  return true;
}

let started = 0;

/**
 * A file's kept value, another request's read of it, or this request's own, within `ms` in all: `late` when none of them
 * answered by then. A shared read gets half of `ms` from its start; then one waiting request reads again and the rest
 * join that read, so a burst of pages does not parse the file once per page. The caller's own read is bounded too: a
 * fetch signal does not cover every step of it. `kept` answers undefined when no value may be reused. `read` gets the
 * time the caller has left and its order (KeptRead).
 */
export async function readShared<T>(
  pending: SharedReads<T>, key: string, ms: number, late: T, kept: () => T | undefined, read: (timeoutMs: number, order: number) => Promise<T>,
): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = kept();
    if (value !== undefined) return value;
    const left = until - Date.now();
    if (left <= 0) return late;
    const own = !pending.has(key);
    if (own) void shareRead(pending, key, read(left, ++started));
    const joined = await joinRead(pending, key, own ? left : ms / 2, left);
    if (joined !== NO_SHARED_READ) return joined;
    if (own) {
      // Another request's read may have answered while this one did not.
      const found = kept();
      return found === undefined ? late : found;
    }
  }
}
