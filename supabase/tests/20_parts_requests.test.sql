-- Prompt 14: parts price requests. Quote privacy, split award, holds lapsing, serials, notifications.
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@buyer.test'),
  ('10000000-0000-0000-0000-000000000002', 'engineer@buyer.test'),
  ('10000000-0000-0000-0000-000000000003', 'sales@buyer.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@s1.test'),
  ('30000000-0000-0000-0000-000000000001', 'owner@s2.test'),
  ('40000000-0000-0000-0000-000000000001', 'owner@s3.test');
update public.profiles set email = u.email from auth.users u where u.id = profiles.id;
insert into public.companies (id, type, legal_name, slug, verification_level) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Buyer Solar Inc.', 'buyer', 'basic'),
  ('51000000-0000-0000-0000-000000000000', 'distributor', 'Supplier One Corp.', 's1', 'verified'),
  ('52000000-0000-0000-0000-000000000000', 'distributor', 'Supplier Two Corp.', 's2', 'basic'),
  ('53000000-0000-0000-0000-000000000000', 'distributor', 'Supplier Three Corp.', 's3', 'unverified');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000002', 'engineer'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales'),
  ('51000000-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner'),
  ('52000000-0000-0000-0000-000000000000', '30000000-0000-0000-0000-000000000001', 'owner'),
  ('53000000-0000-0000-0000-000000000000', '40000000-0000-0000-0000-000000000001', 'owner');
insert into public.leads (id, company_id, full_name, stage) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Rosa Santos', 'won');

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
  if uid is null then
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
  execute q into v;
  execute 'reset role';
  return v;
end $$;
create temp table t (k text primary key, v text);
grant all on t to authenticated, anon, service_role;

-- ---------------------------------------------------------------- supplier profiles
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001', $q$insert into public.supplier_profiles (company_id, kind, regions, brands, contact_email)
  values ('51000000-0000-0000-0000-000000000000', 'distributor', '{IV-A,NCR}', '{Trina,Huawei}', 'quotes@s1.test')$q$), 'ok', 'a supplier owner sets up its profile');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001', $q$insert into public.supplier_profiles (company_id, kind)
  values ('52000000-0000-0000-0000-000000000000', 'distributor')$q$),
  'new row violates row-level security policy for table "supplier_profiles"', 'not for another company');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001', $q$update public.supplier_profiles set regions = '{Mars}'
  where company_id = '51000000-0000-0000-0000-000000000000'$q$),
  'new row for relation "supplier_profiles" violates check constraint "supplier_profiles_regions_check"', 'regions are PH regions');
insert into public.supplier_profiles (company_id, kind, regions, brands) values
  ('52000000-0000-0000-0000-000000000000', 'distributor', '{IV-A}', '{Trina}'),
  ('53000000-0000-0000-0000-000000000000', 'installer_seller', '{IV-A}', '{}');

-- ---------------------------------------------------------------- draft
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$select public.save_rfq(null, '{"company_id":"aaaaaaaa-0000-0000-0000-000000000000","title":"Rosa 6 kWp",
  "delivery_address":"12 Mabini St, Cabuyao","delivery_region":"IV-A","needed_by":"2099-01-10","lines":[{"item":"Panel","unit":"pc","qty":10}]}')$q$),
  'only the owner, an admin or an engineer can request parts prices', 'sales cannot request parts prices');
insert into t select 'rfq', pg_temp.val_as('10000000-0000-0000-0000-000000000002', $q$select public.save_rfq(null, '{"company_id":"aaaaaaaa-0000-0000-0000-000000000000",
  "title":"Rosa 6 kWp","lead_id":"11111111-0000-0000-0000-000000000001","delivery_address":"12 Mabini St, Cabuyao","delivery_region":"IV-A",
  "needed_by":"2099-01-10","lines":[
    {"item":"Trina 600 W panel","brand":"Trina","category":"equipment","unit":"pc","qty":10,"needs_serials":true,"source_key":"panel"},
    {"item":"Huawei 5 kW inverter","brand":"Huawei","category":"equipment","unit":"pc","qty":1,"needs_serials":true},
    {"item":"PV cable 4 mm2","category":"cable","unit":"m","qty":40.5}]}')$q$);
select isnt((select v from t where k = 'rfq'), null, 'an engineer saves a draft');
select is((select count(*)::text from public.supplier_rfq_lines where rfq_id = (select v from t where k = 'rfq')::uuid), '3', 'with its lines');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', $q$select count(*) from public.supplier_rfqs$q$), '0', 'suppliers cannot see drafts');
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000002', format($q$select string_agg(name || ':' || suggested, ',' order by name) from public.supplier_directory(%L)$q$,
  (select v from t where k = 'rfq'))), 'Supplier One Corp.:true,Supplier Three Corp.:false,Supplier Two Corp.:true',
  'directory suggests verified suppliers in the region that sell the brands');

