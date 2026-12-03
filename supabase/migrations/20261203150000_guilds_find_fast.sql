-- "Find a guild" on /guilds, faster. Two reads change; nothing new is stored, read or published.
--
-- 1. armory_guild_directory (both the six- and seven-argument forms): a search by the start of a guild name picks its
--    guilds first and counts only their characters. Before, every call grouped all of armory_characters by guild and
--    only then applied the name prefix, so a search for two letters cost as much as the whole list. Now a search reads
--    the guilds whose lower(name) is like the prefix (the armory_guilds_name index, text_pattern_ops), then the
--    characters of those guilds only (the covering armory_characters_guild_directory index). A read without a prefix
--    runs the earlier query unchanged: it lists nearly every guild, so it has to count every character anyway. Each
--    branch is its own statement in plpgsql, so each gets its own plan. Rows, order, hide rules, the total and the
--    limits are the same as before. The six-argument form now answers as the seven-argument one with no minimum.
-- 2. guild_member_counts: how many characters were seen in each of up to 50 guilds, in one call, by the rules of
--    guild_members (20261025120000_guilds.sql), with its 500-row cap. The guild ladder on /guilds asked guild_members
--    once per row on the page (20 calls) only to count them.
--
-- Apply after 20261126110000_armory_honest_ranks.sql (merged, not yet applied when this was written): apply that one,
-- read it back, then this one. Both replace the seven-argument directory, so applying 20261126110000 after this one
-- would put the slower body back. This one stops with an error, changing nothing, when 20261126110000 is not applied
-- yet. The owner applies both; the site never applies a migration. Safe to apply twice.
-- Until this is applied the site reads as before: the ladder falls back to one guild_members call per row.
set lock_timeout = '3s';

do $$
begin
  if to_regclass('public.armory_guilds') is null or to_regclass('public.guild_suppressions') is null
    or to_regclass('public.armory_characters_guild_directory') is null or to_regclass('public.armory_guilds_name') is null then
    raise exception 'Apply 20261117170000_armory_guild_directory.sql first';
  end if;
  -- 20261126110000 replaces the seven-argument directory too; applied after this file, it would put the slow body back.
  if to_regprocedure('public.armory_guild_directory(text,text,smallint,text,integer,integer,integer)') is null
    or not exists(select 1 from pg_proc where oid = to_regprocedure('public.armory_rank(text,text)')
      and pg_get_function_result(oid) like '%tied integer%') then
    raise exception 'Apply 20261126110000_armory_honest_ranks.sql first, read it back, then apply 20261203150000_guilds_find_fast.sql';
  end if;
end $$;

begin;

create or replace function public.armory_guild_directory(p_prefix text, p_region text, p_ruleset_id smallint, p_sort text, p_limit integer, p_offset integer, p_min_read integer)
returns table (region text, slug text, name text, faction text, ruleset_id smallint, ruleset text, member_count integer,
  members_read integer, average_item_level numeric, level_60 integer, fetched_at timestamptz, total integer)
