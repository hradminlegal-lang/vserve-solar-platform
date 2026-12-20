-- Prompt 12 part 3: sign-off by a PRC REE with their own licence; signed versions are immutable.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000004', 'engineer@a.test'),
  ('10000000-0000-0000-0000-000000000006', 'rme@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test');
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (id, company_id, profile_id, role) values
  ('e0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('e0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000004', 'engineer'),
  ('e0000000-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000006', 'engineer'),
  ('e0000000-0000-0000-0000-000000000009', 'bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.company_licences (id, company_id, full_name, licence_type, licence_no, expiry, member_id) values
  ('f0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'Ana Reyes', 'PRC REE', 'REE-12345', current_date + 365, 'e0000000-0000-0000-0000-000000000004'),
  ('f0000000-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-000000000000', 'Ben Cruz', 'PRC RME', 'RME-555', current_date + 365, 'e0000000-0000-0000-0000-000000000006'),
  ('f0000000-0000-0000-0000-000000000007', 'aaaaaaaa-0000-0000-0000-000000000000', 'Old Licence', 'PRC REE', 'REE-0001', current_date - 1, 'e0000000-0000-0000-0000-000000000006');
insert into public.leads (id, company_id, full_name) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Rosa Santos');
insert into public.designs (id, company_id, lead_id, name) values
  ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'A');
insert into public.design_versions (design_id, company_id, version, panel_count) values
  ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 1, 9);
update public.designs set current_version = 1;

create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute stmt; exception when others then m := sqlerrm; end;
  execute 'reset role';
  return m;
end $$;
create function pg_temp.err(stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  begin execute stmt; exception when others then m := sqlerrm; end;
  return m;
end $$;

select is(pg_temp.err($q$insert into public.company_licences (company_id, full_name, licence_type, licence_no, member_id)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'X Y', 'PRC REE', 'REE-9', 'e0000000-0000-0000-0000-000000000009')$q$),
  'licence holder must be on the team', 'a licence cannot point to another company''s member');

select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  $q$select public.sign_off_design('dddddddd-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004')$q$),
  'mark the design ready for quote first', 'a draft cannot be signed');
update public.designs set status = 'ready';
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$select public.sign_off_design('dddddddd-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004')$q$),
  'only a PRC REE on the team can sign off, with their own licence', 'nobody signs with someone else''s licence');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000006',
  $q$select public.sign_off_design('dddddddd-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000006')$q$),
  'only a PRC REE on the team can sign off, with their own licence', 'an RME cannot sign off');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000006',
  $q$select public.sign_off_design('dddddddd-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000007')$q$),
  'licence has no valid expiry date', 'an expired licence cannot sign');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001',
  $q$select public.sign_off_design('dddddddd-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004')$q$),
  'design not found', 'other companies cannot sign');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  $q$select public.sign_off_design('dddddddd-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004')$q$),
  'ok', 'the REE signs with their own licence');
select is((select status || '/' || v.prc_no || '/' || (v.signed_off_by = '10000000-0000-0000-0000-000000000004')::text
  from public.designs d join public.design_versions v on v.design_id = d.id),
  'signed_off/REE-12345/true', 'the version records who signed and the PRC number');

-- Immutable
select is(pg_temp.err($q$update public.design_versions set panel_count = 1$q$), 'signed-off versions cannot change',
  'nobody can change a signed version, not even the service role');
select is(pg_temp.err($q$delete from public.design_versions$q$), 'signed-off versions cannot change',
  'or delete it while the design exists');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  $q$select public.save_design_version('dddddddd-0000-0000-0000-000000000001', '{"panels": []}')$q$),
  'ok', 'saving again makes a new version…');
select is((select status || '/' || current_version || '/' || (select count(*) from public.design_versions where signed_off_at is not null)
  from public.designs), 'draft/2/1', '…as a draft, and the signed one stays');

select * from finish();
rollback;
