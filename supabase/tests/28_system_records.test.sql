-- Prompt 19: system records, serial checks, sharing, service requests, documents, every policy.
begin;
create extension if not exists pgtap with schema extensions;
select plan(117);

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'owner@alpha.test'),
  ('a2000000-0000-0000-0000-000000000001', 'owner@beta.test'),
  ('c0000000-0000-0000-0000-000000000001', 'rosa@customer.test'),
  ('c0000000-0000-0000-0000-000000000002', 'ben@customer.test'),
  ('b1000000-0000-0000-0000-000000000001', 'owner@buyer.test'),
  ('b1000000-0000-0000-0000-000000000002', 'sales@buyer.test');
update public.profiles set privacy_consent_at = now();
update public.profiles set full_name = 'Rosa Santos' where id = 'c0000000-0000-0000-0000-000000000001';
insert into public.companies (id, type, legal_name, slug, verification_level) values
  ('a1000000-0000-0000-0000-000000000000', 'distributor', 'Alpha Supply', 'alpha', 'verified'),
  ('a2000000-0000-0000-0000-000000000000', 'distributor', 'Beta Supply', 'beta', 'pro'),
  ('b1000000-0000-0000-0000-000000000000', 'installer', 'Buyer Solar', 'buyer', 'basic');
insert into public.company_members (company_id, profile_id, role) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001', 'owner'),
  ('a2000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000001', 'owner'),
  ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000001', 'owner'),
  ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000002', 'sales');
insert into public.products (id, category, brand, model, specs) values
  ('d0000000-0000-0000-0000-000000000001', 'cable', 'Wire', 'PV6', '{}'),
  ('d0000000-0000-0000-0000-000000000002', 'mounting', 'Rail', 'R42', '{}'),
  ('d0000000-0000-0000-0000-000000000003', 'accessory', 'Clamp', 'C1', '{}');
create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  if uid is null then
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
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
create temp table t (k text primary key, v text);
grant all on t to authenticated, anon;

