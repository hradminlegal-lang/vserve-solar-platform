-- Prompt 12 part 2: company parts rules and the parts list on versions.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000004', 'engineer@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test');
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000004', 'engineer'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.leads (id, company_id, full_name) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Rosa Santos');
insert into public.designs (id, company_id, lead_id, name) values
  ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'A');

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

select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001', $q$
  insert into public.bom_rules (company_id, item, category, basis, qty_per, roof_type, unit)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'Mid clamp', 'mounting', 'per_panel', 2, 'metal', 'pc')$q$),
  'ok', 'the owner adds a parts rule');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$
  insert into public.bom_rules (company_id, item, category, basis, qty_per, unit)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'Rail', 'mounting', 'per_panel', 1, 'pc')$q$),
  'new row violates row-level security policy for table "bom_rules"', 'engineers read rules but do not change them');
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000004', 'select count(*) from public.bom_rules'), '1',
  'engineers see the company''s rules');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', 'select count(*) from public.bom_rules'), '0',
  'other companies see none');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001', $q$
  insert into public.bom_rules (company_id, item, category, basis, qty_per, unit)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'X', 'mounting', 'per_panel', 1, 'pc')$q$),
  'new row violates row-level security policy for table "bom_rules"', 'or add to them');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001',
  'update public.bom_rules set qty_per = 99'), 'ok', 'an update from another company…');
select is((select qty_per::text from public.bom_rules), '2.000', '…changes nothing');
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000001', $q$
  insert into public.bom_rules (company_id, item, category, basis, qty_per, unit)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'X', 'mounting', 'per_cloud', 1, 'pc')$q$),
  'bom_rules_basis_check', 'only known bases');

select is(pg_temp.val_as('10000000-0000-0000-0000-000000000004', $q$select public.save_design_version('dddddddd-0000-0000-0000-000000000001',
  '{"panels": [], "bom": [{"key": "rule:1", "qty": 18}]}')$q$), '1', 'save with a parts list');
select is((select bom -> 0 ->> 'qty' from public.design_versions) || '/' || (select (draft ? 'bom')::text from public.designs),
  '18/false', 'the parts list is on the version, not the draft');

select * from finish();
rollback;
