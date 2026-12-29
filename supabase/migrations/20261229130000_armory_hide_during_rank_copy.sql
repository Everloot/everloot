-- A hide during the daily rank copy is saved, and its leftover rows are removed right after the copy (#2353).
-- Production application requires the owner's explicit OK.
--
-- The copy saves one rank row for each character. The foreign key check of those rows holds every armory_characters
-- row of the region until the copy commits, so the row cannot be deleted before that. armory_hide waited for the lock,
-- gave up, and took the hide back with it.
--
-- 1. armory_hide saves the mark first. Every public read leaves a marked character out, so it is gone from the site as
--    soon as the hide is saved. It then deletes the stored rows. Rows another transaction holds are left for
--    armory_purge_hidden. A mark that cannot be saved is still an error for the player. So is a row in use once
--    armory_purge_hidden is gone (the undo ran while the hide waited), because nothing would delete it later.
-- 2. armory_purge_hidden deletes the rows that a hide had to leave. The refresh calls it right after the copy, also
--    when the copy failed, and the site's hourly cleanup calls it too. It never waits for a row: a row that is in use
--    is taken by a later call.
--
-- Both hold the mark until they commit. A hide that is taken back (its armory_hides row deleted) before the mark is
-- held keeps the character's rows; one that comes later waits.
--
-- Apply after 20261229120000_armory_rank_copy_time_limit.sql and before the code that calls armory_purge_hidden.
-- Safe to apply twice. Undo: supabase/rollbacks/20261229130000_armory_hide_during_rank_copy.sql.
begin;

create or replace function public.armory_hide(p_region text, p_slug text)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
begin
  -- Serialize hide with character, roster and queue writes, including concurrent crawlers.
  perform pg_advisory_xact_lock(71409120000);
  -- A mark that is there already is locked by the update, so it cannot be taken back during the deletes.
  insert into public.armory_hides as h (region,slug) values(p_region,p_slug)
    on conflict (region,slug) do update set hidden_at = h.hidden_at;
  insert into public.data_revisions as d (scope, revision, updated_at) values ('guild-directory', 1, now())
    on conflict (scope) do update set revision = d.revision + 1, updated_at = now();

  -- The mark is made. A short wait from here on, so a held row cannot use up the time of the call and cancel it.
  -- Only a lock is passed over; any other error still fails the hide.
  perform set_config('lock_timeout', '500ms', true);
  begin
    delete from public.armory_members where region=p_region and character_slug=p_slug;
    delete from public.armory_queue where region=p_region and kind='character' and slug=p_slug;
  exception when lock_not_available then -- left for armory_purge_hidden
    if to_regprocedure('public.armory_purge_hidden()') is null then raise; end if;
  end;
  begin
    delete from public.armory_characters where region=p_region and slug=p_slug; -- its ranks and links go with it
  exception when lock_not_available then -- left for armory_purge_hidden
    if to_regprocedure('public.armory_purge_hidden()') is null then raise; end if;
  end;
end;
$$;
revoke all on function public.armory_hide(text, text) from public, anon, authenticated;
grant execute on function public.armory_hide(text, text) to service_role;

-- Returns how many stored rows it deleted, without the ranks and links that go with a character.
create or replace function public.armory_purge_hidden()
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare
  leftover record;
  deleted integer;
  total integer := 0;
begin
  -- Each read locks the mark (h) with the row, and skips the row when its mark is being taken back.
  delete from public.armory_members m using (
    select k.region, k.guild_slug, k.character_slug
    from public.armory_hides h join public.armory_members k on k.region = h.region and k.character_slug = h.slug
    for update of k skip locked for key share of h skip locked
  ) s
  where m.region = s.region and m.guild_slug = s.guild_slug and m.character_slug = s.character_slug;
  get diagnostics deleted = row_count;
  total := total + deleted;

  delete from public.armory_queue q using (
    select k.region, k.slug
    from public.armory_hides h join public.armory_queue k on k.region = h.region and k.kind = 'character' and k.slug = h.slug
    for update of k skip locked for key share of h skip locked
  ) s
  where q.region = s.region and q.kind = 'character' and q.slug = s.slug;
  get diagnostics deleted = row_count;
  total := total + deleted;

  -- One at a time, so a rank or link row in use keeps back only its own character.
  for leftover in
    select c.region, c.slug
    from public.armory_hides h join public.armory_characters c on c.region = h.region and c.slug = h.slug
    for update of c skip locked for key share of h skip locked
  loop
    begin
      perform set_config('lock_timeout', '200ms', true);
      delete from public.armory_characters where region = leftover.region and slug = leftover.slug;
      total := total + 1;
    exception when lock_not_available then null; -- a later call takes it
    end;
  end loop;
  return total;
end;
$$;
revoke all on function public.armory_purge_hidden() from public, anon, authenticated;
grant execute on function public.armory_purge_hidden() to service_role;

notify pgrst, 'reload schema';

commit;
