-- Prompt 11: energy cache, design site lookup and energy saved with versions.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000004', 'engineer@a.test'),
  ('10000000-0000-0000-0000-000000000005', 'installer@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test');
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000004', 'engineer'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000005', 'installer'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.leads (id, company_id, full_name, location) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Rosa Santos', 'SRID=4326;POINT(121.0687 14.2716)'),
  ('11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'No Pin', null);
insert into public.designs (id, company_id, lead_id, name, origin_lat, origin_lng) values
  ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'A', 14.2716, 121.0687),
  ('dddddddd-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000002', 'B', null, null);
insert into public.energy_cache (key, source, request, profile) values ('pvwatts:v1:x', 'pvwatts', '{}', '{"annualKwhPerKwp": 1300}');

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

-- Cache: Edge Function only
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', 'select * from public.energy_cache'),
  'permission denied for table energy_cache', 'signed-in users cannot read the cache');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  $q$insert into public.energy_cache (key, source, request, profile) values ('k', 'pvgis', '{}', '{}')$q$),
  'permission denied for table energy_cache', 'or write it');
select ok((select relrowsecurity from pg_class where oid = 'public.energy_cache'::regclass), 'the cache has RLS on');
select is(pg_temp.err_as('00000000-0000-0000-0000-000000000000', 'select public.design_energy_site(''dddddddd-0000-0000-0000-000000000001'')'),
  'design not found', 'strangers get nothing');

-- Site lookup
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000004',
  $q$select lat || ',' || lng || ',' || losses_pct from public.design_energy_site('dddddddd-0000-0000-0000-000000000001')$q$),
  '14.2716,121.0687,14.0', 'an engineer gets the location and default 14% losses');
insert into public.design_settings (company_id, system_losses_pct) values ('aaaaaaaa-0000-0000-0000-000000000000', 12.5);
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000004',
  $q$select losses_pct::text from public.design_energy_site('dddddddd-0000-0000-0000-000000000001')$q$),
  '12.5', 'the company''s losses setting is used');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000005',
  $q$select public.design_energy_site('dddddddd-0000-0000-0000-000000000001')$q$),
  'only owner, admin, sales or engineer can design', 'installers cannot simulate');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001',
  $q$select public.design_energy_site('dddddddd-0000-0000-0000-000000000001')$q$),
  'design not found', 'other companies cannot simulate A''s design');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  $q$select public.design_energy_site('dddddddd-0000-0000-0000-000000000002')$q$),
  'design has no location', 'a design needs a location');

-- Energy saved with the version, not the draft
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000004',
  $q$select public.save_design_version('dddddddd-0000-0000-0000-000000000001',
    '{"panels": [], "energy": {"annualKwh": 5000}, "shading": {"planes": []}, "data_sources": {"energy": "pvwatts"}}')$q$),
  '1', 'save with energy');
select is((select energy ->> 'annualKwh' || '/' || (shading ? 'planes')::text || '/' || (data_sources ->> 'energy') from public.design_versions
  where design_id = 'dddddddd-0000-0000-0000-000000000001'), '5000/true/pvwatts', 'energy, shading and sources are on the version');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  $q$select public.save_design_version('dddddddd-0000-0000-0000-000000000001', '{"energy": [1]}')$q$),
  'energy must be a small object', 'energy must be an object');

select * from finish();
rollback;
