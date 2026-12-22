-- Prompt 18 part 2: referral codes, attribution, opt-in, tiers, the installer's last payment, reversal, payouts.
begin;
create extension if not exists pgtap with schema extensions;
select plan(59);

insert into auth.users (id, email) values
  ('99000000-0000-0000-0000-000000000001', 'staff@vserve.test'),
  ('c0000000-0000-0000-0000-000000000009', 'ana@customer.test'),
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
update public.profiles set is_admin = true where id = '99000000-0000-0000-0000-000000000001';
update public.profiles set full_name = 'Ana Cruz', phone_e164 = '+639170000009' where id = 'c0000000-0000-0000-0000-000000000009';

-- One accepted 300,000 job (battery 50,000) for Rosa per call, in three stages.
create function pg_temp.job(n integer) returns void language plpgsql as $$
declare
  l uuid := ('11000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
  q uuid := ('9a000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
  p uuid := ('9b000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
  a uuid := ('9c000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
begin
  insert into public.leads (id, company_id, full_name, customer_profile_id) values (l, 'b1000000-0000-0000-0000-000000000000', 'Rosa', 'cf000000-0000-0000-0000-000000000001');
  insert into public.quotes (id, company_id, lead_id, valid_until, margin_pct, vat, milestones, status) values (q, 'b1000000-0000-0000-0000-000000000000', l, current_date + 20, 20, true, '[]', 'accepted');
  insert into public.quote_options (quote_id, company_id, position, name, system_type, total_centavos, battery_centavos) values (q, 'b1000000-0000-0000-0000-000000000000', 1, '6 kWp', 'hybrid', 30000000, 5000000);
  insert into public.proposals (id, company_id, quote_id, lead_id, token_hash, snapshot, snapshot_hash, status, expires_at) values (p, 'b1000000-0000-0000-0000-000000000000', q, l, 'h' || n,
    '{"options":[{"position":1,"name":"6 kWp","milestones":[{"label":"Contract","pct":30,"amountCentavos":9000000},{"label":"Delivery","pct":60,"amountCentavos":18000000},{"label":"Commissioning","pct":10,"amountCentavos":3000000}]}]}', 'x', 'accepted', now() + interval '20 days');
  insert into public.acceptances (id, company_id, proposal_id, option_position, option_name, full_name, version_hash) values (a, 'b1000000-0000-0000-0000-000000000000', p, 1, '6 kWp', 'Rosa', 'x');
  insert into public.contracts (id, company_id, lead_id, proposal_id, acceptance_id) values (('9d000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'b1000000-0000-0000-0000-000000000000', l, p, a);
end $$;
-- Pays and settles one stage through the real settlement.
create function pg_temp.stage(n integer, s integer, refund bigint) returns void language plpgsql as $$
declare
  c uuid := gen_random_uuid();
  m uuid := gen_random_uuid();
  amt bigint := (array[9000000, 18000000, 3000000])[s];
begin
  insert into public.charges (id, kind, payer_id, amount_centavos, description, expires_at, status, provider_payment_id) values (c, 'milestone', 'c0000000-0000-0000-0000-000000000001', amt, 'Stage', now(), 'paid', 'pay_' || c);
  insert into public.project_milestones (id, contract_id, company_id, position, label, pct, amount_centavos, status, charge_id)
  values (m, ('9d000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'b1000000-0000-0000-0000-000000000000', s, 'Stage ' || s, 10, amt, 'paid', c);
  perform public.settle_sale('milestone', m, refund, 'test refund');
end $$;
insert into public.customer_profiles (id, owner_id, address, city) values
  ('cf000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', '12 Mabini St', 'Cabuyao'),
  ('cf000000-0000-0000-0000-000000000009', 'c0000000-0000-0000-0000-000000000009', '99 Rizal Ave', 'Calamba');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000009', $q$select public.get_referral_code()$q$),
  'codes are for customers with a finished installation and approved ambassadors', 'not everyone gets a code');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000009', $q$select public.apply_ambassador('hi')$q$),
  'tell us about yourself in 10 to 500 characters', 'say who you are');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000009', $q$select public.apply_ambassador('I run a solar group in Calamba')$q$),
  'ok', 'Ana applies');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000009', $q$select public.apply_ambassador('I run a solar group in Calamba')$q$),
  'you already applied', 'once');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.ambassador_applications$q$),
  '0', 'applications are private');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000009', $q$select public.admin_decide_ambassador('c0000000-0000-0000-0000-000000000009', true)$q$),
  'admins only', 'she cannot approve herself');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_decide_ambassador('c0000000-0000-0000-0000-000000000009', true)$q$),
  'ok', 'VServe approves');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000009', $q$select public.get_referral_code()$q$),
  'ok', 'now she gets a code');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000009', $q$select public.get_referral_code()$q$),
  'ANA-SOLAR', 'her name in it, the same every time');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.referral_codes$q$),
  '0', 'codes tables are private');
