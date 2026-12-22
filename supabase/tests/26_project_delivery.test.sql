-- Prompt 18 part 1: projects, checklist, commissioning, permits, files, serials, handover, every policy.
begin;
create extension if not exists pgtap with schema extensions;
select plan(72);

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
   '{"options":[{"position":1,"name":"6 kWp","totalCentavos":30000000,"milestones":[{"label":"Contract","pct":30,"amountCentavos":9000000},{"label":"Delivery","pct":60,"amountCentavos":18000000},{"label":"Commissioning","pct":10,"amountCentavos":3000000}]}]}',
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

insert into t select 'p', id::text from public.projects where contract_id = '9d000000-0000-0000-0000-000000000001';
insert into t select 'p2', id::text from public.projects where contract_id = '9d000000-0000-0000-0000-000000000002';
insert into t select 'c' || pos, id::text from public.project_checklist where project_id = (select v from t where k = 'p')::uuid;
insert into t select key, id::text from public.project_permits where project_id = (select v from t where k = 'p')::uuid;
insert into public.company_licences (id, company_id, full_name, licence_type, licence_no, expiry) values
  ('7a000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'Ana Reyes', 'PRC REE', 'REE-1', current_date + 100),
  ('7a000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', 'Old Card', 'PRC REE', 'REE-2', current_date - 1),
  ('7a000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000000', 'Other Co', 'PRC REE', 'REE-3', null);
select is((select count(*) from public.projects)::text,
  '2', 'every accepted quote becomes a project');
select is((select (select count(*) from public.project_checklist where project_id = p.id) || ',' || (select count(*) from public.project_permits where project_id = p.id) from public.projects p where p.id = (select v from t where k = 'p')::uuid)::text,
  '10,5', 'with the checklist and the permit steps');
select is((select public.add_working_days('2026-12-24', 3))::text,
  '2026-12-29', 'working days skip the weekend');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.projects$q$),
  '0', 'strangers see no projects');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.projects$q$),
  '0', 'another company sees no projects');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.project_checklist$q$),
  '0', 'strangers see no project_checklist');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.project_checklist$q$),
  '0', 'another company sees no project_checklist');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.project_permits$q$),
  '0', 'strangers see no project_permits');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.project_permits$q$),
  '0', 'another company sees no project_permits');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.projects$q$),
  '1', 'the customer sees their own project');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.set_checklist_item(%L, true, null)$q$, (select v from t where k = 'c1'))),
  'only the installer''s team can do this', 'the customer cannot tick the checklist');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', format($q$select public.set_checklist_item(%L, true, null)$q$, (select v from t where k = 'c1'))),
  'project not found', 'nor can another company');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.set_checklist_item(%L, true, null)$q$, (select v from t where k = 'c1'))),
  'add a photo first', 'a photo item needs its photo');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', format($q$select public.project_file_access('b1000000-0000-0000-0000-000000000000/projects/%s/a.jpg', true)::text$q$, (select v from t where k = 'p'))),
  'true', 'the team may upload');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', format($q$select public.project_file_access('b1000000-0000-0000-0000-000000000000/projects/%s/a.jpg', true)::text$q$, (select v from t where k = 'p'))),
  'false', 'another company may not');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select public.project_file_access('b1000000-0000-0000-0000-000000000000/projects/%s/a.jpg', true)::text$q$, (select v from t where k = 'p'))),
  'false', 'the customer may not yet');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', format($q$select public.project_file_access('a1000000-0000-0000-0000-000000000000/projects/%s/a.jpg', true)::text$q$, (select v from t where k = 'p'))),
  'false', 'the folder must match the company');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.add_project_file(%L, %L, null, 'b1000000-0000-0000-0000-000000000000/projects/%s/a.jpg', 'a.jpg', 'image/jpeg')$q$, (select v from t where k = 'p'), (select v from t where k = 'c1'), (select v from t where k = 'p'))),
  'ok', 'photo added');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.add_project_file(%L, %L, null, 'b1000000-0000-0000-0000-000000000000/leads/x.jpg', 'a.jpg', 'image/jpeg')$q$, (select v from t where k = 'p'), (select v from t where k = 'c1'))),
  'file not found', 'only files in the project folder');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.set_checklist_item(%L, true, 'Good')$q$, (select v from t where k = 'c1'))),
  'ok', 'now it can be ticked');
select is((select stage from public.leads where id = '11000000-0000-0000-0000-000000000001')::text,
  'installation', 'the lead moves to Installation');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select public.project_file_access('b1000000-0000-0000-0000-000000000000/projects/%s/a.jpg', false)::text$q$, (select v from t where k = 'p'))),
  'true', 'the customer sees the photo');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$select public.set_project_file_visible((select id from public.project_files limit 1), false)$q$),
  'ok', 'the team can hide it');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select (public.project_file_access('b1000000-0000-0000-0000-000000000000/projects/%s/a.jpg', false) or exists (select 1 from public.project_files))::text$q$, (select v from t where k = 'p'))),
  'false', 'then the customer does not');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', format($q$select coalesce(public.project_detail(%L)::text, 'nothing')$q$, (select v from t where k = 'p'))),
  'nothing', 'strangers get no detail');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select (public.project_detail(%L) -> 'leadId')::text || (public.project_detail(%L) -> 'checklist' -> 0 -> 'note')::text$q$, (select v from t where k = 'p'), (select v from t where k = 'p'))),
  'nullnull', 'the customer sees no lead id or team notes');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.add_checklist_item(%L, 'Roof ladder removed', false)$q$, (select v from t where k = 'p'))),
  'ok', 'the team adds its own item');