insert into public.customer_profiles (id, owner_id) values ('cf000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001');
insert into public.leads (id, company_id, customer_profile_id, full_name, stage) values
  ('11000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'cf000000-0000-0000-0000-000000000001', 'Rosa Santos', 'won'),
  ('11000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', null, 'Walk-in', 'won');
insert into public.quotes (id, company_id, lead_id, valid_until, margin_pct, vat, milestones, status) values
  ('9a000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000001', current_date + 10, 20, true, '[]', 'accepted'),
  ('9a000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000002', current_date + 10, 20, true, '[]', 'accepted');
insert into public.proposals (id, company_id, quote_id, lead_id, token_hash, snapshot, snapshot_hash, expires_at, status) values
  ('9b000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', '9a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', 'x1',
   '{"fields":{"panelWarrantyYears":12,"panelPerformanceWarranty":"80% at 25 years","inverterWarrantyYears":5,"workmanshipWarrantyYears":null},"options":[{"position":1,"name":"6 kWp","energy":{"monthlyKwh":[1,2,3,4,5,6,7,8,9,10,11,12]},"totalCentavos":30000000,"milestones":[{"label":"Contract","pct":30,"amountCentavos":9000000},{"label":"Delivery","pct":60,"amountCentavos":18000000},{"label":"Commissioning","pct":10,"amountCentavos":3000000}]}]}',
   'h', now() + interval '10 days', 'accepted'),
  ('9b000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', '9a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000002', 'x2',
   '{"options":[{"position":1,"name":"6 kWp","totalCentavos":30000000,"milestones":[{"label":"Contract","pct":100,"amountCentavos":30000000}]}]}',
   'h', now() + interval '10 days', 'accepted');
insert into public.acceptances (id, company_id, proposal_id, option_position, option_name, full_name, version_hash) values
  ('9c000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', '9b000000-0000-0000-0000-000000000001', 1, '6 kWp', 'Rosa Santos', 'h'),
  ('9c000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', '9b000000-0000-0000-0000-000000000002', 1, '6 kWp', 'Walk In', 'h');
insert into public.contracts (id, company_id, lead_id, proposal_id, acceptance_id) values
  ('9d000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000001', '9b000000-0000-0000-0000-000000000001', '9c000000-0000-0000-0000-000000000001'),
  ('9d000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000002', '9b000000-0000-0000-0000-000000000002', '9c000000-0000-0000-0000-000000000002');

update public.companies set verification_level = 'basic';
update public.profiles set full_name = null where id = 'c0000000-0000-0000-0000-000000000001';
update public.leads set address = '12 Mabini St', city = 'Cabuyao' where id = '11000000-0000-0000-0000-000000000001';
insert into t select 'p', id::text from public.projects where contract_id = '9d000000-0000-0000-0000-000000000001';
insert into t select 'cfei', id::text from public.project_permits where key = 'cfei' and project_id = (select v from t where k = 'p')::uuid;
insert into public.project_serials (project_id, company_id, item, serial) select v::uuid, 'b1000000-0000-0000-0000-000000000000', x.i, x.s from t,
  (values ('Trina TSM-600', 'TR 0001'), ('Trina TSM-600', 'TR0002'), ('Deye 5K', 'DY9'), ('Cable reel', 'CR-77')) x(i, s) where k = 'p';
insert into public.project_files (project_id, company_id, path, name, mime, customer_visible) select v::uuid, 'b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000/projects/' || v || '/' || x.n, x.n, 'image/jpeg', x.c
  from t, (values ('roof.jpg', true), ('inside.jpg', false)) x(n, c) where k = 'p';
update public.projects set commissioned_at = now(), commissioning = '{"tested_on":"2026-06-15","engineer":{"name":"Ana Reyes","type":"PRC REE","no":"REE-1"}}' where id = (select v from t where k = 'p')::uuid;
select is((select count(*) from public.system_records)::text,
  '0', 'no record before handover');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.handover_project(%L, null, '{"monitoring":"Open the app and sign in","maintenance":"Clean every 6 months","serviceContact":"0917 555 0000","equipment":[{"kind":"Panels","name":"Trina TSM-600"},{"kind":"Inverter","name":"Deye 5K"}]}')$q$, (select v from t where k = 'p'))),
  'ok', 'handed over');
