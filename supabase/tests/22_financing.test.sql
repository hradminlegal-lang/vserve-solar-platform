-- Prompt 16: lender products, stale hiding, loan applications, encryption at rest, status flow,
-- contract gate and retention.
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

insert into auth.users (id, email) values
  ('c0000000-0000-0000-0000-000000000001', 'rosa@customer.test'),
  ('c0000000-0000-0000-0000-000000000002', 'ben@customer.test'),
  ('a1000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('a2000000-0000-0000-0000-000000000001', 'owner@b.test'),
  ('ad000000-0000-0000-0000-000000000001', 'admin@vserve.test');
update public.profiles set email = u.email from auth.users u where u.id = profiles.id;
update public.profiles set full_name = 'Rosa Santos', phone_e164 = '+639171234567', privacy_consent_at = now()
  where id = 'c0000000-0000-0000-0000-000000000001';
update public.profiles set full_name = 'Ben Cruz', privacy_consent_at = now() where id = 'c0000000-0000-0000-0000-000000000002';
update public.profiles set is_admin = true where id = 'ad000000-0000-0000-0000-000000000001';

insert into public.companies (id, type, legal_name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'installer', 'Alpha Solar', 'alpha'),
  ('a2000000-0000-0000-0000-000000000000', 'installer', 'Beta Solar', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001', 'owner'),
  ('a2000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000001', 'owner');
insert into public.customer_profiles (id, owner_id, address, city, province)
values ('cf000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', '12 Mabini St', 'Cabuyao', 'Laguna');
insert into public.leads (id, company_id, customer_profile_id, full_name, stage) values
  ('11000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'cf000000-0000-0000-0000-000000000001', 'Rosa Santos', 'won');
insert into public.quotes (id, company_id, lead_id, valid_until, margin_pct, vat, milestones, status)
values ('9a000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000001',
  current_date + 10, 20, true, '[]', 'sent');
insert into public.proposals (id, company_id, quote_id, lead_id, token_hash, snapshot, snapshot_hash, expires_at)
values ('9b000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', '9a000000-0000-0000-0000-000000000001',
  '11000000-0000-0000-0000-000000000001', 'x',
  '{"options":[{"position":1,"name":"Grid-tied 6 kWp","totalCentavos":35000000}]}', 'h', now() + interval '10 days');

-- Housing fund: 9%, 5 years, 10% down, ₱10,000–₱2,000,000. Bank: min ₱400,000. Stale: checked 61 days ago.
insert into public.lender_products (id, lender, product_name, product_type, annual_rate_pct, term_years_options,
  min_loan_centavos, max_loan_centavos, min_down_pct, fees_pct, borrower_types, required_documents, membership_required,
  source_url, checked_on, active) values
  ('70000000-0000-0000-0000-000000000001', 'Housing Fund', 'Home improvement', 'government_fund', 9, '{5}',
    1000000, 200000000, 10, 0, '{employed,ofw}', '{Valid ID,Payslips}', 'Fund member', 'https://fund.test/hi', current_date - 5, true),
  ('70000000-0000-0000-0000-000000000002', 'Bank', 'Solar loan', 'green_solar', 8, '{5,10}',
    40000000, 500000000, 0, 1, '{}', '{}', null, 'https://bank.test/solar', current_date, true),
  ('70000000-0000-0000-0000-000000000003', 'Old Bank', 'Personal loan', 'personal', 14, '{3}',
    0, 100000000, 0, 2, '{}', '{}', null, 'https://old.test', current_date - 61, true),
  ('70000000-0000-0000-0000-000000000004', 'Off Bank', 'Paused loan', 'personal', 14, '{3}',
    0, 100000000, 0, 2, '{}', '{}', null, 'https://off.test', current_date, false);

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
create function pg_temp.err(stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  begin execute stmt; exception when others then m := sqlerrm; end;
  return m;
end $$;
create temp table t (k text primary key, v text);
grant all on t to authenticated, anon, service_role;

-- ---------------------------------------------------------------- products: dated, stale hidden
select is(pg_temp.val_as(null, $q$select string_agg(lender, ',' order by lender) from public.lender_products$q$),
  'Bank,Housing Fund', 'visitors see active products checked in the last 60 days only');
update public.lender_products set checked_on = current_date - 60 where lender = 'Old Bank';
select is(pg_temp.val_as(null, $q$select count(*)::text from public.lender_products where lender = 'Old Bank'$q$), '1',
  'a product checked exactly 60 days ago still shows');
update public.lender_products set checked_on = current_date - 61 where lender = 'Old Bank';
select is(pg_temp.val_as(null, $q$select count(*)::text from public.lender_products where lender = 'Old Bank'$q$), '0',
  'one day later it is hidden');
select is(pg_temp.val_as('ad000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.lender_products$q$), '4',
  'admins see every product, stale and paused too');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.admin_mark_product_checked('70000000-0000-0000-0000-000000000003')$q$),
  'admins only', 'companies cannot re-date a product');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', $q$select public.admin_mark_product_checked('70000000-0000-0000-0000-000000000003')$q$),
  'ok', 'an admin marks it checked today');
select is(pg_temp.val_as(null, $q$select checked_on::text from public.lender_products where lender = 'Old Bank'$q$),
  current_date::text, 'and it shows again with today''s date');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$update public.lender_products set annual_rate_pct = 1$q$),
  'permission denied for table lender_products', 'nobody edits products directly');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', $q$select public.admin_save_lender_product(null,
  '{"lender":"New","product_name":"Loan","product_type":"personal","annual_rate_pct":12,"term_years_options":[3],"min_loan_centavos":0,"max_loan_centavos":100,"source_url":"https://x.test","checked_on":"2099-01-01"}')$q$),
  'checked-on date cannot be in the future', 'checked-on dates cannot be in the future');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', format($q$select public.admin_save_lender_product(null,
  '{"lender":"New","product_name":"Loan","product_type":"personal","annual_rate_pct":12,"term_years_options":[3],"min_loan_centavos":0,"max_loan_centavos":100,"source_url":"http://x.test","checked_on":"%s"}')$q$, current_date)),
  'new row for relation "lender_products" violates check constraint "lender_products_source_ok"', 'sources are https links');