-- ---------------------------------------------------------------- commissioning
create function pg_temp.rec(patch jsonb) returns jsonb language sql as $$ select ('{"tested_on":"x","strings":[{"label":"A1","voc_v":480,"isc_a":13.9}],"insulation_mohm":50,"earth_ohm":2.1,"ac_voltage_v":229,"ac_power_kw":4.2,"polarity_ok":true,"grid_loss":"passed"}'::jsonb || jsonb_build_object('tested_on', public.manila_today())) || patch $$;
insert into t select 'r0', pg_temp.rec('{}')::text; insert into t select 'r1', pg_temp.rec('{"strings":[{"label":"A1","voc_v":0,"isc_a":1}]}')::text;
insert into t select 'r2', pg_temp.rec('{"polarity_ok":false}')::text; insert into t select 'r3', pg_temp.rec('{"grid_loss":"not_applicable"}')::text; insert into t select 'r4', pg_temp.rec('{"earth_ohm":0}')::text;
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.commission_project(%L, %L, '7a000000-0000-0000-0000-000000000001')$q$, (select v from t where k = 'p'), (select v from t where k = 'r0'))),
  'finish the install checklist first', 'tests come after the checklist');
update public.project_checklist set done_at = now() where project_id = (select v from t where k = 'p')::uuid;
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.commission_project(%L, %L, '7a000000-0000-0000-0000-000000000002')$q$, (select v from t where k = 'p'), (select v from t where k = 'r0'))),
  'that licence has expired', 'an expired licence is refused');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.commission_project(%L, %L, '7a000000-0000-0000-0000-000000000003')$q$, (select v from t where k = 'p'), (select v from t where k = 'r0'))),
  'choose the licensed engineer or electrician', 'so is another company''s');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.commission_project(%L, %L, '7a000000-0000-0000-0000-000000000001')$q$, (select v from t where k = 'p'), (select v from t where k = 'r1'))),
  'enter the voltage and current of every string', 'every string is measured');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.commission_project(%L, %L, '7a000000-0000-0000-0000-000000000001')$q$, (select v from t where k = 'p'), (select v from t where k = 'r4'))),
  'enter every measured value', 'every value is measured');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.commission_project(%L, %L, '7a000000-0000-0000-0000-000000000001')$q$, (select v from t where k = 'p'), (select v from t where k = 'r2'))),
  'the polarity and grid-loss tests must pass', 'polarity must pass');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.commission_project(%L, %L, '7a000000-0000-0000-0000-000000000001')$q$, (select v from t where k = 'p'), (select v from t where k = 'r3'))),
  'the polarity and grid-loss tests must pass', 'only off-grid systems skip the grid-loss test');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.handover_project(%L, null, '{}')$q$, (select v from t where k = 'p'))),
  'record the commissioning tests first', 'no handover before the tests');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.commission_project(%L, %L, '7a000000-0000-0000-0000-000000000001')$q$, (select v from t where k = 'p'), (select v from t where k = 'r0'))),
  'only the installer''s team can do this', 'the customer cannot record tests');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000002', format($q$select public.commission_project(%L, %L, '7a000000-0000-0000-0000-000000000001')$q$, (select v from t where k = 'p'), (select v from t where k = 'r0'))),
  'ok', 'recorded');
select is((select l.stage || ':' || (p.commissioning -> 'engineer' ->> 'no') from public.projects p join public.leads l on l.id = p.lead_id where p.commissioned_at is not null)::text,
  'commissioned:REE-1', 'the lead moves to Commissioned and the engineer is on record');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.commission_project(%L, %L, '7a000000-0000-0000-0000-000000000001')$q$, (select v from t where k = 'p'), (select v from t where k = 'r0'))),
  'the tests are already recorded', 'recorded once');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.set_checklist_item(%L, false, null)$q$, (select v from t where k = 'c1'))),
  'the tests are already recorded', 'the checklist is closed');
-- ---------------------------------------------------------------- permits
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.set_project_permit(%L, 'filed', null, null, null, null)$q$, (select v from t where k = 'cfei'))),
  'this step is not yours to update', 'the customer waits on the installer''s steps');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', format($q$select public.set_project_permit(%L, 'filed', null, null, null, null)$q$, (select v from t where k = 'cfei'))),
  'step not found', 'strangers cannot touch it');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.set_project_permit(%L, 'not_needed', null, null, '', null)$q$, (select v from t where k = 'cfei'))),
  'say why this step is not needed', 'skipping a step needs a reason');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.set_project_permit(%L, 'filed', null, 'CAB-77', null, null)$q$, (select v from t where k = 'cfei'))),
  'ok', 'filed');
