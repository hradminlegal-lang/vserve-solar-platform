-- Prompt 04 part 3: document storage rules, admin review, level changes, daily expiry job,
-- public company data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

-- ------------------------------------------------------------------ fixtures
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000003', 'sales@a.test'),
  ('10000000-0000-0000-0000-000000000006', 'viewer@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test'),
  ('90000000-0000-0000-0000-000000000001', 'staff@vserve.test');
update public.profiles set is_admin = true where id = '90000000-0000-0000-0000-000000000001';

insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000006', 'viewer'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.company_licences (company_id, full_name, licence_type, licence_no, expiry) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Engr. Maria Cruz', 'PRC REE', '0045678', current_date + 400),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Jose Reyes', 'PRC RME', '0099999', current_date - 1);

create function pg_temp.as_user(uid uuid, stmt text) returns int language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  begin
    execute 'set local role authenticated';
    execute stmt;
    get diagnostics n = row_count;
    execute 'reset role';
  exception when insufficient_privilege then
    n := -1;
  end;
  execute 'reset role';
  return n;
end $$;
create function pg_temp.count_as(uid uuid, q text) returns bigint language plpgsql as $$
declare n bigint;
begin
  if uid is null then
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
  execute q into n;
  execute 'reset role';
  return n;
end $$;
-- Runs a statement as a user and returns the error message, or 'ok'.
create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute stmt;
  exception when others then
    m := sqlerrm;
  end;
  execute 'reset role';
  return m;
end $$;

-- ------------------------------------------------------------------ storage: documents
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000001',
  $q$insert into storage.objects (bucket_id, name) values ('company-docs', 'aaaaaaaa-0000-0000-0000-000000000000/permit.pdf')$q$),
  1, 'owner uploads into their company folder');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000003',
  $q$insert into storage.objects (bucket_id, name) values ('company-docs', 'aaaaaaaa-0000-0000-0000-000000000000/s.pdf')$q$),
  -1, 'sales cannot upload documents');
select is(pg_temp.as_user('20000000-0000-0000-0000-000000000001',
  $q$insert into storage.objects (bucket_id, name) values ('company-docs', 'aaaaaaaa-0000-0000-0000-000000000000/fake.pdf')$q$),
  -1, 'another company cannot upload into A');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000001',
  $q$insert into storage.objects (bucket_id, name) values ('company-docs', 'not-a-company/x.pdf')$q$),
  -1, 'paths outside a company folder are refused');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000001',
  $q$insert into storage.objects (bucket_id, name) values ('company-docs', 'aaaaaaaa-0000-0000-0000-000000000000')$q$),
  -1, 'a bare company id is not a file path');

insert into storage.objects (bucket_id, name) values ('company-docs', 'aaaaaaaa-0000-0000-0000-000000000000/id.pdf');
select is(pg_temp.count_as('10000000-0000-0000-0000-000000000006',
  $q$select count(*) from storage.objects where bucket_id = 'company-docs'$q$), 2::bigint, 'a viewer of A reads A documents');
select is(pg_temp.count_as('20000000-0000-0000-0000-000000000001',
  $q$select count(*) from storage.objects where bucket_id = 'company-docs'$q$), 0::bigint, 'B cannot read A documents');
select is(pg_temp.count_as('90000000-0000-0000-0000-000000000001',
  $q$select count(*) from storage.objects where bucket_id = 'company-docs'$q$), 2::bigint, 'VServe admin reads documents');
select is(pg_temp.count_as(null, $q$select count(*) from storage.objects where bucket_id = 'company-docs'$q$),
  0::bigint, 'visitors read no documents');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000001',
  $q$delete from storage.objects where bucket_id = 'company-docs'$q$), 0, 'documents cannot be deleted through the API');

-- ------------------------------------------------------------------ storage: logos
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000001',
  $q$insert into storage.objects (bucket_id, name) values ('company-logos', 'aaaaaaaa-0000-0000-0000-000000000000/logo.png')$q$),
  1, 'owner uploads a logo');
select is(pg_temp.as_user('20000000-0000-0000-0000-000000000001',
  $q$insert into storage.objects (bucket_id, name) values ('company-logos', 'aaaaaaaa-0000-0000-0000-000000000000/logo2.png')$q$),
  -1, 'B cannot upload A''s logo');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000006',
  $q$update public.companies set logo_path = 'x' where id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$),
  0, 'a viewer cannot change the logo');

-- ------------------------------------------------------------------ document rows
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$insert into public.verifications (company_id, doc_type, file_path) values ('aaaaaaaa-0000-0000-0000-000000000000', 'dti_sec', 'bbbbbbbb-0000-0000-0000-000000000000/dti.pdf')$q$),
  'verifications_file_in_company_folder', 'a document must be in its own company folder');
