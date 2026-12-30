-- player_reports: take away the direct table rights anon and authenticated never needed.
--
-- 20261206120000_player_reports.sql keeps the table behind three SECURITY DEFINER functions that only service_role
-- may run (submit_player_report, unfiled_player_reports, mark_player_report_filed). The site route and the filing job
-- use those functions and nothing else. The schema's default privileges still gave anon and authenticated ALL on the
-- table when it was created (production, read-only check 2026-12-19). Row level security with no policies blocks
-- their SELECT, INSERT, UPDATE and DELETE, but not TRUNCATE, which row level security does not cover; REFERENCES and
-- TRIGGER are not needed either. Revoking everything from both roles changes nothing the app does.
--
-- Unchanged: service_role (the functions' callers), backup_exporter (20261218130000_remaining_tables_backup_grant.sql),
-- the functions and their EXECUTE grants, row level security, and every row. Safe to apply twice.
--
-- Rollback (by hand; restores the rights as they were):
--   grant all on table public.player_reports to anon, authenticated;
revoke all on table public.player_reports from anon, authenticated;

-- Readback after apply (both rows f):
--   select r, has_table_privilege(r, 'public.player_reports',
--     'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as any_right
--   from unnest(array['anon', 'authenticated']) r;
