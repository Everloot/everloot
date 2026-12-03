-- A roster backlog must not block visitors' requests in either region.
begin;

select public.armory_upsert_characters('us','[
  {"slug":"ember-vale","character_id":9001,"name":"Ember","surname":"Vale","level":60,"ruleset_id":1,"ruleset":"PvP","race_id":8,"race":"Troll","class_id":9,"class":"Warlock","faction":"Horde","details":{"revision":1}},
  {"slug":"old-oak","character_id":9002,"name":"Old","surname":"Oak","level":30,"ruleset_id":1,"ruleset":"PvP","race_id":8,"race":"Troll","class_id":1,"class":"Warrior","faction":"Horde","details":{"revision":1}},
  {"slug":"nova-stone","character_id":9003,"name":"Nova","surname":"Stone","level":26,"ruleset_id":1,"ruleset":"PvP","race_id":8,"race":"Troll","class_id":9,"class":"Warlock","faction":"Horde","details":{"revision":1}}
]');
update public.armory_characters set checked_at=now()-interval '2 days' where region='us';
update public.armory_characters set checked_at=now()-interval '26 days' where slug='old-oak';
insert into public.armory_queue(region,kind,slug,source,added_at,next_at,tries) values
  ('us','character','roster-one','roster',now()-interval '5 days',now(),0),
  ('us','character','ember-vale','roster',now()-interval '4 days',now(),0),
  ('us','character','backoff-one','retry',now()-interval '4 days',now()+interval '1 day',3),
  ('us','character','existing-refresh','refresh',now()-interval '3 days',now(),0),
  ('eu','guild','spider-one','spider',now()-interval '4 days',now(),0),
  ('eu','guild','copper-owls','spider',now()-interval '2 days',now(),0);

do $$ begin
  if public.armory_refresh('us','ember-vale')<>'queued-already' then raise exception 'manual refresh duplicated a queued character'; end if;
  if not public.armory_enqueue('us','character','new-face','website') then raise exception 'character submission was refused'; end if;
  if (select array_agg(slug) from public.armory_take('us','character',4)) is distinct from array['old-oak','ember-vale','existing-refresh','new-face'] then
    raise exception 'manual requests blocked behind US discovery: %', (select array_agg(slug) from public.armory_take('us','character',4));
  end if;
  if not public.armory_enqueue('eu','guild','copper-owls','website') then raise exception 'the existing guild request was not promoted'; end if;
  if public.armory_enqueue('eu','guild','copper-owls','website') then raise exception 'a repeated guild request was accepted twice'; end if;
  if (select array_agg(slug) from public.armory_take('eu','guild',2)) is distinct from array['copper-owls','spider-one'] then raise exception 'manual guild request blocked behind EU discovery'; end if;
  if not public.armory_enqueue('us','character','backoff-one','website') then raise exception 'submission could not prioritize a deferred entry'; end if;
  if exists(select 1 from public.armory_take('us','character',100) where slug='backoff-one') then raise exception 'submission bypassed retry delay'; end if;
  if not exists(select 1 from public.armory_queue where slug='backoff-one' and tries=3 and next_at=now()+interval '1 day') then raise exception 'submission reset retry history'; end if;
  perform public.armory_hide('us','ember-vale');
  if public.armory_refresh('us','ember-vale')<>'unavailable' or exists(select 1 from public.armory_take('us','character',100) where slug='ember-vale') then raise exception 'hidden character was taken'; end if;
end $$;

select public.upsert_players_armory('forever',jsonb_build_array(jsonb_build_object(
  'name','Nova','surname','Stone','realm','US1 Realm 4 PvP','seen',current_date)));
do $$ begin
  if not exists(select 1 from public.armory_queue where region='us' and slug='nova-stone' and source='addon') then raise exception 'automatic addon refresh used manual priority'; end if;
end $$;
rollback;
