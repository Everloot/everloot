// One read of a file for the requests that want it at the same time. On Workers a read belongs to the request that
// started it: when that request ends first, its promise never settles, or it rejects, for everyone else. So a request
// waits on another's read for a bounded time only, drops one that is dead, and then reads for itself.

/** A read in progress and when it began. */
export interface SharedRead<T> { at: number; read: Promise<T> }
/** The reads in progress, by file. */
export type SharedReads<T> = Map<string, SharedRead<T>>;

export const NO_SHARED_READ: unique symbol = Symbol("no shared read answered");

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
export async function joinRead<T>(reads: SharedReads<T>, key: string, ageMs: number, waitMs = ageMs): Promise<T | typeof NO_SHARED_READ> {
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
export function shareRead<T>(reads: SharedReads<T>, key: string, read: Promise<T>): Promise<T> {
  const entry: SharedRead<T> = { at: Date.now(), read: read.finally(() => { if (reads.get(key) === entry) reads.delete(key); }) };
  reads.set(key, entry);
  return entry.read;
}

/**
 * A small file's kept value, another request's read of it, or this request's own, within `ms` in all. A shared read gets
 * half of `ms` from its start; then one waiting request reads again and the rest join that read, so a burst of pages does
 * not parse the file once per page. `kept` answers undefined when no value may be reused. `read` gets the time it has
 * left and answers null, never a throw, when it fails. Null when nothing answered in time.
 */
export async function readShared<T>(reads: SharedReads<T | null>, key: string, ms: number, kept: () => T | null | undefined, read: (timeoutMs: number) => Promise<T | null>): Promise<T | null> {
  const until = Date.now() + ms;
  for (;;) {
    const value = kept();
    if (value !== undefined) return value;
    const left = until - Date.now();
    if (left <= 0) return null;
    if (!reads.has(key)) return shareRead(reads, key, read(left));
    const joined = await joinRead(reads, key, ms / 2, left);
    if (joined !== NO_SHARED_READ) return joined;
  }
}