-- ---------------------------------------------------------------- send
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000002', format($q$select public.send_rfq(%L, array['51000000-0000-0000-0000-000000000000']::uuid[], now() + interval '2 days')$q$,
  (select v from t where k = 'rfq'))), 'choose 2 to 8 suppliers', 'at least two suppliers');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000002', format($q$select public.send_rfq(%L, array['51000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000']::uuid[], now() + interval '2 days')$q$,
  (select v from t where k = 'rfq'))), 'not a supplier', 'not to itself or a non-supplier');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000002', format($q$select public.send_rfq(%L, array['51000000-0000-0000-0000-000000000000', '52000000-0000-0000-0000-000000000000', '53000000-0000-0000-0000-000000000000']::uuid[], now() + interval '2 days')$q$,
  (select v from t where k = 'rfq'))), 'ok', 'sent to three suppliers');
select is((select count(*)::text from public.notifications where kind = 'rfq_new' and channel = 'email'), '4',
  'each supplier owner is emailed, plus the quote contact');
select is((select count(*)::text from public.notifications where channel = 'sms'), '0', 'no SMS while it is switched off');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000002', format($q$select public.save_rfq(%L, '{"title":"x"}')$q$, (select v from t where k = 'rfq'))),
  'request already sent', 'a sent request cannot change');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', $q$select count(*) from public.supplier_rfq_lines$q$), '3', 'invited suppliers see the lines');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', $q$select count(*) from public.supplier_rfq_invites$q$), '1', 'a supplier sees only its own invite');

insert into t select 'i1', id from public.supplier_rfq_invites where supplier_company_id = '51000000-0000-0000-0000-000000000000';
insert into t select 'i2', id from public.supplier_rfq_invites where supplier_company_id = '52000000-0000-0000-0000-000000000000';
insert into t select 'i3', id from public.supplier_rfq_invites where supplier_company_id = '53000000-0000-0000-0000-000000000000';
insert into t select 'l1', id from public.supplier_rfq_lines where position = 1;
insert into t select 'l2', id from public.supplier_rfq_lines where position = 2;
insert into t select 'l3', id from public.supplier_rfq_lines where position = 3;

-- ---------------------------------------------------------------- quotes
select is(pg_temp.err_as('30000000-0000-0000-0000-000000000001', format($q$select public.submit_supplier_quote(%L, '{"valid_until":"2099-01-01","delivery_date":"2099-01-05","lines":[]}')$q$,
  (select v from t where k = 'i1'))), 'request not found', 'a supplier cannot answer another supplier''s invite');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001', format($q$select public.submit_supplier_quote(%L, %L)$q$, (select v from t where k = 'i1'),
  json_build_object('valid_until', '2099-01-01', 'delivery_date', '2099-01-05', 'delivery_fee_centavos', 150000, 'lines', json_build_array(
    json_build_object('rfq_line_id', (select v from t where k = 'l1'), 'unit_price_centavos', 700000, 'qty_available', 10, 'authorised_channel', true),
    json_build_object('rfq_line_id', (select v from t where k = 'l2'), 'unit_price_centavos', 4500000, 'qty_available', 1),
    json_build_object('rfq_line_id', (select v from t where k = 'l3'), 'unit_price_centavos', 4500, 'qty_available', 100)))::text)), 'ok', 'supplier one quotes all lines');