select is(pg_temp.val_as('ad000000-0000-0000-0000-000000000001', format($q$select (public.admin_save_lender_product(null,
  '{"lender":"New Bank","product_name":"Green","product_type":"green_solar","annual_rate_pct":7.5,"fixed_years":5,"term_years_options":[5,10],"min_loan_centavos":0,"max_loan_centavos":100000000,"borrower_types":["employed"],"required_documents":["ID"],"source_url":"https://new.test","checked_on":"%s","referral_fee_note":"VServe gets 1%% of the loan from New Bank"}') is not null)::text$q$, current_date)),
  'true', 'admins add products');
select is((select count(*)::text from public.audit_log where entity = 'lender_products'), '2', 'product changes are audited');

-- ---------------------------------------------------------------- applications
create function pg_temp.apply(uid uuid, product text, price bigint, term int, proposal text, opt int, emp text,
  consent boolean) returns text language sql as $$
  select pg_temp.err_as(uid, format($q$insert into t select 'app', public.submit_loan_application(%L, %s, %s, %L, %s, %L,
    '40k_70k', 4500000, 1200000, 'MID 1234-5678-9012', '{Valid ID,Not on the list}', %L)::text
    on conflict (k) do update set v = excluded.v$q$, product, price, term, proposal, coalesce(opt::text, 'null'), emp, consent));
$$;
select is(pg_temp.err_as(null, $q$select public.submit_loan_application('70000000-0000-0000-0000-000000000001', 29000000, 5, null, null, 'employed', null, null, null, null, null, true)$q$),
  'permission denied for function submit_loan_application', 'visitors cannot apply');
