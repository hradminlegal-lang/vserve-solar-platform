-- Prompt 15: proposal requests, matching, credits, masked cards, races, expiry, acceptance, reviews.
begin;
create extension if not exists pgtap with schema extensions;
select plan(48);

insert into auth.users (id, email) values
  ('c0000000-0000-0000-0000-000000000001', 'rosa@customer.test'),
  ('a1000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('a1000000-0000-0000-0000-000000000002', 'engineer@a.test'),
  ('a2000000-0000-0000-0000-000000000001', 'owner@b.test'),
  ('a3000000-0000-0000-0000-000000000001', 'owner@c.test'),
  ('a8000000-0000-0000-0000-000000000001', 'owner@h.test'),
  ('ad000000-0000-0000-0000-000000000001', 'admin@vserve.test');
update public.profiles set email = u.email from auth.users u where u.id = profiles.id;
update public.profiles set full_name = 'Rosa Santos', phone_e164 = '+639171234567', privacy_consent_at = now()
  where id = 'c0000000-0000-0000-0000-000000000001';
update public.profiles set is_admin = true where id = 'ad000000-0000-0000-0000-000000000001';

-- A: Pro, B: Basic, C: Verified, H: Basic (spare); D unverified, E other city, F distributor, G not accepting.
insert into public.companies (id, type, legal_name, slug, cities, verification_level) values
  ('a1000000-0000-0000-0000-000000000000', 'installer', 'Alpha Solar', 'alpha', '{Cabuyao,Calamba}', 'unverified'),
  ('a2000000-0000-0000-0000-000000000000', 'installer', 'Beta Solar', 'beta', '{cabuyao}', 'unverified'),
  ('a3000000-0000-0000-0000-000000000000', 'epc', 'Gamma Solar', 'gamma', '{Cabuyao}', 'unverified'),
  ('a4000000-0000-0000-0000-000000000000', 'installer', 'Delta Solar', 'delta', '{Cabuyao}', 'unverified'),
  ('a5000000-0000-0000-0000-000000000000', 'installer', 'Echo Solar', 'echo', '{Cebu City}', 'unverified'),
  ('a6000000-0000-0000-0000-000000000000', 'distributor', 'Foxtrot Parts', 'foxtrot', '{Cabuyao}', 'unverified'),
  ('a7000000-0000-0000-0000-000000000000', 'installer', 'Golf Solar', 'golf', '{Cabuyao}', 'unverified'),
  ('a8000000-0000-0000-0000-000000000000', 'installer', 'Hotel Solar', 'hotel', '{Cabuyao}', 'unverified');
update public.companies set verification_level = 'pro' where slug = 'alpha';
update public.companies set verification_level = 'basic' where slug in ('beta', 'echo', 'foxtrot', 'golf', 'hotel');
update public.companies set verification_level = 'verified' where slug = 'gamma';
update public.companies set rating_avg = 4.9, rating_count = 30 where slug = 'hotel';
insert into public.company_marketplace (company_id, accepting) values ('a7000000-0000-0000-0000-000000000000', false);
insert into public.company_members (company_id, profile_id, role) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001', 'owner'),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000002', 'engineer'),
  ('a2000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000001', 'owner'),
  ('a3000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000001', 'owner'),
  ('a8000000-0000-0000-0000-000000000000', 'a8000000-0000-0000-0000-000000000001', 'owner');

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

-- ---------------------------------------------------------------- credits
select is((select balance::text from public.lead_credit_balances where company_id = 'a2000000-0000-0000-0000-000000000000'), '5',
  'reaching Basic gives 5 starter credits');
update public.companies set verification_level = 'verified' where slug = 'beta';
update public.companies set verification_level = 'basic' where slug = 'beta';
select is((select count(*)::text from public.lead_credits where company_id = 'a2000000-0000-0000-0000-000000000000'), '1', 'only once');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.grant_lead_credits('a1000000-0000-0000-0000-000000000000', 100, 'free')$q$),
  'admins only', 'companies cannot give themselves credits');
select is(pg_temp.val_as('ad000000-0000-0000-0000-000000000001', $q$select public.grant_lead_credits('a1000000-0000-0000-0000-000000000000', 10, 'Launch promo')$q$),
  '15', 'VServe tops up by hand');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', $q$select public.grant_lead_credits('a1000000-0000-0000-0000-000000000000', -16, 'fix')$q$),
  'no lead credits left', 'credits never go negative');
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', $q$select count(*) from public.lead_credits$q$), '1', 'a company sees only its own credits');