select is(pg_temp.err_as('30000000-0000-0000-0000-000000000001', format($q$select public.submit_supplier_quote(%L, %L)$q$, (select v from t where k = 'i2'),
  json_build_object('valid_until', '2099-01-01', 'delivery_date', '2099-01-03', 'delivery_fee_centavos', 0, 'lines', json_build_array(
    json_build_object('rfq_line_id', (select v from t where k = 'l1'), 'unit_price_centavos', 650000, 'qty_available', 10),
    json_build_object('rfq_line_id', (select v from t where k = 'l2'), 'unit_price_centavos', 4200000, 'qty_available', 1,
      'alternative', 'Solis 5 kW', 'alternative_changes_specs', true),
    json_build_object('rfq_line_id', (select v from t where k = 'l3'), 'unit_price_centavos', null)))::text)), 'ok', 'supplier two quotes with an alternative');
select is(pg_temp.err_as('40000000-0000-0000-0000-000000000001', format($q$select public.decline_rfq_invite(%L, 'no')$q$, (select v from t where k = 'i3'))),
  'give a reason', 'a decline needs a reason');
select is(pg_temp.err_as('40000000-0000-0000-0000-000000000001', format($q$select public.decline_rfq_invite(%L, 'No stock this month')$q$, (select v from t where k = 'i3'))),
  'ok', 'supplier three declines');

-- Privacy: no supplier sees another supplier's prices; the buyer sees all.
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', $q$select count(*) from public.supplier_quote_lines$q$), '3', 'supplier one sees only its own lines');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', $q$select count(*) from public.supplier_quote_lines where unit_price_centavos = 650000$q$), '0',
  'supplier one cannot see supplier two''s prices');
select is(pg_temp.val_as('30000000-0000-0000-0000-000000000001', $q$select count(*) from public.supplier_quotes$q$), '1', 'supplier two sees one quote');
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000003', $q$select count(*) from public.supplier_quote_lines$q$), '6', 'the buyer (any member) sees all quotes');
select is(pg_temp.err_as(null, 'select * from public.supplier_quote_lines'), 'permission denied for table supplier_quote_lines', 'the public sees nothing');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001', $q$update public.supplier_quote_lines set unit_price_centavos = 1$q$),
  'permission denied for table supplier_quote_lines', 'quotes change only through the function');

insert into t select 'q1', id from public.supplier_quotes where supplier_company_id = '51000000-0000-0000-0000-000000000000';
insert into t select 'q2', id from public.supplier_quotes where supplier_company_id = '52000000-0000-0000-0000-000000000000';

-- ---------------------------------------------------------------- holds
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000002', format('select public.request_stock_hold(%L)', (select v from t where k = 'q1'))), '3', 'buyer asks supplier one to hold 3 lines');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001', format($q$select public.submit_supplier_quote(%L, '{"valid_until":"2099-01-01","delivery_date":"2099-01-05","lines":[]}')$q$,
  (select v from t where k = 'i1'))), 'a stock hold is active on this quote', 'a held quote cannot be changed');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', format('select public.respond_stock_hold(%L, true)', (select v from t where k = 'q1'))), '3', 'supplier one confirms');
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000002', format('select public.request_stock_hold(%L)', (select v from t where k = 'q2'))), '2', 'and supplier two is asked too');
-- Time travel: the holds are 73 hours old.
update public.stock_holds set expires_at = now() - interval '1 hour' where quote_id = (select v from t where k = 'q2')::uuid;
select is(public.parts_tick() >= 1, true, 'the timer runs');
select is((select string_agg(distinct status, ',') from public.stock_holds where quote_id = (select v from t where k = 'q2')::uuid), 'lapsed', 'old holds lapse on their own');
select is((select string_agg(distinct status, ',') from public.stock_holds where quote_id = (select v from t where k = 'q1')::uuid), 'confirmed', 'current holds stay');