language plpgsql stable security definer set search_path = '' set lock_timeout = '3s'
as $$
#variable_conflict use_column
begin
  if p_prefix is null then
    -- Every guild of the region and ruleset: the query 20261126110000 has, with its prefix test left out.
    return query
    with read as (
      select c.region,c.guild_slug,count(*)::integer as members_read,round(avg(c.item_level),1) as average_item_level,
        (count(*) filter (where c.level=60))::integer as level_60,max(c.fetched_at) as newest
      from public.armory_characters c
      where c.guild_slug is not null and (p_region is null or c.region=p_region)
        and not exists(select 1 from public.armory_hides h where h.region=c.region and h.slug=c.slug)
      group by c.region,c.guild_slug
    ), listed as (
      select g.region,g.slug,g.name,g.faction,g.ruleset_id,g.ruleset,g.member_count,coalesce(r.members_read,0) as members_read,
        r.average_item_level,coalesce(r.level_60,0) as level_60,greatest(g.fetched_at,r.newest) as fetched_at
      from public.armory_guilds g left join read r on r.region=g.region and r.guild_slug=g.slug
      where (p_region is null or g.region=p_region) and (p_ruleset_id is null or g.ruleset_id=p_ruleset_id)
        and g.name<>'DELETED'
        and (p_min_read is null or coalesce(r.members_read,0)>=p_min_read)
        and not exists(select 1 from public.guild_suppressions s
          where s.guild_key=lower(g.name) and s.realm_key ~ ('(^| )' || g.region || '[0-9]*( |$)'))
    )
    select l.region,l.slug,l.name,l.faction,l.ruleset_id,l.ruleset,l.member_count,l.members_read,l.average_item_level,l.level_60,
      l.fetched_at,(count(*) over())::integer
    from listed l
    order by case p_sort when 'item_level' then l.average_item_level when 'level_60' then l.level_60 else l.members_read end desc nulls last,
      l.members_read desc,l.name,l.region,l.slug
    limit least(greatest(coalesce(p_limit,50),0),100) offset greatest(coalesce(p_offset,0),0);
    return;
  end if;
  -- A prefix is a literal of 2 characters or more, as before; anything else finds nothing.
  if char_length(p_prefix)<2 or p_prefix !~ '^[^%_\\]+$' then return; end if;
  -- The same like as before, on lower(name), the indexed expression. EXECUTE plans with the pattern's value, so the
  -- index serves it as a range (a parameter in a cached plan would not). The pattern is passed as a parameter, never
  -- spliced into the text, and holds no wildcard or escape (refused above), so it matches exactly the names that start
  -- with the prefix, whatever characters follow.
  return query execute $q$
  with guilds as (
    select g.region,g.slug,g.name,g.faction,g.ruleset_id,g.ruleset,g.member_count,g.fetched_at
    from public.armory_guilds g
    where lower(g.name) like $1
      and ($2::text is null or g.region=$2) and ($3::smallint is null or g.ruleset_id=$3) and g.name<>'DELETED'
      and not exists(select 1 from public.guild_suppressions s
        where s.guild_key=lower(g.name) and s.realm_key ~ ('(^| )' || g.region || '[0-9]*( |$)'))
  ), read as (
    -- Only these guilds' characters; a hidden character is in no count.
    select c.region,c.guild_slug,count(*)::integer as members_read,round(avg(c.item_level),1) as average_item_level,
      (count(*) filter (where c.level=60))::integer as level_60,max(c.fetched_at) as newest
    from guilds g join public.armory_characters c on c.region=g.region and c.guild_slug=g.slug
    where not exists(select 1 from public.armory_hides h where h.region=c.region and h.slug=c.slug)
    group by c.region,c.guild_slug
  ), listed as (
    select g.region,g.slug,g.name,g.faction,g.ruleset_id,g.ruleset,g.member_count,coalesce(r.members_read,0) as members_read,
      r.average_item_level,coalesce(r.level_60,0) as level_60,greatest(g.fetched_at,r.newest) as fetched_at
    from guilds g left join read r on r.region=g.region and r.guild_slug=g.slug
    where $7::integer is null or coalesce(r.members_read,0)>=$7
  )
  select l.region,l.slug,l.name,l.faction,l.ruleset_id,l.ruleset,l.member_count,l.members_read,l.average_item_level,l.level_60,
    l.fetched_at,(count(*) over())::integer
  from listed l
  order by case $4::text when 'item_level' then l.average_item_level when 'level_60' then l.level_60 else l.members_read end desc nulls last,
    l.members_read desc,l.name,l.region,l.slug
  limit least(greatest(coalesce($5::integer,50),0),100) offset greatest(coalesce($6::integer,0),0)
  $q$ using lower(p_prefix) || '%', p_region, p_ruleset_id, p_sort, p_limit, p_offset, p_min_read;
