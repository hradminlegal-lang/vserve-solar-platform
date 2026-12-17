-- Prompt 09: site surveys, last write wins per field, photos once, required items.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000004', 'engineer@a.test'),
  ('10000000-0000-0000-0000-000000000005', 'installer@a.test'),
  ('10000000-0000-0000-0000-000000000006', 'viewer@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test');
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000004', 'engineer'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000005', 'installer'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000006', 'viewer'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.leads (id, company_id, full_name) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Rosa Santos');

create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute stmt; exception when others then m := sqlerrm; end;
  execute 'reset role';
  return m;
end $$;
create function pg_temp.val_as(uid uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute q into v;
  execute 'reset role';
  return v;
end $$;
create function pg_temp.save(uid uuid, changes text) returns text language sql as $$
  select pg_temp.err_as(uid, format('select public.save_survey(%L, %L)', '11111111-0000-0000-0000-000000000001', changes));
$$;
create function pg_temp.vals() returns jsonb language sql as $$
  select "values" from public.site_surveys where lead_id = '11111111-0000-0000-0000-000000000001';
$$;

-- Who
select is(pg_temp.save('10000000-0000-0000-0000-000000000006', '{}'), 'viewers cannot edit surveys', 'viewers cannot survey');
select is(pg_temp.save('20000000-0000-0000-0000-000000000001', '{}'), 'lead not found', 'other companies cannot survey A''s leads');
select is(pg_temp.save('10000000-0000-0000-0000-000000000004',
  '{"roof_material": {"v": "metal", "at": "2026-12-01T01:00:00Z"}, "hacker": {"v": 1, "at": "2026-12-01T01:00:00Z"}}'), 'ok', 'an engineer saves');
select is(pg_temp.vals(), '{"roof_material": "metal"}'::jsonb, 'unknown fields are dropped');

-- Last write wins per field
select is(pg_temp.save('10000000-0000-0000-0000-000000000005',
  '{"roof_material": {"v": "tile", "at": "2026-12-01T00:30:00Z"}, "roof_access": {"v": "ladder at the back", "at": "2026-12-01T00:30:00Z"}}'), 'ok',
  'an installer''s older offline edit arrives later');
select is(pg_temp.vals(), '{"roof_material": "metal", "roof_access": "ladder at the back"}'::jsonb,
  'the newer roof material stays; the new field is added');
select is(pg_temp.save('10000000-0000-0000-0000-000000000005',
  '{"roof_material": {"v": "tile", "at": "2026-12-01T02:00:00Z"}}') || '|' || (pg_temp.vals() ->> 'roof_material'), 'ok|tile', 'a newer edit replaces it');
select is(pg_temp.save('10000000-0000-0000-0000-000000000004',
  '{"roof_access": {"v": null, "at": "2026-12-01T03:00:00Z"}}') || '|' || (pg_temp.vals() ? 'roof_access')::text, 'ok|false', 'a newer clear removes a value');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  $q$update public.site_surveys set status = 'complete'$q$), 'permission denied for table site_surveys', 'nobody writes the table directly');

-- Photos
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000005', $q$
  select public.add_survey_photo('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'roof', 120000, now());
  select public.add_survey_photo('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'roof', 120000, now())$q$),
  'ok', 'a retried photo upload is fine');
select is((select count(*) from public.survey_photos), 1::bigint, '...and is saved once');
select is((select path from public.survey_photos),
  'aaaaaaaa-0000-0000-0000-000000000000/surveys/11111111-0000-0000-0000-000000000001/22222222-0000-0000-0000-000000000001.jpg', 'in the company''s survey folder');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', 'select count(*) from public.survey_photos'), '0', 'other companies do not see the photos');

-- Complete
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  $q$select public.complete_survey('11111111-0000-0000-0000-000000000001')$q$),
  '^survey incomplete: roof_condition,roof_access,.*photo:main_breaker,photo:meter$', 'Complete lists what is missing');
select is(pg_temp.save('10000000-0000-0000-0000-000000000004', $j${
  "roof_condition": {"v": "good", "at": "2026-12-01T04:00:00Z"}, "roof_access": {"v": "ladder", "at": "2026-12-01T04:00:00Z"},
  "roof_length_m": {"v": 8.5, "at": "2026-12-01T04:00:00Z"}, "roof_width_m": {"v": 6, "at": "2026-12-01T04:00:00Z"},
  "main_panel_rating_a": {"v": 60, "at": "2026-12-01T04:00:00Z"}, "main_panel_free_slots": {"v": 2, "at": "2026-12-01T04:00:00Z"},
  "meter_type": {"v": "digital", "at": "2026-12-01T04:00:00Z"}, "inverter_location": {"v": "garage wall", "at": "2026-12-01T04:00:00Z"},
  "cable_route_m": {"v": 14, "at": "2026-12-01T04:00:00Z"}}$j$) || '|' || pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$
  select public.add_survey_photo('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', 'main_breaker', 90000, now());
  select public.add_survey_photo('22222222-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000001', 'meter', 90000, now());
  select public.complete_survey('11111111-0000-0000-0000-000000000001')$q$), 'ok|ok', 'with every core item, Complete works');
select is((select status || '|' || (completed_by = '10000000-0000-0000-0000-000000000004')::text from public.site_surveys), 'complete|true', 'and records who completed it');

select * from finish();
rollback;
