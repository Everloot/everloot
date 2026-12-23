-- The snapshot-time index is the narrower one this read needs (equality on region, house_id, kind, snapshot_at), and
-- the 398 MB single-column btree it replaced is gone. Applies only once 20261204120100_blizzard_auction_snapshot_index.sql
-- has been applied outside a transaction, as that file says.
do $$
begin
  if not exists (
    select 1 from pg_index i
    where i.indrelid = 'public.blizzard_auction_prices'::regclass
      and i.indexrelid = to_regclass('public.blizzard_auction_prices_house_snapshot')
      and i.indisvalid
      and i.indisready
      and pg_get_indexdef(i.indexrelid) like '% USING btree (region, house_id, kind, snapshot_at)%'
  ) then raise exception 'house browse index missing'; end if;
  if to_regclass('public.blizzard_auction_prices_snapshot') is not null then
    raise exception 'the single-column snapshot btree is still there';
  end if;
end $$;