end;
$$;
revoke all on function public.armory_guild_directory(text, text, smallint, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.armory_guild_directory(text, text, smallint, text, integer, integer, integer) to service_role;

-- The six-argument form, kept for callers that do not pass a minimum: the same answer, one body.
create or replace function public.armory_guild_directory(p_prefix text, p_region text, p_ruleset_id smallint, p_sort text, p_limit integer, p_offset integer)
returns table (region text, slug text, name text, faction text, ruleset_id smallint, ruleset text, member_count integer,
  members_read integer, average_item_level numeric, level_60 integer, fetched_at timestamptz, total integer)
language sql stable security definer set search_path = '' set lock_timeout = '3s'
as $$
select * from public.armory_guild_directory(p_prefix,p_region,p_ruleset_id,p_sort,p_limit,p_offset,null::integer);
$$;
revoke all on function public.armory_guild_directory(text, text, smallint, text, integer, integer) from public, anon, authenticated;
grant execute on function public.armory_guild_directory(text, text, smallint, text, integer, integer) to service_role;

-- How many characters were seen in each guild asked for, by guild_members' rules (visible rows only, a hidden guild
-- counts 0) and its 500-row cap. p_guilds is a JSON array of {"realm","guild"}; the first 50 are read. Each guild
-- asked for comes back once, with the realm and guild as given, in the order asked.
create or replace function public.guild_member_counts(p_ruleset text, p_guilds jsonb)
returns table (realm text, guild text, members integer)
language sql stable security definer set search_path = '' set lock_timeout = '3s'
as $$
  select w.realm, w.guild, (
    select least(count(*), 500)::integer
    from public.players p
    where p.ruleset = p_ruleset and p.realm_key = public.link_realm_key(w.realm) and lower(p.guild) = lower(btrim(w.guild))
      and not exists (select 1 from public.character_suppressions s where public.link_realm_key(s.realm) = p.realm_key and s.character = p.name_key)
      and not exists (select 1 from public.guild_suppressions g where g.realm_key = p.realm_key and g.guild_key = lower(p.guild))
  )
  from jsonb_array_elements(case when jsonb_typeof(p_guilds) = 'array' then p_guilds else '[]'::jsonb end) with ordinality as x(e, n)
  cross join lateral (select x.e->>'realm' as realm, x.e->>'guild' as guild) w
  where x.n <= 50 and w.realm is not null and w.guild is not null
  order by x.n;
$$;
revoke all on function public.guild_member_counts(text, jsonb) from public, anon, authenticated;
grant execute on function public.guild_member_counts(text, jsonb) to service_role;

commit;

notify pgrst, 'reload schema';
reset lock_timeout;

-- Readback (every row t):
--   select to_regprocedure('public.guild_member_counts(text,jsonb)') is not null as ok;
--   select pg_get_functiondef('public.armory_guild_directory(text,text,smallint,text,integer,integer,integer)'::regprocedure) like '%lower(g.name) like $1%' as ok;
--   select pg_get_functiondef('public.armory_guild_directory(text,text,smallint,text,integer,integer)'::regprocedure) like '%null::integer%' as ok;
--   select has_function_privilege('service_role','public.guild_member_counts(text,jsonb)','EXECUTE')
--     and not has_function_privilege('anon','public.guild_member_counts(text,jsonb)','EXECUTE')
--     and has_function_privilege('service_role','public.armory_guild_directory(text,text,smallint,text,integer,integer)','EXECUTE')
--     and not has_function_privilege('anon','public.armory_guild_directory(text,text,smallint,text,integer,integer,integer)','EXECUTE') as ok;
--   select count(*)>=0 as ok from public.armory_guild_directory('ab',null,null,'members',10,0);
--   select coalesce(min(members_read),5)>=5 as ok from public.armory_guild_directory(null,null,null,'item_level',10,0,5);
-- Rollback: run 20261126110000_armory_honest_ranks.sql's armory_guild_directory block and
--   20261118120000_armory_disbanded_guilds.sql's six-argument armory_guild_directory again, then
--   drop function if exists public.guild_member_counts(text, jsonb); notify pgrst, 'reload schema';
