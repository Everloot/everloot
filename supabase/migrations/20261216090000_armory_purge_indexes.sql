-- armory_purge, step 1 of 2: an index for each purge filter that has none (#2005).
-- Production application requires the owner's explicit OK.
--
-- Why: production runs the 20261204120000 armory_purge, one transaction of mostly unindexed scans. Since 2026-12-13
-- it has gone past the API's statement timeout (SQLSTATE 57014) at the characters and queue addon_seen updates, the
-- member delete and the rank-snapshot cascade, and a timeout rolls the whole call back. On 2026-12-16 every purge
-- filter matched 0 rows: the run time is the scans. In the plain EXPLAIN of the live statements, the sequential scans
-- for the characters and queue addon_seen updates and the member delete are about 85% of the cost; the first two
-- indexes below and armory_members_fetched remove them. The other three replace a filtered or sequential read.
-- Missing in production (read 2026-12-15): addon_seen on armory_characters and armory_queue, fetched_at on
-- armory_members and armory_guilds, an index for given-up queue rows, and an index with captured_on first on
-- armory_rank_snapshots (it has only (region, slug, captured_on) and (region, captured_on)). armory_characters
-- already has fetched_at (armory_characters_directory_read) and details_oldest.
--
-- APPLY OUTSIDE A TRANSACTION, and before 20261216090100_armory_purge_batched.sql, which refuses to run until all six
-- indexes below are valid. CREATE INDEX CONCURRENTLY cannot run inside a transaction. With psql, which commits each
-- statement as it runs:
--
--     psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261216090000_armory_purge_indexes.sql
--
-- A tool that wraps a file in BEGIN/COMMIT (supabase db push, PGlite exec) fails at the first concurrent statement.
-- In that case run the statements below one at a time, in order, from a psql session or the SQL editor.
--
-- statement_timeout is cleared first so a role default cannot cancel a build halfway (psql -f keeps one session). A
-- cancelled build leaves an INVALID index that `if not exists` would skip on a re-run; the DO block at the end raises
-- unless every index is valid and ready. If one is INVALID, drop it concurrently and run its create again.
-- The builds do not block reads or writes. Depends only on migrations through 20261204120000.

set statement_timeout = 0;

create index concurrently if not exists armory_characters_addon_seen
  on public.armory_characters (addon_seen) where addon_seen is not null;
create index concurrently if not exists armory_queue_addon_seen
  on public.armory_queue (addon_seen) where addon_seen is not null;
create index concurrently if not exists armory_members_fetched
  on public.armory_members (fetched_at);
create index concurrently if not exists armory_guilds_fetched
  on public.armory_guilds (fetched_at);
create index concurrently if not exists armory_queue_given_up
  on public.armory_queue (added_at) where tries >= 3;
create index concurrently if not exists armory_rank_snapshots_day
  on public.armory_rank_snapshots (captured_on);

do $$
declare
  missing text;
begin
  select string_agg(name, ', ') into missing
  from unnest(array['armory_characters_addon_seen', 'armory_queue_addon_seen', 'armory_members_fetched',
    'armory_guilds_fetched', 'armory_queue_given_up', 'armory_rank_snapshots_day']) name
  where not exists (
    select 1 from pg_index i
    where i.indexrelid = to_regclass('public.' || name) and i.indisvalid and i.indisready
  );
  if missing is not null then
    raise exception 'armory purge indexes missing or not valid and ready: %; drop any INVALID one concurrently and retry its create', missing;
  end if;
end $$;

-- Rollback, also outside a transaction, after 20261216090100 is rolled back (the old purge does not need these):
-- drop index concurrently if exists public.armory_characters_addon_seen;
-- drop index concurrently if exists public.armory_queue_addon_seen;
-- drop index concurrently if exists public.armory_members_fetched;
-- drop index concurrently if exists public.armory_guilds_fetched;
-- drop index concurrently if exists public.armory_queue_given_up;
-- drop index concurrently if exists public.armory_rank_snapshots_day;
