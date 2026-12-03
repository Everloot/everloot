-- Include the already-public lifetime honorable-kill total in the server's guild roster read.
set lock_timeout = '3s';
begin;

drop function if exists public.armory_roster(text, text);
create function public.armory_roster(p_region text, p_slug text)
returns table (character_slug text, name text, surname text, level smallint, class_id smallint, race_id smallint, rank smallint, item_level numeric, gear_score numeric, stored boolean, last_login timestamptz, honorable_kills integer)
language sql stable security definer set search_path = '' set lock_timeout = '3s'
as $$
select m.character_slug,m.name,m.surname,m.level,m.class_id,m.race_id,m.rank,c.item_level,c.gear_score,c.slug is not null,c.last_login,
       case when c.guild_id = g.guild_id then c.honorable_kills end
from public.armory_members m
join public.armory_guilds g on g.region=m.region and g.slug=m.guild_slug
left join public.armory_characters c on c.region=m.region and c.slug=m.character_slug
where m.region=p_region and m.guild_slug=p_slug
  and not exists(select 1 from public.armory_hides h where h.region=m.region and h.slug=m.character_slug)
order by m.rank,m.name,m.surname;
$$;
revoke all on function public.armory_roster(text,text) from public,anon,authenticated;
grant execute on function public.armory_roster(text,text) to service_role;

commit;
