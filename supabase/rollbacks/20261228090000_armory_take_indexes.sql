-- Undo of supabase/migrations/20261228090000_armory_take_indexes.sql. Run it only with the owner's OK, outside a
-- transaction, after the undo of 20261228090100.
drop index concurrently if exists public.armory_characters_details_due;
drop index concurrently if exists public.armory_characters_last_login;
