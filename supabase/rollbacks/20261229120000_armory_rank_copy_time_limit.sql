-- Undo of supabase/migrations/20261229120000_armory_rank_copy_time_limit.sql. Run it only with the owner's OK. The rank
-- copy gets the API's normal time limit back. Saved ranks stay. The code that waits longer keeps working.
-- Run it before the undo of 20261228090100, which drops one of these functions.
begin;

alter function public.armory_snapshot_ranks(text, date) reset statement_timeout;
alter function public.armory_snapshot_ranks(text) reset statement_timeout;

notify pgrst, 'reload schema';

commit;
