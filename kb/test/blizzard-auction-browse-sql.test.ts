import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("Blizzard browse, history and stored-time readers preserve snapshots, retention and privileges", async () => {
  const db = new PGlite();
  const read = (path: string) => readFileSync(new URL(`../../supabase/${path}`, import.meta.url), "utf8");
  try {
    await db.exec("create role anon; create role authenticated; create role service_role; create role backup_exporter;");
    await db.exec(read("migrations/20261113120000_blizzard_auctions.sql"));
    await db.exec(read("tests/blizzard_auctions.sql"));
    for (let i = 0; i < 2; i++) await db.exec(read("migrations/20261115160000_blizzard_auction_browse.sql"));
    for (let i = 0; i < 2; i++) await db.exec(read("migrations/20261127113600_blizzard_auction_house_read.sql"));
    for (let i = 0; i < 2; i++) await db.exec(read("migrations/20261223170000_blizzard_auction_house_json.sql"));
    // Both index states: first the snapshot_at btree of 20261113120000, then the narrower (region, house_id, kind,
    // snapshot_at) one of 20261204120100, a separate change that may or may not be applied where this runs. That file
    // uses CONCURRENTLY, which PGlite cannot run because it executes a script inside a transaction, so the throwaway
    // database gets the same two statements without it.
    await db.exec(read("tests/blizzard_auction_browse.sql"));
    await db.exec(`create index if not exists blizzard_auction_prices_house_snapshot
      on public.blizzard_auction_prices (region, house_id, kind, snapshot_at);
    drop index if exists public.blizzard_auction_prices_snapshot;`);
    await db.exec(read("tests/blizzard_auction_snapshot_index.sql"));
    await db.exec(read("tests/blizzard_auction_browse.sql"));
    for (let i = 0; i < 2; i++) await db.exec(read("migrations/20261116230000_blizzard_auction_stamps.sql"));
    await db.exec(read("tests/blizzard_auction_stamps.sql"));
    expect((await db.query("select count(*)::int as n from public.blizzard_auction_prices")).rows).toEqual([{ n: 0 }]);
    // The migration's rollback leaves the paged read working.
    await db.exec("drop function if exists public.blizzard_auction_house(text, smallint)");
    expect((await db.query("select * from public.blizzard_auction_house_items('us', 110::smallint)")).rows).toEqual([]);
  } finally { await db.close(); }
}, 30_000);