select is(pg_temp.apply('c0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', 29000000, 5, null, null, 'employed', false),
  'tick the consent box to send your application', 'consent is required');
update public.lender_products set checked_on = current_date - 61 where lender = 'Old Bank';
select is(pg_temp.apply('c0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000003', 29000000, 3, null, null, 'employed', true),
  'this loan is not available', 'stale products cannot be applied for');
select is(pg_temp.apply('c0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', 29000000, 7, null, null, 'employed', true),
  'choose one of the offered terms', 'only the offered terms');
select is(pg_temp.apply('c0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', 29000000, 5, null, null, 'business', true),
  'this loan is not open to your type of work', 'borrower types are checked');
select is(pg_temp.apply('c0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000002', 29000000, 5, null, null, 'employed', true),
  'not eligible: minimum loan ₱400,000', 'loan size is checked, with the reason');
select is(pg_temp.apply('c0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', 29000000, 5, null, null, 'employed', true),
  'ok', 'a customer applies');
select is((select down_centavos || '/' || loan_centavos || '/' || monthly_payment_centavos from public.loan_applications where id = (select v from t where k = 'app')::uuid),
  '2900000/26100000/541793', '10% down, and ₱5,417.93 (₱5,418) a month over 5 years at 9% (mockup C4)');
select is((select array_to_string(documents_ready, ',') from public.loan_applications where id = (select v from t where k = 'app')::uuid),
  'Valid ID', 'only documents on the product''s list are kept');
select is((select product ->> 'checked_on' from public.loan_applications where id = (select v from t where k = 'app')::uuid),
  (current_date - 5)::text, 'the application keeps the rate''s checked-on date');
select is(pg_temp.apply('c0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', 29000000, 5, null, null, 'employed', true),
  'you already have an open application for this loan', 'one open application per loan');
insert into t values ('app1', (select v from t where k = 'app'));

-- ---------------------------------------------------------------- encryption at rest
select ok((select income_enc is not null and debts_enc is not null and membership_enc is not null and income_range_enc is not null
  from public.loan_applications where id = (select v from t where k = 'app1')::uuid), 'financial fields are stored');
select ok((select position('4500000' in encode(income_enc, 'escape')) = 0 and position('MID' in encode(membership_enc, 'escape')) = 0
    and position('40k' in encode(income_range_enc, 'escape')) = 0
  from public.loan_applications where id = (select v from t where k = 'app1')::uuid), 'stored bytes do not contain the plain values');
select is(pg_temp.err('select extensions.pgp_sym_decrypt(income_enc, ''wrong key'') from public.loan_applications'),
  'Wrong key or corrupt data', 'the data cannot be read without the key');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select income_enc from public.loan_applications$q$),
  'permission denied for table loan_applications', 'the customer cannot read the encrypted columns directly');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', $q$select income_enc from public.loan_applications$q$),
  'permission denied for table loan_applications', 'nor can admins');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.finance_key()$q$),
  'permission denied for function finance_key', 'nobody reads the key over the API');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select income_centavos || '/' || debts_centavos || '/' || membership || '/' || income_range from public.my_loan_applications()$q$),
  '4500000/1200000/MID 1234-5678-9012/40k_70k', 'the customer sees their own details');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.my_loan_applications()$q$), '0',
  'another customer sees nothing');

-- ---------------------------------------------------------------- proposal link, company view, contract gate
select is(pg_temp.apply('c0000000-0000-0000-0000-000000000002', '70000000-0000-0000-0000-000000000002', 50000000, 5, '9b000000-0000-0000-0000-000000000001', 1, 'employed', true),
  'proposal not found', 'nobody applies against someone else''s proposal');
