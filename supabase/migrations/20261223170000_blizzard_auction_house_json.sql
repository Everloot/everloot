-- One Blizzard auction house as one JSON value, so the page reads a house with one call.
--
-- NOT APPLIED. Applying this needs the maintainer's own yes. The page works without it: until the function exists it
-- reads the house through blizzard_auction_house_items, 1,000 rows at a time, as before.
--
-- PostgREST cuts a set of rows at 1,000, so the page called blizzard_auction_house_items again from the start for every
-- 1,000 rows. A single value is not cut. The rows are the same ones: the join on the house's two document times is that
-- of 20261127113600_blizzard_auction_house_read.sql, and it is served by either index on snapshot_at, the one from
-- 20261113120000_blizzard_auctions.sql or the one from 20261204120100_blizzard_auction_snapshot_index.sql.
--
-- Answer: {"documents":[{"kind":"items","at":"<time>","rows":[[item_id,min_unit,typical_unit,quantity,auctions],...]}]}.
-- The kind and time are written once per document, and a row is a plain list, to keep the answer small. A document
-- with no row, or older than 30 days, is left out; an unknown house has no documents.
--
-- Safe to apply twice: the function and its privileges are replaced.
set lock_timeout = '3s';

create or replace function public.blizzard_auction_house(p_region text, p_house_id smallint)
returns json
language sql stable security definer set search_path = '' set lock_timeout = '3s'
as $$
  select json_build_object('documents', coalesce(
    json_agg(json_build_object('kind', d.kind, 'at', d.at, 'rows', r.list) order by d.kind) filter (where r.list is not null),
    '[]'::json))
  from public.blizzard_auction_houses h
  cross join lateral (values ('items', h.items_at), ('commodities', h.commodities_at)) d(kind, at)
  cross join lateral (
    select json_agg(json_build_array(p.item_id, p.min_unit, p.typical_unit, p.quantity, p.auctions) order by p.item_id) as list
    from public.blizzard_auction_prices p
    where p.snapshot_at = d.at and p.kind = d.kind and p.region = h.region and p.house_id = h.house_id
  ) r
  where h.region = p_region and h.house_id = p_house_id
    and d.at >= now() - interval '30 days';
$$;
revoke all on function public.blizzard_auction_house(text, smallint) from public, anon, authenticated;
grant execute on function public.blizzard_auction_house(text, smallint) to service_role;

-- Rollback: drop function if exists public.blizzard_auction_house(text, smallint);
-- The page then reads the house through blizzard_auction_house_items again.