-- ---------------------------------------------------------------- award (split)
insert into t select 'ql1_s2', id from public.supplier_quote_lines where quote_id = (select v from t where k = 'q2')::uuid and rfq_line_id = (select v from t where k = 'l1')::uuid;
insert into t select 'ql2_s2', id from public.supplier_quote_lines where quote_id = (select v from t where k = 'q2')::uuid and rfq_line_id = (select v from t where k = 'l2')::uuid;
insert into t select 'ql2_s1', id from public.supplier_quote_lines where quote_id = (select v from t where k = 'q1')::uuid and rfq_line_id = (select v from t where k = 'l2')::uuid;
insert into t select 'ql3_s1', id from public.supplier_quote_lines where quote_id = (select v from t where k = 'q1')::uuid and rfq_line_id = (select v from t where k = 'l3')::uuid;
insert into t select 'ql3_s2', id from public.supplier_quote_lines where quote_id = (select v from t where k = 'q2')::uuid and rfq_line_id = (select v from t where k = 'l3')::uuid;
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000002', format('select public.award_rfq(%L, %L)', (select v from t where k = 'rfq'),
  json_build_array(json_build_object('rfq_line_id', (select v from t where k = 'l3'), 'quote_line_id', (select v from t where k = 'ql3_s2')))::text)),
  'that supplier did not price this line', 'cannot award an unpriced line');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000002', format('select public.award_rfq(%L, %L)', (select v from t where k = 'rfq'),
  json_build_array(json_build_object('rfq_line_id', (select v from t where k = 'l2'), 'quote_line_id', (select v from t where k = 'ql2_s2')))::text)),
  'confirm each alternative before awarding', 'alternatives must be confirmed');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000002', format('select public.award_rfq(%L, %L)', (select v from t where k = 'rfq'),
  json_build_array(json_build_object('rfq_line_id', (select v from t where k = 'l1'), 'quote_line_id', (select v from t where k = 'ql2_s1')))::text)),
  'choice does not match the request', 'the quote line must answer that request line');
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000002', format('select public.award_rfq(%L, %L)', (select v from t where k = 'rfq'),
  json_build_array(
    json_build_object('rfq_line_id', (select v from t where k = 'l1'), 'quote_line_id', (select v from t where k = 'ql1_s2')),
    json_build_object('rfq_line_id', (select v from t where k = 'l2'), 'quote_line_id', (select v from t where k = 'ql2_s1')),
    json_build_object('rfq_line_id', (select v from t where k = 'l3'), 'quote_line_id', (select v from t where k = 'ql3_s1')))::text)),
  '2', 'split award makes one purchase order per supplier');
-- Supplier one: inverter 45,000 + cable 40.5 m × 45 = 1,822.50 → items 4,682,250 centavos + 150,000 delivery.
select is((select total_centavos::text from public.purchase_orders where supplier_company_id = '51000000-0000-0000-0000-000000000000'), '4832250',
  'totals are computed in centavos, delivery included');
select is((select string_agg(number, ',' order by number) from public.purchase_orders), 'PO-' || to_char(now() at time zone 'Asia/Manila', 'YYYY') || '-0001,PO-'
  || to_char(now() at time zone 'Asia/Manila', 'YYYY') || '-0002', 'numbered per buyer');
select is((select status from public.supplier_rfqs), 'awarded', 'the request is awarded');
select is((select count(*)::text from public.stock_holds where status in ('requested', 'confirmed')), '0', 'holds are released');
select is(pg_temp.val_as('30000000-0000-0000-0000-000000000001', $q$select count(*) from public.purchase_orders$q$), '1', 'each supplier sees only its order');

-- ---------------------------------------------------------------- delivery and serials
insert into t select 'po2', id from public.purchase_orders where supplier_company_id = '52000000-0000-0000-0000-000000000000';
insert into t select 'pol2', id from public.purchase_order_lines where po_id = (select v from t where k = 'po2')::uuid;
select is(pg_temp.err_as('30000000-0000-0000-0000-000000000001', format($q$select public.dispatch_po(%L, 'LBC 123')$q$, (select v from t where k = 'po2'))), 'ok', 'supplier dispatches');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000002', format($q$select public.confirm_po_delivery(%L, 'Juan', %L, %L)$q$, (select v from t where k = 'po2'),
  'po/' || (select v from t where k = 'po2') || '/a.jpg', json_build_object((select v from t where k = 'pol2'), json_build_array('S1', 'S2'))::text)),
  'enter 10 serial numbers for Trina 600 W panel', 'every panel needs a serial');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000002', format($q$select public.confirm_po_delivery(%L, 'Juan', %L, %L)$q$, (select v from t where k = 'po2'),
  'po/' || (select v from t where k = 'po2') || '/a.jpg', json_build_object((select v from t where k = 'pol2'),
    (select json_agg('TS' || g) from generate_series(1, 10) g))::text)), 'ok', 'delivery confirmed with photo and serials');
select is((select count(*)::text from public.serials where lead_id = '11111111-0000-0000-0000-000000000001'), '10', 'serials are linked to the project');

select * from finish();
rollback;