select is((select (remind_on = public.add_working_days(public.manila_today(), 7)) || ':' || reference from public.project_permits where id = (select v from t where k = 'cfei')::uuid)::text,
  'true:CAB-77', 'the reminder is 7 working days later');
select is((select public.projects_tick())::text,
  '0', 'no early reminder');
update public.project_permits set remind_on = public.manila_today() where id = (select v from t where k = 'cfei')::uuid;
select is((select public.projects_tick())::text,
  '1', 'reminded on the day');
select is((select (remind_on = public.manila_today() + 7)::text from public.project_permits where id = (select v from t where k = 'cfei')::uuid)::text,
  'true', 'and again a week later');
select is((select count(*) > 0 from public.notifications where kind = 'permit_reminder')::text,
  'true', 'the installer is told');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.set_project_permit(%L, 'not_started', 'customer', null, null, null)$q$, (select v from t where k = 'first_bill'))),
  'ok', 'the last step is the customer''s');
select is((select count(*) from public.notifications where kind = 'permit_yours' and profile_id = 'c0000000-0000-0000-0000-000000000001')::text,
  '1', 'who is told');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.set_project_permit(%L, 'not_needed', null, null, 'no thanks', null)$q$, (select v from t where k = 'first_bill'))),
  'this step is not yours to update', 'the customer cannot drop a step');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select public.project_file_access('b1000000-0000-0000-0000-000000000000/projects/%s/bill.pdf', true)::text$q$, (select v from t where k = 'p'))),
  'true', 'the customer may now upload');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.add_project_file(%L, null, %L, 'b1000000-0000-0000-0000-000000000000/projects/%s/bill.pdf', 'bill.pdf', 'application/pdf')$q$, (select v from t where k = 'p'), (select v from t where k = 'first_bill'), (select v from t where k = 'p'))),
  'ok', 'to their own step');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.add_project_file(%L, null, %L, 'b1000000-0000-0000-0000-000000000000/projects/%s/b2.pdf', 'b2.pdf', 'application/pdf')$q$, (select v from t where k = 'p'), (select v from t where k = 'cfei'), (select v from t where k = 'p'))),
  'this step is not yours to update', 'not to another');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.set_project_permit(%L, 'done', 'company', null, null, null)$q$, (select v from t where k = 'first_bill'))),
  'ok', 'and finish it');
select is((select owner || ':' || status from public.project_permits where id = (select v from t where k = 'first_bill')::uuid)::text,
  'customer:done', 'the owner stays the same');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.set_project_permit((select id from public.project_permits where project_id = %L and key = 'cfei'), 'filed', 'customer', null, null, null)$q$, (select v from t where k = 'p2'))),
  'the customer has no VServe account linked to this project; send them the onboarding link first', 'a step needs a customer account');
-- ---------------------------------------------------------------- serials and handover
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.handover_project(%L, null, '{"monitoring":"Open the app and sign in","maintenance":"Clean every 6 months"}')$q$, (select v from t where k = 'p'))),
  'add the serial numbers first', 'serials come first');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.add_project_serials(%L, 'Trina 600', '{S1, S2 ,S2}')$q$, (select v from t where k = 'p'))),
  'ok', 'serials typed in');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.add_project_serials(%L, 'Trina 600', '{S2}')$q$, (select v from t where k = 'p'))),
  'one of these serial numbers is already on this project', 'no doubles');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.add_project_serials(%L, 'Trina 600', '{S9}')$q$, (select v from t where k = 'p'))),
  'only the installer''s team can do this', 'the customer cannot add serials');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.project_serials$q$),
  '0', 'serials are private');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.project_files$q$),
  '0', 'files are private');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.handover_project(%L, null, '{"monitoring":"x"}')$q$, (select v from t where k = 'p'))),
  'write how the customer opens the monitoring app', 'the pack needs monitoring instructions');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.handover_project(%L, null, '{"monitoring":"Open the app and sign in","maintenance":"Clean every 6 months"}')$q$, (select v from t where k = 'p'))),
  'ok', 'handed over');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select (d -> 'pack' -> 'serials' -> 1 ->> 'serial') || ':' || (d -> 'pack' -> 'commissioning' ->> 'earth_ohm') from public.project_detail(%L) d$q$, (select v from t where k = 'p'))),
  'S2:2.1', 'the customer keeps the serials and test results');
select is((select stage from public.leads where id = '11000000-0000-0000-0000-000000000001')::text,
  'handover', 'the lead moves to Handover');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.add_project_serials(%L, 'Trina 600', '{S3}')$q$, (select v from t where k = 'p'))),
  'this project is already handed over', 'the pack is final');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.set_project_permit(%L, 'done', null, null, null, null)$q$, (select v from t where k = 'cfei'))),
  'ok', 'permits go on after handover');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', $q$select string_agg(checklist_done || '/' || checklist_total, ',' order by created_at, checklist_done desc) from public.company_projects('b1000000-0000-0000-0000-000000000000')$q$),
  '11/11,0/10', 'the team''s list');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.company_projects('b1000000-0000-0000-0000-000000000000')$q$),
  '0', 'not for others');

select * from finish();
rollback;