select is((select coalesce(public.record_referral_click('NOPE-SOLAR')::text, 'none'))::text,
  'none', 'unknown codes do nothing');
insert into t select 'click', public.record_referral_click(' ana-solar ')::text;
insert into t select 'old', public.record_referral_click('ANA-SOLAR')::text;
update public.referral_clicks set created_at = now() - interval '91 days' where id = (select v from t where k = 'old')::uuid;
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.referral_clicks$q$),
  '0', 'clicks are private');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select public.claim_referral((select v from t where k = 'old')::uuid)$q$),
  'expired', 'links last 90 days');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000009', $q$select public.claim_referral((select v from t where k = 'click')::uuid)$q$),
  'self', 'no referring yourself');
update public.profiles set phone_e164 = '+639170000009' where id = 'c0000000-0000-0000-0000-000000000001';
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select public.claim_referral((select v from t where k = 'click')::uuid)$q$),
  'self', 'nor with the same phone');
update public.profiles set phone_e164 = '+639171234567' where id = 'c0000000-0000-0000-0000-000000000001';
update public.customer_profiles set address = '99  Rizal ave.', city = 'CALAMBA' where owner_id = 'c0000000-0000-0000-0000-000000000001';
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select public.claim_referral((select v from t where k = 'click')::uuid)$q$),
  'self', 'nor at the same address');
update public.customer_profiles set address = '12 Mabini St', city = 'Cabuyao' where owner_id = 'c0000000-0000-0000-0000-000000000001';
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select public.claim_referral((select v from t where k = 'click')::uuid)$q$),
  'saved', 'a real friend is linked');
insert into public.referral_codes (id, profile_id, code, kind) values ('4c000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000002', 'BEN-SOLAR', 'ambassador');
insert into t select 'click2', public.record_referral_click('BEN-SOLAR')::text;
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select public.claim_referral((select v from t where k = 'click2')::uuid)$q$),
  'already', 'the first referrer wins');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.referral_attributions$q$),
  '0', 'attributions are private');
-- ---------------------------------------------------------------- opt-in and eligibility
select pg_temp.job(101);
select is((select count(*) from public.referrals)::text,
  '0', 'no reward from an installer who did not opt in');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000002', $q$select public.set_company_referrals('b1000000-0000-0000-0000-000000000000', true)$q$),
  'only the owner or an admin can change this', 'sales cannot opt in');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$select public.set_company_referrals('b1000000-0000-0000-0000-000000000000', true)$q$),
  'ok', 'the owner opts in');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.company_referral_settings$q$),
  '0', 'settings are private');
update public.company_referral_settings set enabled_at = now() + interval '1 minute';
select is((select coalesce(public.referral_for_contract('9d000000-0000-0000-0000-000000000101')::text, 'none'))::text,
  'none', 'jobs accepted before opting in are left out');
update public.company_referral_settings set enabled_at = now() - interval '1 hour';
update public.referral_attributions set clicked_at = now() + interval '1 minute';
select pg_temp.job(102);
select is((select count(*) from public.referrals)::text,
  '0', 'customers the installer already had are left out');
update public.referral_attributions set clicked_at = now() - interval '91 days';
select pg_temp.job(103);
select is((select count(*) from public.referrals)::text,
  '0', 'so are those who waited over 90 days');
update public.referral_attributions set clicked_at = now() - interval '1 day';
select pg_temp.job(n) from generate_series(1, 7) n;
select is((select count(*) || ':' || min(base_centavos) || ':' || min(status) from public.referrals)::text,
  '7:25000000:pending', 'the battery is not counted');
-- ---------------------------------------------------------------- tiers and the last stage payment
select pg_temp.stage(1, 1, 0);
select pg_temp.stage(1, 3, 0);
select is((select status from public.referrals where contract_id = '9d000000-0000-0000-0000-000000000001')::text,
  'pending', 'nothing until every stage is paid');
select pg_temp.stage(1, 2, 0);
select is((select pct || ':' || amount_centavos || ':' || status from public.referrals where contract_id = '9d000000-0000-0000-0000-000000000001')::text,
  '1.50:375000:held', '1.5% of 250,000');
select is((select gross_centavos || '-' || referral_centavos || '=' || amount_centavos from public.sale_payouts where referral_centavos > 0)::text,
  '18000000-375000=17625000', 'taken from the installer''s last payment');