insert into t select 'r', id::text from public.system_records;
update public.system_records set kwp = 6;
select is((select owner_id || ' ' || source || ' ' || (installer ->> 'name') || ' ' || (installer ->> 'contact') || ' ' || started_on || ' ' || city from public.system_records)::text,
  'c0000000-0000-0000-0000-000000000001 platform Buyer Solar 0917 555 0000 2026-06-15 Cabuyao', 'handover makes a record that belongs to the customer');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select string_agg((a ->> 'kind') || ':' || (a ->> 'serial') || ':' || coalesce(a ->> 'warrantyUntil', 'none'), ',' order by a ->> 'serial') from jsonb_array_elements(public.system_detail(%L) -> 'assets') a$q$, (select v from t where k = 'r'))),
  'other:CR-77:none,inverter:DY9:2031-06-15,panel:TR 0001:2038-06-15,panel:TR0002:2038-06-15', 'assets with warranties counted from the test date');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select (d ->> 'side') || ' ' || (d -> 'expectedKwh' ->> 11) || ' ' || jsonb_array_length(d -> 'documents') || ' ' || (d -> 'warranties' ->> 'panel_performance') || ' ' || (d -> 'warranties' ? 'workmanship_years') from public.system_detail(%L) d$q$, (select v from t where k = 'r'))),
  'owner 12 1 80% at 25 years false', 'expected output, shared files only, and no invented warranty');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select (s -> 0 ->> 'name') || ':' || coalesce(s -> 0 ->> 'expiresAt', 'no end') from (select public.system_detail(%L) -> 'shares' s) x$q$, (select v from t where k = 'r'))),
  'Buyer Solar:no end', 'the installer keeps read access by default');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.confirm_system(%L)$q$, (select v from t where k = 'r'))),
  'ok', 'the owner confirms it');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.confirm_system(%L)$q$, (select v from t where k = 'r'))),
  'system not found', 'the installer cannot');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', format($q$select public.system_detail(%L) ->> 'side'$q$, (select v from t where k = 'r'))),
  'installer', 'the installer reads it');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.system_records$q$),
  '0', 'strangers see no system_records');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.system_records$q$),
  '0', 'another company sees no system_records');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.record_assets$q$),
  '0', 'strangers see no record_assets');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.record_assets$q$),
  '0', 'another company sees no record_assets');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.record_documents$q$),
  '0', 'strangers see no record_documents');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.record_documents$q$),
  '0', 'another company sees no record_documents');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.log_production(%L, '2026-07-01', 410)$q$, (select v from t where k = 'r'))),
  'ok', 'the owner logs a month');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.production_logs$q$),
  '0', 'strangers see no production_logs');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.production_logs$q$),
  '0', 'another company sees no production_logs');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.record_shares$q$),
  '0', 'strangers see no record_shares');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.record_shares$q$),
  '0', 'another company sees no record_shares');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select (select count(*) from public.system_records) || ',' || (select count(*) from public.record_assets) || ',' || (select count(*) from public.record_documents) || ',' || (select count(*) from public.production_logs) || ',' || (select count(*) from public.record_shares)$q$),
  '1,4,1,1,1', 'the owner sees all of it');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', $q$select (select count(*) from public.system_records) || ',' || (select count(*) from public.record_assets) || ',' || (select count(*) from public.production_logs)$q$),
  '1,4,1', 'so does the installer');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$update public.system_records set kwp = 1$q$),
  'permission denied for table system_records', 'no direct writes');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.log_production(%L, '2026-07-01', 1)$q$, (select v from t where k = 'r'))),
  'system not found', 'only the owner logs production');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.log_production(%L, '2026-05-01', 10)$q$, (select v from t where k = 'r'))),
  'choose a month since the system started', 'not before it ran');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.log_production(%L, '2026-08-01', 99999)$q$, (select v from t where k = 'r'))),
  'check the kWh', 'not more than the system can make');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$insert into public.project_files (project_id) values (null)$q$),
  'permission denied for table project_files', 'files go through the function');
insert into public.project_files (project_id, company_id, permit_id, path, name, mime) select (select v from t where k = 'p')::uuid, 'b1000000-0000-0000-0000-000000000000', (select v from t where k = 'cfei')::uuid, 'b1000000-0000-0000-0000-000000000000/projects/x/cfei.pdf', 'cfei.pdf', 'application/pdf';
update public.project_files set customer_visible = false where name = 'cfei.pdf';
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select string_agg(kind || ':' || name, ',' order by name) from public.record_documents$q$),
  'cfei:cfei.pdf,photo:roof.jpg', 'a CFEI added after handover reaches the record and stays');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select public.record_file_access('company-files', 'b1000000-0000-0000-0000-000000000000/projects/x/cfei.pdf', false)::text$q$),
  'true', 'the owner may open the file');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select public.record_file_access('company-files', 'b1000000-0000-0000-0000-000000000000/projects/x/cfei.pdf', false)::text$q$),
  'false', 'strangers may not');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select public.record_file_access('company-files', 'b1000000-0000-0000-0000-000000000000/leads/secret.pdf', false)::text$q$),
  'false', 'nor may the owner open other company files');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select public.record_file_access('record-files', %L || '/a.pdf', true)::text$q$, (select v from t where k = 'r'))),
  'true', 'the owner may upload');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', format($q$select public.record_file_access('record-files', %L || '/a.pdf', true)::text$q$, (select v from t where k = 'r'))),
  'false', 'the installer may not without a request');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.add_record_document(%L, null, 'receipt', %L || '/a.pdf', 'receipt.pdf', 'application/pdf')$q$, (select v from t where k = 'r'), (select v from t where k = 'r'))),
  'ok', 'a receipt added');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.add_record_document(%L, null, 'receipt', 'other/a.pdf', 'receipt.pdf', 'application/pdf')$q$, (select v from t where k = 'r'))),
  'file not found', 'only in the record folder');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', format($q$select public.add_record_document(%L, null, 'receipt', %L || '/b.pdf', 'receipt.pdf', 'application/pdf')$q$, (select v from t where k = 'r'), (select v from t where k = 'r'))),
  'system not found', 'strangers cannot add');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', $q$select string_agg(kind, ',' order by kind) from public.record_documents$q$),
  'cfei,photo', 'receipts stay private to the owner');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.share_system(%L, 'a1000000-0000-0000-0000-000000000000', null)$q$, (select v from t where k = 'r'))),
  'choose how long', 'other companies need an end date');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.share_system(%L, 'a1000000-0000-0000-0000-000000000000', 30)$q$, (select v from t where k = 'r'))),
  'system not found', 'only the owner shares');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.share_system(%L, 'a1000000-0000-0000-0000-000000000000', 30)$q$, (select v from t where k = 'r'))),
  'ok', 'shared for 30 days');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', format($q$select public.system_detail(%L) ->> 'side'$q$, (select v from t where k = 'r'))),
  'shared', 'now they can read it');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select jsonb_array_length(public.company_service('a1000000-0000-0000-0000-000000000000') -> 'systems')::text$q$),
  '1', 'and find it in their list');
