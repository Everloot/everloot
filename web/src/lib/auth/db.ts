import { Pool } from "pg";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { supabaseCa } from "./supabase-ca";

// Better Auth 1.7 asks a custom store for one atomic check-and-count per request.
export type RateLimitStore = {
  /** `remaining`: how many more this key may make in its window; a store that does not say leaves it out. */
  consume(key: string, rule: { window: number; max: number }): Promise<{ allowed: boolean; retryAfter: number | null; remaining?: number }>;
};

/** Adds to counts whose keys name their own period, all in one statement, and returns each new count in the order asked. */
export type UsageCounter = {
  add(entries: { key: string; amount: number }[]): Promise<number[]>;
};

let pool: Pool | undefined;

// pg lays these URL parameters over the `ssl` option, so any of them could swap the pinned CA or turn
// verification off. `host` would send the connection somewhere other than the hostname checked below.
// AUTH_DATABASE_URL must not carry them.
const REFUSED_PARAMS = new Set(["sslmode", "sslcert", "sslkey", "sslrootcert", "ssl", "uselibpqcompat", "sslnegotiation", "host"]);

// Never chained to the cause: a URL parse error holds the whole URL, password included.
const notConfigured = () => new Error("Authentication storage is not configured");
const logPoolError = (error: Error & { code?: string }) => console.error("Authentication storage connection failed", error.code ?? "no code");

// Created on first use, never at import: the Next build imports route modules.
export function authPool(): Pool {
  if (process.env.EVERLOOT_PLATFORM === "cloudflare") throw notConfigured();
  if (pool) return pool;
  const url = process.env.AUTH_DATABASE_URL?.trim();
  if (!url) throw notConfigured();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw notConfigured();
  }
  if ([...parsed.searchParams.keys()].some((name) => REFUSED_PARAMS.has(name.toLowerCase()))) throw notConfigured();
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  pool = new Pool({
    connectionString: url, max: 3, ssl: local ? undefined : { ca: supabaseCa },
    // Fail fast, so /api/auth/me answers 503 instead of hanging.
    connectionTimeoutMillis: 5_000, query_timeout: 10_000,
  });
  // An idle client's error is emitted on the pool; unheard, it would crash the instance.
  // Only the Postgres error code is logged: the message can carry the host.
  pool.on("error", logPoolError);
  return pool;
}

/** A Worker socket belongs to the operation that opened it. Hyperdrive keeps the origin pool;
 * this short-lived pool handles Better Auth's transactions and is closed before the operation returns. */
export async function withAuthDatabase<T>(run: (pool: Pool) => Promise<T>): Promise<T> {
  if (process.env.EVERLOOT_PLATFORM !== "cloudflare") return run(authPool());
  let binding: unknown;
  try {
    const env = getCloudflareContext().env;
    binding = "AUTH_DB_HYPERDRIVE" in env ? env.AUTH_DB_HYPERDRIVE : undefined;
  } catch { throw notConfigured(); }
  if (!binding || typeof binding !== "object" || !("connectionString" in binding) || typeof binding.connectionString !== "string") throw notConfigured();
  const requestPool = new Pool({
    connectionString: binding.connectionString, max: 1,
    connectionTimeoutMillis: 5_000, query_timeout: 10_000,
  });
  requestPool.on("error", logPoolError);
  try { return await run(requestPool); }
  finally { await requestPool.end(); }
}

const PRUNE_AFTER_MS = 60 * 60 * 1000;
const DAILY_PRUNE_AFTER_MS = 25 * 60 * 60 * 1000;

// One statement, so concurrent requests cannot both pass a stale read. `last_request` holds the
// start of the current window in ms: an expired window restarts at 1, otherwise the count grows.
// About one call in a hundred also deletes rows whose window started over an hour ago, or over
// a day ago for a key that counts over a day (named `daily:...`, the free chat model's).
export function pgRateLimitStore(pool: Pool, random: () => number = Math.random): RateLimitStore {
  return {
    async consume(key, { window, max }) {
      const now = Date.now();
      const windowMs = window * 1000;
      const { rows } = await pool.query<{ count: number; last_request: string }>(
        `insert into public.auth_rate_limit as r (key, count, last_request) values ($1, 1, $2::bigint)
         on conflict (key) do update set
           count = case when r.last_request <= $2::bigint - $3::bigint then 1 else r.count + 1 end,
           last_request = case when r.last_request <= $2::bigint - $3::bigint then $2::bigint else r.last_request end
         returning count, last_request`,
        [key, now, windowMs],
      );
      if (random() < 0.01) {
        await pool.query(
          "delete from public.auth_rate_limit where last_request < $1 and (key not like 'daily:%' or last_request < $2)",
          [now - PRUNE_AFTER_MS, now - DAILY_PRUNE_AFTER_MS],
        );
      }
      const { count, last_request } = rows[0];
      if (count <= max) return { allowed: true, retryAfter: null, remaining: max - count };
      return { allowed: false, retryAfter: Math.ceil((Number(last_request) + windowMs - now) / 1000) };
    },
  };
}

// For limits shared by the whole site. The key carries the period (a UTC day, a minute), so a new period is a new
// row and nothing has to restart; the rate-limit store above prunes the old rows. A negative amount gives back
// what was reserved and not used. Rows go in by key order, so two concurrent calls lock them in the same order.
export function pgUsageCounter(pool: Pool): UsageCounter {
  return {
    async add(entries) {
      const { rows } = await pool.query<{ key: string; count: number }>(
        `with e as (select * from unnest($1::text[], $2::int[]) as e(key, amount))
         insert into public.auth_rate_limit as r (key, count, last_request)
         select e.key, greatest(0, e.amount), $3::bigint from e order by e.key
         on conflict (key) do update set count = greatest(0, r.count + (select e.amount from e where e.key = excluded.key))
         returning key, count`,
        [entries.map((e) => e.key), entries.map((e) => e.amount), Date.now()],
      );
      const counts = new Map(rows.map((r) => [r.key, r.count]));
      return entries.map((e) => counts.get(e.key) ?? 0);
    },
  };
}