-- ---------------------------------------------------------------- profile and request
insert into public.customer_profiles (id, owner_id, address, location, barangay, city, province, roof_type, monthly_kwh, goals, budget_centavos)
values ('cf000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', '12 Mabini St',
  extensions.st_setsrid(extensions.st_makepoint(121.12, 14.27), 4326)::extensions.geography, 'Pulo', 'Cabuyao', 'Laguna',
  'metal', '{500,520,480}', '{"goal":"save","timeline_months":3}', 30000000);
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select array_to_string(public.profile_missing('cf000000-0000-0000-0000-000000000001'), ',')$q$),
  'roof check', 'the satellite roof check is required');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.create_proposal_request('')$q$),
  'profile incomplete: roof check', 'no request without it');
insert into public.roof_checks (customer_profile_id, location, source, imagery_quality, max_panels, est_kwp, est_annual_kwh)
values ('cf000000-0000-0000-0000-000000000001', extensions.st_setsrid(extensions.st_makepoint(121.12, 14.27), 4326)::extensions.geography,
  'solar_api', 'MEDIUM', 18, 10.8, 14000);
insert into t select 'req', pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select public.create_proposal_request('Please call after 5 pm')$q$);
select isnt((select v from t where k = 'req'), null, 'request created');
select is((select string_agg(c.slug, ',' order by i.slot) from public.request_invites i join public.companies c on c.id = i.company_id),
  'alpha,gamma,hotel', 'up to 3 companies: Pro, then Verified, then the best-rated Basic; unverified, other cities, distributors and paused companies left out');
select is((select reasons ->> 'area' from public.request_invites where company_id = 'a1000000-0000-0000-0000-000000000000'), 'city',
  'each invite stores why the company was chosen');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.create_proposal_request('')$q$),
  'you already have an open request', 'one open request at a time');
select is((select count(*)::text from public.notifications where kind = 'request_new'), '3', 'each invited company''s owner is emailed');

-- ---------------------------------------------------------------- masking
insert into t select 'ia', id from public.request_invites where company_id = 'a1000000-0000-0000-0000-000000000000';
insert into t select 'ig', id from public.request_invites where company_id = 'a3000000-0000-0000-0000-000000000000';
insert into t select 'ih', id from public.request_invites where company_id = 'a8000000-0000-0000-0000-000000000000';
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*) from public.proposal_requests$q$), '0',
  'companies cannot read the request row');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*) from public.customer_profiles$q$), '0',
  'nor the customer profile before accepting');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001',
  $q$select (card ? 'address')::text || (card::text like '%Rosa%')::text || (card::text like '%917%')::text || (card::text like '%Mabini%')::text
     from public.my_request_invites('a1000000-0000-0000-0000-000000000000')$q$), 'falsefalsefalsefalse',
  'the card has no name, phone or street address');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select card ->> 'barangay' || ', ' || (card ->> 'city') || ' · ' || (card #>> '{roof,est_kwp}')
     from public.my_request_invites('a1000000-0000-0000-0000-000000000000')$q$), 'Pulo, Cabuyao · 10.800',
  'it shows the area, usage and roof check');
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', $q$select count(*) from public.my_request_invites('a1000000-0000-0000-0000-000000000000')$q$),
  '0', 'other companies cannot read another company''s cards');

-- ---------------------------------------------------------------- accept (one per invite, credits)
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000002', format('select public.respond_request_invite(%L, true, null)', (select v from t where k = 'ia'))),
  'only the owner, an admin or sales can answer requests', 'engineers cannot spend credits');
insert into t select 'lead_a', pg_temp.val_as('a1000000-0000-0000-0000-000000000001', format('select public.respond_request_invite(%L, true, null)', (select v from t where k = 'ia')));
select is((select source::text || ':' || full_name || ':' || phone_e164 from public.leads where id = (select v from t where k = 'lead_a')::uuid),
  'marketplace:Rosa Santos:+639171234567', 'accepting unlocks the contact details as a marketplace lead');
select is((select balance::text from public.lead_credit_balances where company_id = 'a1000000-0000-0000-0000-000000000000'), '14', 'it costs 1 credit');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', format('select public.respond_request_invite(%L, true, null)', (select v from t where k = 'ia'))),
  'this request is no longer open', 'a second accept of the same invite fails');
select is((select count(*)::text from public.lead_credits where invite_id = (select v from t where k = 'ia')::uuid), '1', 'and is never charged twice');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*) from public.customer_profiles$q$), '1',
  'the profile is shared with the company that accepted');
select is((select count(*)::text from public.notifications where kind = 'request_accepted' and profile_id = 'c0000000-0000-0000-0000-000000000001'), '1',
  'the customer is told');

-- Hotel has no credits left: the accept fails and nothing is created.
update public.lead_credit_balances set balance = 0 where company_id = 'a8000000-0000-0000-0000-000000000000';
select is(pg_temp.err_as('a8000000-0000-0000-0000-000000000001', format('select public.respond_request_invite(%L, true, null)', (select v from t where k = 'ih'))),
  'no lead credits left', 'no credits, no lead');
select is((select count(*)::text from public.leads where company_id = 'a8000000-0000-0000-0000-000000000000'), '0', 'nothing half-done');