select pg_temp.stage(n, s, 0) from generate_series(2, 6) n, generate_series(1, 3) s order by n, s;
select is((select string_agg(pct::text, ',' order by contract_id) from public.referrals where status = 'held')::text,
  '1.50,1.50,2.00,2.00,2.00,3.00', 'tier edges: 2 to 3 and 5 to 6');
select is((select round((select sum(amount_centavos) from public.referrals) / 25000000.0 * 250000, 2))::text,
  '30000.00', 'the total matches the calculator');
select pg_temp.stage(7, 1, 100);
select is((select status || ':' || reversed_reason from public.referrals where contract_id = '9d000000-0000-0000-0000-000000000007')::text,
  'reversed:Refund on the job', 'a refund on the job ends the reward');
select is(pg_temp.val_as('b1000000-0000-0000-0000-000000000001', $q$select (public.project_referral(id) ->> 'amountCentavos') from public.projects where contract_id = '9d000000-0000-0000-0000-000000000001'$q$),
  '375000', 'the installer sees the reward');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select coalesce((select public.project_referral(p.id)::text from public.projects p limit 1), 'none')$q$),
  'none', 'others do not');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.referrals$q$),
  '0', 'the friend cannot read referrals');
-- ---------------------------------------------------------------- approval, payout, reversal
select is((select public.referrals_tick())::text,
  '0', '14 days to wait');
update public.referrals set approve_at = now() - interval '1 minute' where status = 'held';
select is((select public.referrals_tick())::text,
  '0', 'and the system must be commissioned');
update public.projects set commissioned_at = now() where contract_id::text like '9d000000-0000-0000-0000-00000000000%';
select is((select public.referrals_tick())::text,
  '6', 'then rewards are approved');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000009', $q$select (public.my_referrals() ->> 'balanceCentavos') || ':' || jsonb_array_length(public.my_referrals() -> 'referrals')$q$),
  '3000000:10', 'Ana sees her balance; jobs linked late are picked up');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000009', $q$select (public.my_referrals()::text ilike '%rosa%')::text$q$),
  'false', 'but not who her friend is');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select public.get_referral_code()$q$),
  'ROSA-SOLAR', 'a customer with a finished system gets a code too');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_reverse_referral((select id from public.referrals where contract_id = '9d000000-0000-0000-0000-000000000006'), 'Duplicate household')$q$),
  'ok', 'staff reverse one');
select is((select amount_centavos || ':' || (referral_id is not null) from public.sale_payouts where referral_id is not null)::text,
  '750000:true', 'the installer gets it back');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_sales_queue()$q$),
  'ok', 'and it is in the payout list');
select is(pg_temp.val_as('99000000-0000-0000-0000-000000000001', $q$select count(*)::text from jsonb_array_elements(public.admin_sales_queue() -> 'payouts') x where x ->> 'label' = 'Referral reward returned'$q$),
  '1', 'with its own label');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000009', $q$select public.set_referral_payout_details('gcash', null, 'Ana Cruz', '12345')$q$),
  'check the account number', 'a GCash number has 11 digits');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000009', $q$select public.set_referral_payout_details('gcash', null, 'Ana Cruz', '09170000009')$q$),
  'ok', 'details saved');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.referral_payout_details$q$),
  '0', 'details are private');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.referral_payout_details$q$),
  '0', 'from companies too');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000009', $q$select public.admin_pay_referrer('c0000000-0000-0000-0000-000000000009', 'GC 1')$q$),
  'admins only', 'only staff pay');
select is(pg_temp.val_as('99000000-0000-0000-0000-000000000001', $q$select (q -> 'payouts' -> 0 ->> 'amountCentavos') || ':' || (q -> 'payouts' -> 0 ->> 'accountNumber') from public.admin_referral_queue() q$q$),
  '2250000:09170000009', 'staff see what to send and where');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_pay_referrer('c0000000-0000-0000-0000-000000000009', 'GCash 881')$q$),
  'ok', 'paid');
select is((select amount_centavos from public.referral_payouts)::text,
  '2250000', 'the payout is on record');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.referral_payouts$q$),
  '0', 'payouts are private');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_pay_referrer('c0000000-0000-0000-0000-000000000009', 'GCash 882')$q$),
  'below the smallest payout', 'not twice, and not under 500 pesos');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_reverse_referral((select id from public.referrals where contract_id = '9d000000-0000-0000-0000-000000000001'), 'Job refunded in cash')$q$),
  'ok', 'one is reversed after it was paid');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000009', $q$select public.my_referrals() ->> 'balanceCentavos'$q$),
  '-375000', 'it comes off the next payout');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_reverse_referral((select id from public.referrals where contract_id = '9d000000-0000-0000-0000-000000000001'), 'Job refunded in cash')$q$),
  'this reward is already reversed', 'once');

select * from finish();
rollback;