update public.record_shares set expires_at = now() - interval '1 minute' where company_id = 'a1000000-0000-0000-0000-000000000000';
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', format($q$select coalesce(public.system_detail(%L)::text, 'nothing') || (select count(*) from public.record_assets)$q$, (select v from t where k = 'r'))),
  'nothing0', 'an ended share stops working');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.share_system(%L, 'a1000000-0000-0000-0000-000000000000', 7)$q$, (select v from t where k = 'r'))),
  'ok', 'shared again');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.unshare_system(%L, 'a1000000-0000-0000-0000-000000000000')$q$, (select v from t where k = 'r'))),
  'ok', 'and revoked');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', format($q$select coalesce(public.system_detail(%L)::text, 'nothing') || (select count(*) from public.system_records) || (select count(*) from public.record_assets) || (select count(*) from public.record_documents) || public.record_file_access('company-files', 'b1000000-0000-0000-0000-000000000000/projects/x/cfei.pdf', false)$q$, (select v from t where k = 'r'))),
  'nothing000false', 'revoking takes effect at once, files too');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', $q$select public.add_system('{"name":"Ben roof","kwp":"0"}')$q$),
  'enter the system size', 'an outside system needs a size');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', $q$select public.add_system('{"name":"Ben roof","kwp":"3","started_on":"2025-01-10","installer":"Old Co","workmanship_years":"2"}')$q$),
  'ok', 'an outside system');
insert into t select 'b', id::text from public.system_records where source = 'owner_entered';
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', format($q$select public.add_assets(%L, 'inverter', 'Growatt 3K', '{ABC}', null, null, 5)$q$, (select v from t where k = 'b'))),
  'check the serial numbers', 'serial format is checked');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', format($q$select public.add_assets(%L, 'inverter', 'Growatt 3K', '{GW-1234}', 'Shop', '2025-01-05', 5)$q$, (select v from t where k = 'b'))),
  'ok', 'a good serial');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', format($q$select public.add_assets(%L, 'inverter', 'Growatt 3K', '{gw1234}', null, null, 5)$q$, (select v from t where k = 'b'))),
  'one of these serial numbers is already on this system', 'the same serial twice, spelled differently');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', format($q$select public.add_assets(%L, 'panel', 'Trina', '{tr-0001}', null, null, 12)$q$, (select v from t where k = 'b'))),
  'ok', 'a serial that is on Rosas roof');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', format($q$select public.add_assets(%L, 'panel', 'Trina', '{TR 9999}', null, null, 12)$q$, (select v from t where k = 'r'))),
  'system not found', 'not on someone elses record');
