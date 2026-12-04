set lock_timeout = '3s';
begin;

alter table public.guild_profiles add column if not exists banner_preset text not null default 'guild-colors'
  check (banner_preset in ('guild-colors','molten-core','scarlet-monastery'));

create or replace function public.save_guild_banner(p_user_id uuid,p_region text,p_slug text,p_preset text)
returns text language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare access jsonb; used integer;
begin
  perform pg_advisory_xact_lock(71409120000);
  access := public.guild_profile_access(p_user_id,p_region,p_slug);
  if not coalesce((access->>'owner')::boolean or (access->>'editor')::boolean,false) then return 'forbidden'; end if;
  if p_preset is null or p_preset not in ('guild-colors','molten-core','scarlet-monastery') then return 'invalid'; end if;
  insert into public.intake_quota_buckets(bucket,count,reset_at) values('guild-save:' || p_user_id::text,1,now()+interval '1 hour')
    on conflict(bucket) do update set count=case when intake_quota_buckets.reset_at<=now() then 1 else intake_quota_buckets.count+1 end,
      reset_at=case when intake_quota_buckets.reset_at<=now() then now()+interval '1 hour' else intake_quota_buckets.reset_at end
    returning count into used;
  if used>30 then return 'limited'; end if;
  update public.guild_profiles set banner_preset=p_preset,updated_at=now(),updated_by=p_user_id where region=p_region and slug=p_slug;
  return 'saved';
end $$;
revoke all on function public.save_guild_banner(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.save_guild_banner(uuid,text,text,text) to service_role;

commit;
