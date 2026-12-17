-- Prompt 10: catalogue, designs and versions; tenancy and roles.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000004', 'engineer@a.test'),
  ('10000000-0000-0000-0000-000000000005', 'installer@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test'),
  ('90000000-0000-0000-0000-000000000001', 'admin@vserve.test');
update public.profiles set is_admin = true where id = '90000000-0000-0000-0000-000000000001';
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000004', 'engineer'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000005', 'installer'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.leads (id, company_id, full_name, location) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Rosa Santos', 'SRID=4326;POINT(121.0687 14.2716)');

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
create temp table d (id uuid);
grant all on d to authenticated;
\set specs '{"watts": 600, "width_m": 1.134, "height_m": 2.382, "voc_v": 52.6, "isc_a": 14.6, "vmp_v": 44.2, "imp_a": 13.6, "temp_coeff_pmax_pct": -0.29, "temp_coeff_voc_pct": -0.25, "max_system_voltage_v": 1500, "max_series_fuse_a": 25}'

-- Catalogue
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$
  insert into public.products (company_id, category, brand, model, specs) values ('aaaaaaaa-0000-0000-0000-000000000000', 'panel', 'Test', 'P-600', '{"watts": 600}')$q$),
  'products_specs', 'a panel needs complete specs');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', format($q$
  insert into public.products (id, company_id, category, brand, model, specs) values ('cccccccc-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'panel', 'Test', 'P-600', %L)$q$, :'specs')),
  'ok', 'an engineer adds a private panel');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', format($q$
  insert into public.products (category, brand, model, specs) values ('panel', 'Test', 'Platform 600', %L)$q$, :'specs')),
  'new row violates row-level security policy for table "products"', 'only VServe admins add platform items');
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001', format($q$
  insert into public.products (id, category, brand, model, specs) values ('cccccccc-0000-0000-0000-000000000002', 'panel', 'Test', 'Platform 600', %L)$q$, :'specs')),
  'ok', 'a VServe admin adds a platform panel');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', 'select string_agg(model, '','') from public.products'), 'Platform 600',
  'other companies see the platform catalogue, not A''s private items');

-- Designs
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000005',
  $q$select public.create_design('11111111-0000-0000-0000-000000000001', 'Option A')$q$),
  'only owner, admin, sales or engineer can design', 'installers cannot design');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001',
  $q$select public.create_design('11111111-0000-0000-0000-000000000001', 'Option A')$q$), 'lead not found', 'other companies cannot design A''s leads');
insert into d select pg_temp.val_as('10000000-0000-0000-0000-000000000004',
  $q$select public.create_design('11111111-0000-0000-0000-000000000001', 'Option A')$q$)::uuid;
select is((select round(origin_lat::numeric, 4) || ',' || round(origin_lng::numeric, 4) from public.designs), '14.2716,121.0687', 'the design starts at the lead''s pin');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  format($q$select public.autosave_design(%L, '{"roof_planes": [{"id": "p1"}]}')$q$, (select id from d))), 'ok', 'autosave');
select is((select draft -> 'roof_planes' -> 0 ->> 'id' from public.designs), 'p1', 'the draft is kept');
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000004',
  format($q$select public.save_design_version(%L, '{"panel_model_id": "cccccccc-0000-0000-0000-000000000001", "panels": [{"planeId": "p1"}], "panel_count": 99, "kwp": 99}')$q$, (select id from d))),
  '1', 'save makes version 1');
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000004',
  format($q$select public.save_design_version(%L, '{"panel_model_id": "cccccccc-0000-0000-0000-000000000002"}')$q$, (select id from d))),
  '2', 'and version 2, with a platform panel');
select is((select current_version from public.designs), 2, 'the design points at the latest version');
select is((select panel_count || '|' || kwp from public.design_versions where version = 1), '1|0.600', 'count and kWp come from the panels and the panel model');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001', format($q$
  insert into public.products (id, company_id, category, brand, model, specs) values ('cccccccc-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000000', 'panel', 'B', 'B-600', %L)$q$, :'specs')) || '|' ||
  pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  format($q$select public.save_design_version(%L, '{"panel_model_id": "cccccccc-0000-0000-0000-000000000003"}')$q$, (select id from d))),
  'ok|panel not in catalogue', 'another company''s private panel cannot be used');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$update public.design_versions set kwp = 99$q$),
  'permission denied for table design_versions', 'versions cannot be changed');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000005',
  format($q$select public.autosave_design(%L, '{}')$q$, (select id from d))), 'only owner, admin, sales or engineer can design', 'installers read only');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', 'select count(*) from public.designs') || '|' ||
  pg_temp.val_as('20000000-0000-0000-0000-000000000001', 'select count(*) from public.design_versions'), '0|0', 'other companies see no designs');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000005', $q$
  insert into public.design_settings (company_id, edge_setback_m) values ('aaaaaaaa-0000-0000-0000-000000000000', 0.5)$q$),
  'new row violates row-level security policy for table "design_settings"', 'only owner and admin set company design defaults');

select * from finish();
rollback;