select is((select string_agg(reason || ':' || a.serial, ',' order by reason, a.serial) from public.serial_flags f join public.record_assets a on a.id = f.asset_id)::text,
  'duplicate:tr-0001,format:DY9', 'the duplicate is flagged, and the odd serial from the installer');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.serial_flags$q$),
  '0', 'flags are for staff: ben');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.serial_flags$q$),
  '0', 'flags are for staff: rosa');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.serial_flags$q$),
  '0', 'flags are for staff: inst');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', format($q$select coalesce(string_agg(a ->> 'warning', ','), 'none') from jsonb_array_elements(public.system_detail(%L) -> 'assets') a$q$, (select v from t where k = 'b'))),
  'none', 'the owner is not told before the review');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', $q$select public.admin_serial_flags()$q$),
  'admins only', 'staff only');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', $q$select public.remove_asset((select id from public.record_assets where serial = 'tr-0001'))$q$),
  'VServe is checking this serial number, so it stays for now', 'it stays while checked');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', $q$select public.remove_asset((select id from public.record_assets where serial = 'GW-1234'))$q$),
  'ok', 'others can be removed');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.remove_asset((select id from public.record_assets where serial = 'DY9'))$q$),
  'this came from the installer and stays on the record', 'not what the installer registered');
update public.profiles set is_admin = true where id = 'a2000000-0000-0000-0000-000000000001';
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', $q$select string_agg((f ->> 'reason') || ':' || coalesce(f -> 'other' ->> 'serial', '-'), ',' order by f ->> 'reason') from jsonb_array_elements(public.admin_serial_flags()) f$q$),
  'duplicate:TR 0001,format:-', 'staff see both');
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', format($q$select coalesce(public.system_detail(%L)::text, 'nothing') || (select count(*) from public.system_records)$q$, (select v from t where k = 'r'))),
  'nothing0', 'but staff cannot open the records');
insert into t select 'f1', id::text from public.serial_flags where reason = 'duplicate'; insert into t select 'f2', id::text from public.serial_flags where reason = 'format';
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', format($q$select public.admin_decide_serial(%L, true, '')$q$, (select v from t where k = 'f1'))),
  'write what the homeowner should know', 'confirming needs a note');
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', format($q$select public.admin_decide_serial(%L, true, 'Ask your seller for proof of purchase.')$q$, (select v from t where k = 'f1'))),
  'ok', 'confirmed');
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', format($q$select public.admin_decide_serial(%L, false, null)$q$, (select v from t where k = 'f2'))),
  'ok', 'cleared');
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', format($q$select public.admin_decide_serial(%L, false, null)$q$, (select v from t where k = 'f2'))),
  'already decided', 'once only');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', format($q$select string_agg(a ->> 'warning', ',') from jsonb_array_elements(public.system_detail(%L) -> 'assets') a$q$, (select v from t where k = 'b'))),
  'Ask your seller for proof of purchase.', 'then the owner sees it');
select is((select count(*) from public.notifications where kind = 'serial_flag' and profile_id = 'c0000000-0000-0000-0000-000000000002')::text,
  '1', 'and gets one email');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.open_ticket(%L, 'leak', 'short', null)$q$, (select v from t where k = 'r'))),
  'describe it in 10 to 2,000 characters', 'describe the problem');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.open_ticket(%L, 'leak', 'Water under the rail', null)$q$, (select v from t where k = 'r'))),
  'system not found', 'only the owner asks');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.open_ticket(%L, 'inverter_error', 'The inverter shows an error', 'F23')$q$, (select v from t where k = 'r'))),
  'ok', 'a request');
insert into t select 'k', id::text from public.service_tickets;
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.service_tickets$q$),
  '0', 'the installer sees it only once sent');
update public.record_shares set revoked_at = now();
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.send_ticket_to_installer(%L)$q$, (select v from t where k = 'k'))),
  'ok', 'sent to the installer');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', format($q$select (d ->> 'side') || ':' || (d -> 'contact' ->> 'name') || ':' || (d ->> 'canSeeRecord') from public.service_ticket(%L) d$q$, (select v from t where k = 'k'))),
  'installer:Rosa Santos:true', 'which shares the record again');