insert into public.verifications (id, company_id, doc_type, file_path, expires_at) values
  ('d0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'owner_id', 'aaaaaaaa-0000-0000-0000-000000000000/id.pdf', null),
  ('d0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'dti_sec', 'aaaaaaaa-0000-0000-0000-000000000000/dti.pdf', null),
  ('d0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000000', 'business_permit', 'aaaaaaaa-0000-0000-0000-000000000000/permit.pdf', current_date + 30),
  ('d0000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000000', 'prc_licence', 'aaaaaaaa-0000-0000-0000-000000000000/prc.pdf', current_date + 7);

-- ------------------------------------------------------------------ review (admins only)
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$select public.review_verification('d0000000-0000-0000-0000-000000000001', 'approved')$q$),
  'only VServe admins can review documents', 'the owner cannot approve their own document');
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001',
  $q$select public.review_verification('d0000000-0000-0000-0000-000000000002', 'rejected', 'no')$q$),
  'give the company a reason', 'rejecting needs a reason');
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001',
  $q$select public.review_verification('d0000000-0000-0000-0000-000000000002', 'rejected', 'The scan is blurry. Please upload a clear copy.')$q$),
  'ok', 'admin rejects with a reason');
select is((select reason from public.verifications where id = 'd0000000-0000-0000-0000-000000000002'),
  'The scan is blurry. Please upload a clear copy.', 'the reason is stored');
select is(pg_temp.count_as('10000000-0000-0000-0000-000000000006',
  $q$select count(*) from public.company_notices where kind = 'doc_rejected'$q$), 1::bigint, 'the company sees the rejection notice');

-- ------------------------------------------------------------------ levels (admins only, docs first)
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$select public.set_verification_level('aaaaaaaa-0000-0000-0000-000000000000', 'basic', 'please')$q$),
  'only VServe admins can change levels', 'a company cannot raise its own level');
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001',
  $q$select public.set_verification_level('aaaaaaaa-0000-0000-0000-000000000000', 'basic', 'Checked by phone')$q$),
  'documents missing for this level (documents support unverified)', 'admin cannot set a level the documents do not support');

update public.verifications set status = 'pending' where id = 'd0000000-0000-0000-0000-000000000002';
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001', $q$select public.review_verification('d0000000-0000-0000-0000-000000000001', 'approved')$q$), 'ok', 'approve owner ID');
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001', $q$select public.review_verification('d0000000-0000-0000-0000-000000000002', 'approved')$q$), 'ok', 'approve DTI');
select is(public.document_level('aaaaaaaa-0000-0000-0000-000000000000'), 'basic'::public.verification_level, 'ID + DTI support Basic');
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001',
  $q$select public.set_verification_level('aaaaaaaa-0000-0000-0000-000000000000', 'verified', 'Jobs checked')$q$),
  'documents missing for this level (documents support basic)', 'Verified needs a permit and a licence');
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001', $q$select public.review_verification('d0000000-0000-0000-0000-000000000003', 'approved')$q$), 'ok', 'approve permit');
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001', $q$select public.review_verification('d0000000-0000-0000-0000-000000000004', 'approved')$q$), 'ok', 'approve PRC licence');
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001',
  $q$select public.set_verification_level('aaaaaaaa-0000-0000-0000-000000000000', 'verified', 'Documents and 3 jobs with photos checked')$q$),
  'ok', 'admin sets Verified');
select is((select verification_level::text from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000'), 'verified', 'level is Verified');
select ok(exists (select 1 from public.audit_log where action = 'company.level' and entity_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 'level change is in the audit log');

-- ------------------------------------------------------------------ public data
select is(pg_temp.count_as(null, $q$select count(*) from public.companies_public$q$), 1::bigint, 'visitors see verified companies only');
select is(pg_temp.count_as(null, $q$select count(*) from public.company_public_licences where licence_type = 'PRC REE'$q$),
  1::bigint, 'visitors see unexpired licence types');
select is(pg_temp.count_as(null, $q$select count(*) from public.company_public_licences where licence_type = 'PRC RME'$q$),
  0::bigint, 'expired licences are not shown');
select ok(not has_table_privilege('anon', 'public.companies', 'select'), 'visitors cannot read the companies table');

-- ------------------------------------------------------------------ daily job
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001', $q$select public.run_verification_maintenance()$q$),
  'permission denied for function run_verification_maintenance', 'companies cannot run the daily job');
select public.run_verification_maintenance(current_date);
select is((select count(*) from public.company_notices where kind in ('expiry_30', 'expiry_7')), 2::bigint,
  'reminders 30 and 7 days before expiry');
select public.run_verification_maintenance(current_date);
select is((select count(*) from public.company_notices where kind in ('expiry_30', 'expiry_7')), 2::bigint,
  'running twice does not repeat reminders');

-- 8 days later the PRC licence has expired: the level drops to Basic and the company is told.
select public.run_verification_maintenance(current_date + 8);
select is((select status::text from public.verifications where id = 'd0000000-0000-0000-0000-000000000004'), 'expired', 'expired document is marked');
select is((select verification_level::text from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000'), 'basic', 'level drops to what remains');
select is(pg_temp.count_as('10000000-0000-0000-0000-000000000001',
  $q$select count(*) from public.company_notices where kind = 'level_dropped'$q$), 1::bigint, 'the company is told why');

select ok(not has_function_privilege('authenticated', 'public.document_level(uuid, date)', 'execute'), 'document status of other companies is not callable');

select * from finish();
rollback;
