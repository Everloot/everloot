-- Replace the snapshot_at btree on blizzard_auction_prices with the narrower one the only snapshot_at reader needs.
--
-- Read first, not guessed. The readers are:
--   blizzard_auction_item(item_id)          - filters p.item_id, so the primary key serves it (51,653,723 scans);
--   blizzard_auction_item_history(item_id)  - filters p.item_id, so the primary key serves it;
--   blizzard_auction_house_items(region, house_id) - joins a house's two document times with equality on
--                                             (region, house_id, kind, snapshot_at), which needs a btree on those
--                                             columns, not BRIN. The query is not rewritten here.
-- The purge is a range delete on snapshot_at only (`snapshot_at < now() - 30 days`). No index on this table has
-- snapshot_at first and every other column unconstrained, so that delete now reads the 261 MB heap rather than the
-- index; it runs hourly and removes at most a day's slice, and the Actions job still calls it as a backup.
--
-- Before (2026-12-04, project uinmowrmyckklpbwzqhn): blizzard_auction_prices 2,826,166 rows, total 812 MB,
-- heap 261 MB, indexes 551 MB. blizzard_auction_prices_snapshot (snapshot_at) was 398 MB (417,153,024 bytes) with
-- 8,023 index scans and 0 tuple fetches: it also carried every rewrite of a day's row, because snapshot_at changes
-- on each document. The new key is four equality columns, so the same row is found without reading every other
-- house's rows of every stored day, and the two statements below never block writes.
--
-- APPLY OUTSIDE A TRANSACTION. CREATE INDEX CONCURRENTLY and DROP INDEX CONCURRENTLY cannot run inside one. With
-- psql, which commits each statement as it runs:
--
--     psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261204120100_blizzard_auction_snapshot_index.sql
--
-- A tool that wraps a file in BEGIN/COMMIT (supabase db push, PGlite exec) fails at the first statement. In that
-- case run the two statements below one at a time, in order, from a psql session or the SQL editor. Check the second
-- statement's DROP only after the first reports success: a failed concurrent build leaves an INVALID index behind
-- that `if not exists` would otherwise keep; drop it first and run the create again.
--
-- After the swap, an ordinary VACUUM (not FULL) is optional: the heap keeps the room the old entries used until
-- autovacuum or that pass reuses it.

create index concurrently if not exists blizzard_auction_prices_house_snapshot
  on public.blizzard_auction_prices (region, house_id, kind, snapshot_at);

drop index concurrently if exists public.blizzard_auction_prices_snapshot;

-- Rollback, also outside a transaction, in this order:
-- create index concurrently if not exists blizzard_auction_prices_snapshot
--   on public.blizzard_auction_prices (snapshot_at);
-- drop index concurrently if exists public.blizzard_auction_prices_house_snapshot;