select is((select round(extract(epoch from respond_by - now()) / 3600) from public.service_tickets)::text,
  '48', '48 hours to answer');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.service_tickets$q$),
  '0', 'another company sees no service_tickets');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.service_tickets$q$),
  '0', 'strangers see no service_tickets');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.service_events$q$),
  '0', 'another company sees no service_events');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.service_events$q$),
  '0', 'strangers see no service_events');
select is((select public.service_tick())::text,
  '0', 'nothing is late yet');
update public.service_tickets set respond_by = now() - interval '1 minute';
select is((select public.service_tick())::text,
  '1', 'after 48 hours the owner is told');
select is((select public.service_tick())::text,
  '0', 'once');
select is((select routed_to || status from public.service_tickets)::text,
  'installeropen', 'and the owner decides what next');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.record_service_work(%L, 'Replaced the inverter', true, '[]')$q$, (select v from t where k = 'k'))),
  'accept the request first', 'answer first');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', format($q$select public.answer_ticket(%L, true, 'We can come')$q$, (select v from t where k = 'k'))),
  'request not found', 'not another company');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.answer_ticket(%L, true, 'We can come on Friday')$q$, (select v from t where k = 'k'))),
  'ok', 'the installer accepts');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', format($q$select public.record_file_access('record-files', %L || '/w.jpg', true)::text$q$, (select v from t where k = 'r'))),
  'true', 'and may add photos');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.add_record_document(%L, %L, 'receipt', %L || '/w.jpg', 'w.jpg', 'image/jpeg')$q$, (select v from t where k = 'r'), (select v from t where k = 'k'), (select v from t where k = 'r'))),
  'ok', 'a photo of the work');
select is((select kind from public.record_documents where name = 'w.jpg')::text,
  'photo', 'always filed as a photo');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.record_service_work(%L, 'Replaced the inverter', true, '[{"old":"XX1","item":"Deye 5K","serial":"DY-5555"}]')$q$, (select v from t where k = 'k'))),
  'an old serial number is not on this system', 'the old part must be on the record');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.record_service_work(%L, 'Replaced the inverter', true, '[{"old":"dy9","item":"Deye 5K","serial":"DY-5555"}]')$q$, (select v from t where k = 'k'))),
  'ok', 'work recorded');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.service_parts$q$),
  '0', 'parts are private');
select is((select count(*) from public.record_assets where serial = 'DY-5555')::text,
  '0', 'the record waits for the owner');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.approve_service(%L, true, null)$q$, (select v from t where k = 'k'))),
  'system not found', 'only the owner approves');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.approve_service(%L, false, 'Still shows the error')$q$, (select v from t where k = 'k'))),
  'ok', 'not fixed');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.record_service_work(%L, 'Updated the settings too', true, '[]')$q$, (select v from t where k = 'k'))),
  'ok', 'second visit');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.approve_service(%L, true, null)$q$, (select v from t where k = 'k'))),
  'ok', 'approved');
select is((select string_agg(serial || ':' || kind || ':' || (replaced_at is null) || ':' || (replaced_by is not null), ',' order by serial) from public.record_assets where kind = 'inverter' and record_id = (select v from t where k = 'r')::uuid)::text,
  'DY-5555:inverter:true:false,DY9:inverter:false:true', 'old and new serials are on the record');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.open_ticket(%L, 'leak', 'Water under the rail', null)$q$, (select v from t where k = 'r'))),
  'ok', 'another request');
insert into t select 'k2', id::text from public.service_tickets where category = 'leak';
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.send_ticket_to_installer(%L)$q$, (select v from t where k = 'k2'))),
  'ok', 'sent');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.unshare_system(%L, 'b1000000-0000-0000-0000-000000000000')$q$, (select v from t where k = 'r'))),
  'ok', 'the original installer can be removed too');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', format($q$select coalesce(public.service_ticket(%L)::text, 'nothing') || (select count(*) from public.system_records)$q$, (select v from t where k = 'k2'))),
  'nothing0', 'and loses the request at once');