select is(pg_temp.apply('c0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000002', 1, 10, '9b000000-0000-0000-0000-000000000001', 1, 'employed', true),
  'not eligible: minimum loan ₱400,000', 'the price comes from the proposal (₱350,000), not the form');
update public.lender_products set min_loan_centavos = 0 where lender = 'Bank';
select is(pg_temp.apply('c0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000002', 1, 10, '9b000000-0000-0000-0000-000000000001', 1, 'employed', true),
  'ok', 'a loan for a proposal');
insert into t values ('app2', (select v from t where k = 'app'));
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select lender || ':' || status from public.lead_financing('11000000-0000-0000-0000-000000000001')$q$),
  'Bank:submitted', 'the company sees the loan status on its lead');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.loan_applications$q$), '0',
  'but not the application itself');
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.lead_financing('11000000-0000-0000-0000-000000000001')$q$), '0',
  'another company sees nothing');
select is(pg_temp.err($q$update public.leads set stage = 'contract' where id = '11000000-0000-0000-0000-000000000001'$q$),
  'a loan application is still pending: wait for the lender, or the customer can choose to go ahead without it',
  'no contract while the loan is pending');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.proceed_without_loan(%L)$q$, (select v from t where k = 'app2'))),
  'ok', 'the customer chooses to go ahead');
select is(pg_temp.err($q$update public.leads set stage = 'contract' where id = '11000000-0000-0000-0000-000000000001'$q$),
  'ok', 'then the contract can start');

-- ---------------------------------------------------------------- admin status flow and package
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', format($q$select public.admin_loan_package(%L)$q$, (select v from t where k = 'app1'))),
  'admins only', 'companies cannot open the lender package');
select is(pg_temp.val_as('ad000000-0000-0000-0000-000000000001', format($q$select (p ->> 'income_centavos') || '/' || (p -> 'contact' ->> 'phone') || '/' || (p -> 'property' ->> 'city') from public.admin_loan_package(%L) p$q$, (select v from t where k = 'app1'))),
  '4500000/+639171234567/Cabuyao', 'admins see the full package for the lender');
select is((select count(*)::text from public.audit_log where action = 'loan_package_viewed'), '1', 'opening the package is logged');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', format($q$select public.admin_set_loan_status(%L, 'approved', null)$q$, (select v from t where k = 'app1'))),
  'cannot move from submitted to approved', 'statuses follow the order');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', format($q$select public.admin_set_loan_status(%L, 'sent', null)$q$, (select v from t where k = 'app1'))),
  'ok', 'sent to the lender');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', format($q$select public.admin_set_loan_status(%L, 'declined', null)$q$, (select v from t where k = 'app1'))),
  'add a short note for the customer', 'a decline needs a note');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', format($q$select public.admin_set_loan_status(%L, 'declined', 'Income below the lender''s minimum')$q$, (select v from t where k = 'app1'))),
  'ok', 'declined with a note');
select is((select count(*)::text from public.notifications where profile_id = 'c0000000-0000-0000-0000-000000000001' and kind like 'loan_%'), '4',
  'the customer is told at each step (2 applications, sent, declined)');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.withdraw_loan_application(%L)$q$, (select v from t where k = 'app1'))),
  'this application is closed', 'a closed application cannot be withdrawn');

-- ---------------------------------------------------------------- retention (6 months after closing)
update public.loan_applications set closed_at = now() - interval '5 months' where id = (select v from t where k = 'app1')::uuid;
select is((select public.finance_tick()::text), '0', 'kept for 6 months after closing');
update public.loan_applications set closed_at = now() - interval '6 months 1 day' where id = (select v from t where k = 'app1')::uuid;
select is((select public.finance_tick()::text), '1', 'then wiped');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select purged::text || '/' || coalesce(income_centavos::text, '-') || '/' || status from public.my_loan_applications() where id = %L$q$, (select v from t where k = 'app1'))),
  'true/-/declined', 'the status record stays without the financial details');

select * from finish();
rollback;