-- Decline: the slot goes to the next company, once.
select is(pg_temp.err_as('a3000000-0000-0000-0000-000000000001', format('select public.respond_request_invite(%L, false, %L)', (select v from t where k = 'ig'), 'Fully booked')),
  'ok', 'Gamma declines');
select is((select c.slug from public.request_invites i join public.companies c on c.id = i.company_id where i.replaces = (select v from t where k = 'ig')::uuid),
  'beta', 'Beta gets the slot');
insert into t select 'ib', id from public.request_invites where company_id = 'a2000000-0000-0000-0000-000000000000';
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', format('select public.respond_request_invite(%L, false, null)', (select v from t where k = 'ib'))),
  'ok', 'Beta declines too');
select is((select count(*)::text from public.request_invites), '4', 'a replacement is not replaced again');

-- Expiry after 24 hours: Hotel's invite expires and is replaced (no company is left, so none is added).
update public.request_invites set expires_at = now() - interval '1 minute' where id = (select v from t where k = 'ih')::uuid;
select is(public.requests_tick(), 1, 'the timer expires old invites');
select is((select status from public.request_invites where id = (select v from t where k = 'ih')::uuid), 'expired', 'expired after 24 hours');
select is(pg_temp.err_as('a8000000-0000-0000-0000-000000000001', format('select public.respond_request_invite(%L, true, null)', (select v from t where k = 'ih'))),
  'this request is no longer open', 'an expired invite cannot be accepted');

-- ---------------------------------------------------------------- proposals and acceptance
insert into public.quotes (id, company_id, lead_id, valid_until, margin_pct, vat, milestones, status)
values ('9a000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', (select v from t where k = 'lead_a')::uuid,
  current_date + 10, 20, true, '[]', 'sent');
insert into public.proposals (id, company_id, quote_id, lead_id, token_hash, snapshot, snapshot_hash, expires_at)
values ('9b000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', '9a000000-0000-0000-0000-000000000001',
  (select v from t where k = 'lead_a')::uuid, 'x', '{"options":[{"position":1,"name":"Grid-tied 6 kWp"}]}', 'h', now() + interval '10 days');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select string_agg(company_slug || ':' || coalesce(proposal_status, '-'), ',') from public.request_proposals(%L)$q$,
  (select v from t where k = 'req'))), 'alpha:sent,gamma:-,beta:-,hotel:-', 'the customer sees each company and its proposal');
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', format($q$select count(*) from public.request_proposals(%L)$q$, (select v from t where k = 'req'))),
  '0', 'only the customer');
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', $q$select public.get_request_proposal('9b000000-0000-0000-0000-000000000001') ->> 'state'$q$),
  'not_found', 'others cannot open it');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.accept_request_proposal('9b000000-0000-0000-0000-000000000001', 1, 'Rosa Santos', true, null, null)$q$),
  'ok', 'the customer accepts while signed in');
select is((select status || ':' || (accepted_proposal_id is not null)::text from public.proposal_requests), 'accepted:true', 'the request is closed');
select is((select stage::text from public.leads where id = (select v from t where k = 'lead_a')::uuid), 'won', 'and the lead is Won');

-- ---------------------------------------------------------------- reviews
update public.leads set stage = 'commissioned' where id = (select v from t where k = 'lead_a')::uuid;
select isnt((select completed_at from public.request_invites where id = (select v from t where k = 'ia')::uuid), null,
  'Commissioned completes the job');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.submit_review(%L, 5, 'Great work, very tidy installers.', 6, null, null)$q$,
  (select v from t where k = 'ia'))), 'reviews are not open for this job', 'reviews open 14 days after completion');
update public.request_invites set completed_at = now() - interval '15 days' where id = (select v from t where k = 'ia')::uuid;
update public.profiles set created_at = now() - interval '30 days' where id = 'c0000000-0000-0000-0000-000000000001';
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.submit_review(%L, 4, 'Good job. Call me at 0917 123 4567 for referrals.', 6, 500000, 120000)$q$,
  (select v from t where k = 'ia'))), 'ok', 'the customer reviews');
select is((select status || ':' || array_to_string(flags, ',') from public.reviews), 'pending:contact_or_link', 'contact details are flagged for a person to check');
select is(pg_temp.val_as(null, $q$select count(*) from public.company_reviews('alpha')$q$), '0', 'not public until checked');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', $q$select public.moderate_review((select id from public.reviews), true, null)$q$), 'ok', 'VServe publishes it');
select is((select rating_avg::text || ':' || rating_count from public.companies where slug = 'alpha'), '4.00:1', 'the company rating updates');
select is(pg_temp.val_as(null, $q$select reviewer || ':' || rating from public.company_reviews('alpha')$q$), 'Rosa S.:4', 'public pages show first name and initial');

select * from finish();
rollback;