select is((select status || routed_to from public.service_tickets where category = 'leak')::text,
  'opennone', 'the request is free to go elsewhere');
insert into public.technicians (id, kind, profile_id, display_name, status) values ('7c000000-0000-0000-0000-000000000001', 'individual', 'a1000000-0000-0000-0000-000000000001', 'Tech Al', 'approved');
insert into public.service_bookings (id, customer_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone) values
  ('7b000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'diagnostics', 'quote_requested', 6, '12 Mabini St', 'Cabuyao', 'SRID=4326;POINT(121 14)', current_date + 3, 'morning', '+639175551234'),
  ('7b000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000002', 'diagnostics', 'quote_requested', 6, '12 Mabini St', 'Cabuyao', 'SRID=4326;POINT(121 14)', current_date + 3, 'morning', '+639175551235');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.link_ticket_booking(%L, '7b000000-0000-0000-0000-000000000002', true)$q$, (select v from t where k = 'k2'))),
  'booking not found', 'only her own booking');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.link_ticket_booking(%L, '7b000000-0000-0000-0000-000000000001', true)$q$, (select v from t where k = 'k2'))),
  'ok', 'sent to verified technicians');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', format($q$select coalesce(public.system_detail(%L)::text, 'nothing')$q$, (select v from t where k = 'r'))),
  'nothing', 'nobody sees it before accepting');
update public.service_bookings set status = 'accepted', price_centavos = 100, tech_centavos = 80, technician_id = '7c000000-0000-0000-0000-000000000001' where id = '7b000000-0000-0000-0000-000000000001';
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', format($q$select (public.service_ticket(%L) ->> 'status') || (public.system_detail(%L) ->> 'side') || (public.service_ticket(%L) ->> 'contact' is null)$q$, (select v from t where k = 'k2'), (select v from t where k = 'r'), (select v from t where k = 'k2'))),
  'assignedtechniciantrue', 'the technician who accepted sees the request and the record');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.stop_technician_access(%L)$q$, (select v from t where k = 'k2'))),
  'ok', 'the owner can stop that');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', format($q$select coalesce(public.system_detail(%L)::text, 'nothing') || (public.service_ticket(%L) ->> 'side')$q$, (select v from t where k = 'r'), (select v from t where k = 'k2'))),
  'nothingtechnician', 'the job stays, the record closes');
update public.service_bookings set status = 'cancelled' where id = '7b000000-0000-0000-0000-000000000001';
select is((select status || routed_to from public.service_tickets where category = 'leak')::text,
  'opennone', 'a cancelled booking frees the request');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', format($q$select coalesce(public.service_ticket(%L)::text, 'nothing')$q$, (select v from t where k = 'k2'))),
  'nothing', 'and the technician is out');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.close_ticket(%L)$q$, (select v from t where k = 'k2'))),
  'ok', 'closed');
update public.projects set handed_over_at = now(), handover_pack = '{"serials":[]}' where contract_id = '9d000000-0000-0000-0000-000000000002';
select is((select count(*) from public.system_records)::text,
  '2', 'no record while the customer has no account');
insert into public.customer_profiles (id, owner_id) values ('cf000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000002');
update public.leads set customer_profile_id = 'cf000000-0000-0000-0000-000000000002' where id = '11000000-0000-0000-0000-000000000002';
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select jsonb_array_length(public.my_systems())::text$q$),
  '2', 'it appears when they open the page');
delete from public.projects where id = (select v from t where k = 'p')::uuid;
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select jsonb_array_length(d -> 'documents') || ' ' || (d -> 'pack' ->> 'maintenance') from public.system_detail(%L) d$q$, (select v from t where k = 'r'))),
  '4 Clean every 6 months', 'the owner keeps everything when the installers project is gone');

select * from finish();
rollback;
