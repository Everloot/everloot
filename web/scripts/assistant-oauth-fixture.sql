-- Apply only to a disposable local database after the Everloot migrations.
insert into public.users (id, name, email) values
  ('00000000-0000-4000-8000-00000000aa11', 'Ilyra', 'assistant-flow-a@users.everloot.invalid'),
  ('00000000-0000-4000-8000-00000000aa12', 'Sanna', 'assistant-flow-b@users.everloot.invalid');
insert into public.character_links
  (id, user_id, link_key, ruleset, realm_key, name_key, realm, name, race, class, faction, level, completion_ref) values
  ('30000000-0000-4000-8000-00000000aa11', '00000000-0000-4000-8000-00000000aa11', repeat('a',64),
    'forever', 'forever', 'ilyra', 'Forever', 'Ilyra', 'Gnome', 'MAGE', 'Alliance', 60, repeat('b',64)),
  ('30000000-0000-4000-8000-00000000aa12', '00000000-0000-4000-8000-00000000aa12', repeat('c',64),
    'forever', 'forever', 'sanna', 'Forever', 'Sanna', 'Gnome', 'MAGE', 'Alliance', 60, repeat('d',64));
insert into public.character_inventory_grants (link_id) values
  ('30000000-0000-4000-8000-00000000aa11'), ('30000000-0000-4000-8000-00000000aa12');
insert into public.character_inventory_locations (link_id, location, captured_at, items) values
  ('30000000-0000-4000-8000-00000000aa11', 'bags', now(), '[{"itemId":2589,"count":5},{"itemId":1,"count":6}]'),
  ('30000000-0000-4000-8000-00000000aa12', 'bags', now(), '[{"itemId":2589,"count":99}]');
