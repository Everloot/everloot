-- armory_purge, step 2 of 2: a bounded amount of work per call (#2005).
-- Production application requires the owner's explicit OK.
--
-- Why: see 20261216090000_armory_purge_indexes.sql. Even with an index per filter, one unbounded call has to work
-- through the whole backlog inside the API's statement timeout, and a timeout rolls everything back.
--
-- Change: public.armory_purge_batch(p_limit) applies the live purge rules unchanged (same 30-day and 7-day windows,
-- same section keys, same count once drained), in bounded steps. Each picker below selects at most p_limit rows by
-- primary key through the step 1 indexes, locks them (FOR UPDATE SKIP LOCKED) and rechecks them, so a row the crawler
-- refreshes while the purge runs is left alone, and a row another session holds is skipped and picked by a later call.
-- A stale parent goes in one statement together with every row that cascades from it, as in 12/04, so a parent the
-- crawler refreshes between two calls never loses a row it still keeps:
--   - a stale character with its rank snapshots and its armory_links row;
--   - a stale guild with its members, its guild_profiles row and that profile's guild_editors.
-- Those cascade rows are locked first (SKIP LOCKED); a parent with any of them held by another session is left for a
-- later call, so the cascade never waits on a lock. The parents (and a stale guild's profile) are locked in one
-- statement and their cascade rows read in the next, so no row can join a locked parent unseen. Rows that expire on their own (snapshots past 7 days, members
-- past 30 days) are still removed in their own bounded steps, whatever their parent.
-- Cascade budget: parents are taken in key order while each parent plus its cascade rows stay within p_limit. The
-- first parent always goes, so a parent larger than p_limit (a big guild roster) is removed alone in its own call.
-- The count is the 12/04 count: expired rank snapshots, characters, guilds and given-up queue rows. A stale
-- character's expired snapshots are counted when they are deleted, as the 12/04 trim counted them before the cascade.
-- Per call, with p_limit = n: at most 2n character updates (3n where 20261207184000 is applied), n queue updates,
-- n queue deletes, n expired snapshots and n expired members on their own, and for each parent table n parent plus
-- cascade rows, or one parent with all of its rows when that one is larger than n. Repeated calls drain the
-- backlog; the hourly caller already repeats.
--
-- Section retention follows the schema the function runs on:
--   - without index armory_owner_details_oldest (the live schema, 20261204120000): the eight 12/04 section keys,
--     exactly as 12/04 does; activeQuests, mounts and ownerProgressChecked stay;
--   - with it (20261207184000 applied): the 12/07 rules, ten keys, and ownerProgressChecked goes with an expired
--     activeQuests or mounts section.
-- The schema is read on every call (to_regclass), and the two rule sets are separate pickers, never one OR filter.
-- Release note: if 20261207184000 is ever applied by hand after this file, it replaces armory_purge with its
-- unbatched version. Re-run this file right after it to restore the batched purge with all 10 keys.
-- public.armory_purge() keeps its signature and grants and calls armory_purge_batch(2000). To try another size,
-- call armory_purge_batch(n) directly; to change the hourly size, replace only the one-line armory_purge() below.
-- Release note: if the hourly purge still fails with SQLSTATE 57014 (statement timeout) after this is applied, change
-- that one line to armory_purge_batch(500). A call that always times out never makes progress.
--
-- Apply after step 1, as one transaction, so the check below stops the whole file:
--
--     psql "$SUPABASE_DB_URL" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/20261216090100_armory_purge_batched.sql
--
-- The DO block raises unless all six step 1 indexes are valid; with -1, nothing below it then runs.
-- Step 1 cannot be pasted into the Supabase SQL editor as one script: it runs a multi-statement script as one
-- transaction, where CONCURRENTLY fails. Use psql -f, or run its statements one at a time.
-- The function replacements take a brief lock (lock_timeout 3s); a re-run is safe.
-- Rollback: apply public.armory_purge() from 20261204120000_armory_rank_snapshot_retention.sql again (or from
-- 20261207184000_owner_armory_identity.sql where that is applied), then
-- drop function public.armory_purge_batch(integer). Then, if wanted, the step 1 rollback.
-- kb/test/armory-purge-sql.test.ts explains every "select ... limit p_limit" picker line below; keep each on one line.
set lock_timeout = '3s';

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
    raise exception 'apply 20261216090000_armory_purge_indexes.sql first; missing or not valid: %', missing;
  end if;
end $$;

create or replace function public.armory_purge_batch(p_limit integer)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare
  n integer := 0; removed integer;
  v_cutoff text := to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_day date := (now() at time zone 'UTC')::date-7;
  -- 20261207184000 adds this index together with its owner-section retention.
  v_owner boolean := to_regclass('public.armory_owner_details_oldest') is not null;
  v_keys text[] := array['statistics','talents','professions','avatar','achievements','reputations','quests','playHistory'];
  -- Parents (and guild profiles) locked by one statement, for the next statement to size and delete.
  v_regions text[]; v_slugs text[]; v_profile_regions text[]; v_profile_slugs text[];
begin
  if p_limit is null or p_limit < 1 then raise exception 'armory_purge_batch: p_limit must be at least 1'; end if;
  -- The parent deletes below rely on each statement taking a new snapshot, which only READ COMMITTED does.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'armory_purge_batch: run it at READ COMMITTED, not %', current_setting('transaction_isolation');
  end if;
  if v_owner then v_keys := v_keys || array['activeQuests','mounts']; end if;
  update public.armory_characters c set addon_seen=null from (
    select region,slug from public.armory_characters where addon_seen<current_date-30 limit p_limit for update skip locked
  ) s where c.region=s.region and c.slug=s.slug and c.addon_seen<current_date-30;
  update public.armory_queue q set addon_seen=null from (
    select region,kind,slug from public.armory_queue where addon_seen<current_date-30 limit p_limit for update skip locked
  ) s where q.region=s.region and q.kind=s.kind and q.slug=s.slug and q.addon_seen<current_date-30;
  -- Optional sections have independent capture dates; refreshing the base profile must not extend them.
  -- The keys are read from the locked row, so a section the crawler just refreshed is kept. details_oldest covers
  -- the eight base keys and the owner index the other two, so each picked row loses a section and is not picked again.
  -- A stale character (fetched_at past 30 days) is skipped here: the stale delete below removes it whole, so
  -- rewriting its details first would be wasted work, and the drained end state is the same.
  update public.armory_characters c set details = c.details
      - array(select e.key from jsonb_each(c.details) e where e.key=any(v_keys) and e.value->>'asOf'<v_cutoff)
      - case when v_owner and least(c.details #>> '{activeQuests,asOf}', c.details #>> '{mounts,asOf}')<v_cutoff
          then array['ownerProgressChecked'] else array[]::text[] end
    from (
    select region,slug from public.armory_characters where details_oldest<v_cutoff and fetched_at>=now()-interval '30 days' limit p_limit for update skip locked
  ) s where c.region=s.region and c.slug=s.slug and c.details_oldest<v_cutoff;
  if v_owner then
    update public.armory_characters c set details = c.details
        - array(select e.key from jsonb_each(c.details) e where e.key=any(v_keys) and e.value->>'asOf'<v_cutoff)
        - array['ownerProgressChecked']
      from (
      select region,slug from public.armory_characters where least(details #>> '{activeQuests,asOf}', details #>> '{mounts,asOf}')<v_cutoff and fetched_at>=now()-interval '30 days' limit p_limit for update skip locked
    ) s where c.region=s.region and c.slug=s.slug
      and least(c.details #>> '{activeQuests,asOf}', c.details #>> '{mounts,asOf}')<v_cutoff;
  end if;
  -- armory_rank_history reads 7 days; armory_snapshot_ranks trims the same window when it captures. This holds the
  -- cap when the crawl, or a region's capture, stops. One delete for both regions: captured_on is the same UTC day.
  delete from public.armory_rank_snapshots r using (
    select region,slug,captured_on from public.armory_rank_snapshots where captured_on<v_day limit p_limit for update skip locked
  ) s where r.region=s.region and r.slug=s.slug and r.captured_on=s.captured_on and r.captured_on<v_day;
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_members m using (
    select region,guild_slug,character_slug from public.armory_members where fetched_at<now()-interval '30 days' limit p_limit for update skip locked
  ) s where m.region=s.region and m.guild_slug=s.guild_slug and m.character_slug=s.character_slug
    and m.fetched_at<now()-interval '30 days';
  -- A stale character goes in one statement with every row that cascades from it (rank snapshots, its armory_links
  -- row), as in 12/04: a child is never removed ahead of its parent, so a parent the crawler refreshes between two
  -- calls keeps all of its rows. Budget: parents in key order while parent plus cascade rows stay within p_limit; the
  -- first parent always goes, so one larger than p_limit is removed alone in its call. Every cascade row is locked
  -- first (SKIP LOCKED); a parent with any row held by another session waits for a later call, so the cascade never
  -- waits on a lock. Expired snapshots count, as the 12/04 trim counted them before its character delete.
  -- Lock order: the parents are locked in a statement of their own, and their rows are read, sized and locked in the
  -- next one, which takes a new snapshot. A row inserted under a locked parent waits for its foreign-key lock on that
  -- parent until this call commits, so the second snapshot sees every row the cascade will reach. Read in one
  -- statement, a row committed after the snapshot and before the parent lock would be missed by the counts and
  -- reached by the cascade, which could then wait on it. A locked parent that does not fit this call stays locked
  -- until the call commits and is not changed.
  select coalesce(array_agg(p.region order by p.region,p.slug),'{}'),coalesce(array_agg(p.slug order by p.region,p.slug),'{}')
    into v_regions,v_slugs from (
    select region,slug from public.armory_characters where fetched_at<now()-interval '30 days' limit p_limit for update skip locked
  ) p;
  with p as materialized (
    select u.region,u.slug from unnest(v_regions,v_slugs) u(region,slug)
  ), sized as (
    select p.region,p.slug,row_number() over w rn,sum(1
      +(select count(*) from public.armory_rank_snapshots r where r.region=p.region and r.slug=p.slug)
      +(select count(*) from public.armory_links a where a.region=p.region and a.slug=p.slug)) over w used
    from p window w as (order by p.region,p.slug)
  ), fit as materialized (
    select region,slug from sized where used<=p_limit or rn=1
  ), snaps as materialized (
    select r.region,r.slug,r.captured_on from public.armory_rank_snapshots r join fit f on r.region=f.region and r.slug=f.slug for update of r skip locked
  ), links as materialized (
    select a.region,a.slug from public.armory_links a join fit f on a.region=f.region and a.slug=f.slug for update of a skip locked
  ), ready as (
    select f.region,f.slug,(select count(*) from snaps s where s.region=f.region and s.slug=f.slug and s.captured_on<v_day) expired
    from fit f
    where (select count(*) from snaps s where s.region=f.region and s.slug=f.slug)
        = (select count(*) from public.armory_rank_snapshots r where r.region=f.region and r.slug=f.slug)
      and (select count(*) from links l where l.region=f.region and l.slug=f.slug)
        = (select count(*) from public.armory_links a where a.region=f.region and a.slug=f.slug)
  ), gone as (
    delete from public.armory_characters c using ready
    where c.region=ready.region and c.slug=ready.slug and c.fetched_at<now()-interval '30 days'
    returning ready.expired
  ) select coalesce(sum(1+expired),0) into removed from gone;
  n:=n+removed;
  -- A stale guild the same way, with its members, its guild_profiles row and that profile's guild_editors; members
  -- are never counted. Editors hang from the profile, not the guild, so the first statement locks each picked guild's
  -- profile too (SKIP LOCKED): a new editor then waits for its foreign-key lock on that profile until this call
  -- commits. A guild whose profile the first statement did not lock (held by another session, or committed after its
  -- snapshot) waits for a later call.
  with p as materialized (
    select region,slug from public.armory_guilds where fetched_at<now()-interval '30 days' limit p_limit for update skip locked
  ), lp as materialized (
    select g.region,g.slug from public.guild_profiles g join p on g.region=p.region and g.slug=p.slug for update of g skip locked
  ) select array(select region from p order by region,slug),array(select slug from p order by region,slug),
      array(select region from lp order by region,slug),array(select slug from lp order by region,slug)
    into v_regions,v_slugs,v_profile_regions,v_profile_slugs;
  with p as materialized (
    select u.region,u.slug from unnest(v_regions,v_slugs) u(region,slug)
  ), sized as (
    select p.region,p.slug,row_number() over w rn,sum(1
      +(select count(*) from public.armory_members m where m.region=p.region and m.guild_slug=p.slug)
      +(select count(*) from public.guild_profiles g where g.region=p.region and g.slug=p.slug)
      +(select count(*) from public.guild_editors e where e.region=p.region and e.slug=p.slug)) over w used
    from p window w as (order by p.region,p.slug)
  ), fit as materialized (
    select region,slug from sized where used<=p_limit or rn=1
  ), members as materialized (
    select m.region,m.guild_slug from public.armory_members m join fit f on m.region=f.region and m.guild_slug=f.slug for update of m skip locked
  ), editors as materialized (
    select e.region,e.slug from public.guild_editors e join fit f on e.region=f.region and e.slug=f.slug for update of e skip locked
  ), ready as (
    select f.region,f.slug from fit f
    where (select count(*) from members m where m.region=f.region and m.guild_slug=f.slug)
        = (select count(*) from public.armory_members m where m.region=f.region and m.guild_slug=f.slug)
      and (select count(*) from unnest(v_profile_regions,v_profile_slugs) g(region,slug) where g.region=f.region and g.slug=f.slug)
        = (select count(*) from public.guild_profiles g where g.region=f.region and g.slug=f.slug)
      and (select count(*) from editors e where e.region=f.region and e.slug=f.slug)
        = (select count(*) from public.guild_editors e where e.region=f.region and e.slug=f.slug)
  ) delete from public.armory_guilds g using ready
    where g.region=ready.region and g.slug=ready.slug and g.fetched_at<now()-interval '30 days';
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_queue q using (
    select region,kind,slug from public.armory_queue where tries>=3 and added_at<now()-interval '90 days' limit p_limit for update skip locked
  ) s where q.region=s.region and q.kind=s.kind and q.slug=s.slug and q.tries>=3 and q.added_at<now()-interval '90 days';
  get diagnostics removed = row_count;
  return n+removed;
end;
$$;
revoke all on function public.armory_purge_batch(integer) from public, anon, authenticated;
grant execute on function public.armory_purge_batch(integer) to service_role;

create or replace function public.armory_purge()
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
begin
  return public.armory_purge_batch(2000);
end;
$$;
revoke all on function public.armory_purge() from public, anon, authenticated;
grant execute on function public.armory_purge() to service_role;

notify pgrst, 'reload schema';
