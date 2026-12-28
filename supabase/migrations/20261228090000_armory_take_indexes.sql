-- armory_take, step 1 of 2: an index for each "due" filter that has none (#2281).
-- Production application requires the owner's explicit OK.
--
-- Why: armory_take reads every stored character of a region to find the few that are due. Four of its reasons already
-- have an index (last check, claimed link, addon sighting, leaderboard place). The two below did not: a section that
-- must be read again, and a recent login.
--
-- APPLY OUTSIDE A TRANSACTION, and before 20261228090100_armory_rank_day_and_light_take.sql, which refuses to run until
-- both indexes are valid. CREATE INDEX CONCURRENTLY cannot run inside a transaction. With psql:
--
--     psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261228090000_armory_take_indexes.sql
--
-- The builds do not block reads or writes. A cancelled build leaves an INVALID index that `if not exists` would skip;
-- the DO block raises then. Drop that index concurrently and run this file again.
-- Undo: supabase/rollbacks/20261228090000_armory_take_indexes.sql.

set statement_timeout = 0;

create index concurrently if not exists armory_characters_details_due
  on public.armory_characters (region, checked_at) where details_revision is distinct from '1' or details_retry;
create index concurrently if not exists armory_characters_last_login
  on public.armory_characters (region, last_login);

do $$
declare
  missing text;
begin
  select string_agg(name, ', ') into missing
  from unnest(array['armory_characters_details_due', 'armory_characters_last_login']) name
  where not exists (
    select 1 from pg_index i
    where i.indexrelid = to_regclass('public.' || name) and i.indisvalid and i.indisready
  );
  if missing is not null then
    raise exception 'armory take indexes missing or not valid and ready: %; drop any INVALID one concurrently and retry its create', missing;
  end if;
end $$;
