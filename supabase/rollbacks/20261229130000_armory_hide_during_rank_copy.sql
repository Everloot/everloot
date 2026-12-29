-- Undo of supabase/migrations/20261229130000_armory_hide_during_rank_copy.sql. Run it only with the owner's OK, and not
-- while a rank copy runs. A hide during a copy can fail again after this. Hides that are saved stay saved.
-- Undo the code that calls armory_purge_hidden first: without the function the refresh only warns, and the hourly
-- cleanup reports it as not there. Run this before the undo of 20261229120000.
begin;

-- The lock armory_hide takes first, held until the commit: no hide can leave rows after the check below. A hide that
-- waits here goes on afterwards and fails if a row is in use, because it finds armory_purge_hidden gone.
select pg_advisory_xact_lock(71409120000);

-- Take the leftover rows first, because nothing else removes them once the function is gone. Stop if one is in use.
do $$ begin
  if to_regprocedure('public.armory_purge_hidden()') is not null then perform public.armory_purge_hidden(); end if;
  if exists (select 1 from public.armory_hides h join public.armory_characters c on c.region = h.region and c.slug = h.slug)
    or exists (select 1 from public.armory_hides h join public.armory_members m on m.region = h.region and m.character_slug = h.slug)
    or exists (select 1 from public.armory_hides h join public.armory_queue q on q.region = h.region and q.kind = 'character' and q.slug = h.slug) then
    raise exception 'rows of a hidden character are in use, run this again later';
  end if;
end $$;

-- As in 20261203160000_guild_directory_revision.sql.
create or replace function public.armory_hide(p_region text, p_slug text)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
begin
  -- Serialize hide with character, roster and queue writes, including concurrent crawlers.
  perform pg_advisory_xact_lock(71409120000);
  insert into public.armory_hides(region,slug) values(p_region,p_slug) on conflict do nothing;
  delete from public.armory_characters where region=p_region and slug=p_slug;
  delete from public.armory_members where region=p_region and character_slug=p_slug;
  delete from public.armory_queue where region=p_region and kind='character' and slug=p_slug;
  insert into public.data_revisions as d (scope, revision, updated_at) values ('guild-directory', 1, now())
    on conflict (scope) do update set revision = d.revision + 1, updated_at = now();
end;
$$;
revoke all on function public.armory_hide(text, text) from public, anon, authenticated;
grant execute on function public.armory_hide(text, text) to service_role;

drop function if exists public.armory_purge_hidden();

notify pgrst, 'reload schema';

commit;
