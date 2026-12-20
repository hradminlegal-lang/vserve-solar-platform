-- Prompt 12 part 1: inverter and battery specs, electrical data on versions, ready for quote.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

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
insert into public.leads (id, company_id, full_name) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Rosa Santos');
insert into public.designs (id, company_id, lead_id, name) values
  ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'A');
insert into public.products (id, company_id, category, brand, model, specs) values
  ('cccccccc-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'panel', 'T', 'P600',
   '{"watts": 600, "width_m": 1.134, "height_m": 2.382, "voc_v": 52.6, "isc_a": 14.6, "vmp_v": 44.2, "imp_a": 13.6, "temp_coeff_pmax_pct": -0.29, "temp_coeff_voc_pct": -0.25, "max_system_voltage_v": 1500, "max_series_fuse_a": 25}'),
  ('cccccccc-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000000', 'inverter', 'T', 'B-only',
   '{"type": "grid_tied", "ac_kw": 5, "phases": 1, "ac_voltage_v": 230, "max_dc_v": 600, "mppt_count": 2, "mppt_low_v": 90, "mppt_high_v": 550, "max_isc_per_mppt_a": 20, "strings_per_mppt": 1}');

create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute stmt; exception when others then m := sqlerrm; end;
  execute 'reset role';
  return m;
end $$;
\set inv '{"type": "grid_tied", "ac_kw": 5, "phases": 1, "ac_voltage_v": 230, "max_dc_v": 600, "mppt_count": 2, "mppt_low_v": 90, "mppt_high_v": 550, "max_isc_per_mppt_a": 20, "strings_per_mppt": 1}'

-- Catalogue
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$
  insert into public.products (company_id, category, brand, model, specs) values ('aaaaaaaa-0000-0000-0000-000000000000', 'inverter', 'T', 'X', '{"ac_kw": 5}')$q$),
  'products_specs', 'an inverter needs complete specs');
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$
  insert into public.products (company_id, category, brand, model, specs) values ('aaaaaaaa-0000-0000-0000-000000000000', 'inverter', 'T', 'X',
  '{"type": "grid_tied", "ac_kw": 5, "phases": 1, "ac_voltage_v": 230, "max_dc_v": 500, "mppt_count": 2, "mppt_low_v": 90, "mppt_high_v": 550, "max_isc_per_mppt_a": 20, "strings_per_mppt": 1}')$q$),
  'products_specs', 'the MPPT range must sit inside the max DC voltage');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', format($q$
  insert into public.products (id, company_id, category, brand, model, specs) values ('cccccccc-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'inverter', 'T', 'I5', %L)$q$, :'inv')),
  'ok', 'an engineer adds an inverter');
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$
  insert into public.products (company_id, category, brand, model, specs) values ('aaaaaaaa-0000-0000-0000-000000000000', 'battery', 'T', 'B', '{"usable_kwh": 10}')$q$),
  'products_specs', 'a battery needs complete specs');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$
  insert into public.products (id, company_id, category, brand, model, specs) values ('cccccccc-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'battery', 'T', 'B10',
  '{"usable_kwh": 10, "nominal_v": 51.2, "max_discharge_kw": 5}')$q$), 'ok', 'and a battery');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000005', format($q$
  insert into public.products (company_id, category, brand, model, specs) values ('aaaaaaaa-0000-0000-0000-000000000000', 'inverter', 'T', 'I6', %L)$q$, :'inv')),
  'new row violates row-level security policy for table "products"', 'installers cannot add equipment');

-- Save with electrical data
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$select public.save_design_version('dddddddd-0000-0000-0000-000000000001',
  '{"panel_model_id": "cccccccc-0000-0000-0000-000000000001", "panels": [{}], "inverters": [{"product_id": "cccccccc-0000-0000-0000-000000000002"}]}')$q$),
  'inverter not in catalogue', 'another company''s inverter cannot be used');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$select public.save_design_version('dddddddd-0000-0000-0000-000000000001',
  '{"panels": [{}], "overrides": [{"key": "ratio_clipping", "reason": "ok"}]}')$q$),
  'each override needs a reason of at least 10 characters', 'an override needs a real reason');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$select public.save_design_version('dddddddd-0000-0000-0000-000000000001',
  '{"panel_model_id": "cccccccc-0000-0000-0000-000000000001", "panels": [{}],
    "inverters": [{"product_id": "cccccccc-0000-0000-0000-000000000003"}], "battery": {"product_id": "cccccccc-0000-0000-0000-000000000004"},
    "warnings": [{"key": "ratio_clipping"}, {"key": "battery_needs_hybrid"}],
    "overrides": [{"key": "ratio_clipping", "reason": "Customer wants a small inverter for now."}]}')$q$),
  'ok', 'save with inverter, battery, warnings and an override');

-- Ready for quote
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$select public.mark_design_ready('dddddddd-0000-0000-0000-000000000001')$q$),
  'fix or override every warning first', 'a warning without an override blocks Ready');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$select public.save_design_version('dddddddd-0000-0000-0000-000000000001',
  '{"panel_model_id": "cccccccc-0000-0000-0000-000000000001", "panels": [{}],
    "inverters": [{"product_id": "cccccccc-0000-0000-0000-000000000003"}],
    "warnings": [{"key": "ratio_clipping"}],
    "overrides": [{"key": "ratio_clipping", "reason": "Customer wants a small inverter for now."}]}')$q$), 'ok', 'version 2 with every warning overridden');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000005', $q$select public.mark_design_ready('dddddddd-0000-0000-0000-000000000001')$q$),
  'only owner, admin, sales or engineer can design', 'installers cannot mark Ready');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$select public.mark_design_ready('dddddddd-0000-0000-0000-000000000001')$q$),
  'ok', 'now it can be marked Ready');
select is((select status || '/' || (draft ? 'inverters')::text from public.designs), 'ready/false', 'Ready, and the draft keeps no computed data');

select * from finish();
rollback;
