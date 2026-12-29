-- A longer time limit for the daily rank copy, and for nothing else (#2353).
-- Production application requires the owner's explicit OK.
--
-- armory_snapshot_ranks ranks every stored character of a region and saves one row for each, in one transaction. Each
-- row is checked against armory_characters by the foreign key, which also removes a character's ranks with the
-- character, so it stays. A copy can need more time than the API allows one call by default. It is then stopped, and
-- the day has no ranks.
--
-- The limit is a setting of the function. PostgREST 12.2 and later applies it to the call before it runs, in place of
-- the role's limit. Any other caller (psql, another function) keeps its own limit: Postgres does not restart the
-- clock of a statement that already runs. The refresh waits a little longer than this (RANK_COPY in
-- kb/src/armory/store.ts), so the database answers first.
--
-- Only the setting changes. What is ranked and saved, the transaction and the grants stay as they are.
-- Apply after 20261228090100_armory_rank_day_and_light_take.sql, and again if that file is ever applied again: it
-- replaces both functions and their settings. Apply before the code that waits longer is released.
-- Safe to apply twice. Undo: supabase/rollbacks/20261229120000_armory_rank_copy_time_limit.sql.
begin;

alter function public.armory_snapshot_ranks(text, date) set statement_timeout = '45s';
alter function public.armory_snapshot_ranks(text) set statement_timeout = '45s';

-- The API reads function settings with its schema.
notify pgrst, 'reload schema';

commit;
