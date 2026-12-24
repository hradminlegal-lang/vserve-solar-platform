-- Sample marketplace posts, customers, company profiles and reviews. Run seed.sql, workspace.sql, services.sql and
-- logins.sql first. Safe to run again: it also moves the dates ahead, because a post closes on its start date.
-- Everything shows a "Sample" label, and remove.sql takes it out together with the people and companies.
begin;
-- Three more sample customers. Banned, so nobody can sign in as them, and with no notice address.
insert into auth.users (id, email, created_at) values
  ('de000000-0000-4000-8000-000000000006', 'demo-home@example.com', now()),
  ('de000000-0000-4000-8000-000000000007', 'demo-bakery@example.com', now()),
  ('de000000-0000-4000-8000-000000000008', 'demo-warehouse@example.com', now())
on conflict (id) do nothing;
do $u$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
    execute $q$update auth.users set instance_id = '00000000-0000-0000-0000-000000000000', aud = 'authenticated', role = 'authenticated', banned_until = '2100-01-01',
      confirmation_token = '', recovery_token = '', email_change_token_new = '', email_change = '', raw_app_meta_data = '{"provider": "email", "providers": ["email"]}',
      raw_user_meta_data = '{}', updated_at = now()
      where id in ('de000000-0000-4000-8000-000000000006', 'de000000-0000-4000-8000-000000000007', 'de000000-0000-4000-8000-000000000008')$q$;
  end if;
end $u$;
update public.profiles p set email = null, full_name = v.name, phone_e164 = null
from (values (6, 'Ella Ramos (Demo)'), (7, 'Bakery Owner (Demo)'), (8, 'Warehouse Owner (Demo)')) v(n, name)
where p.id = ('de000000-0000-4000-8000-00000000000' || v.n)::uuid;

-- What the sample companies say about themselves, with pictures of this site.
-- They take customers now: rank_companies and ask_company keep sample companies for sample customers.
insert into public.company_marketplace (company_id, accepting, about, serves)
select c.id, true, v.about, v.serves::text[]
from (values
  ('demo-rooftop-solar', 'Sample profile. We install on metal roofs in Laguna, from small homes to shops. One crew, one engineer, one person to call.', '{home,business}'),
  ('demo-bright-homes', 'Sample profile. Homes with batteries in Metro Manila. We show you the app before we leave.', '{home}'),
  ('demo-visayas-solar', 'Sample profile. Businesses, farms and warehouses in the Visayas.', '{business}'),
  ('demo-sun-trading', 'Sample profile. Panels and inverters, sent the day after you pay.', '{}'),
  ('demo-solar-supply', 'Sample profile. Batteries, rails and cables for installers.', '{}')
) v(slug, about, serves) join public.companies c on c.slug = v.slug
on conflict (company_id) do update set accepting = true, about = excluded.about, serves = excluded.serves;
insert into public.company_photos (company_id, path, caption, created_at)
select c.id, v.path, v.caption, now() - make_interval(mins => v.n)
from (values
  (1, 'demo-rooftop-solar', 'sample/house', 'Sample photo: home, 10 kWp'),
  (2, 'demo-rooftop-solar', 'sample/mounting', 'Sample photo: rails on a metal roof'),
  (3, 'demo-rooftop-solar', 'sample/crew', 'Sample photo: the crew after a finished job'),
  (4, 'demo-bright-homes', 'sample/redroof', 'Sample photo: home with a battery, 5 kWp'),
  (5, 'demo-visayas-solar', 'sample/sunset', 'Sample photo: business, 11 kWp')
) v(n, slug, path, caption) join public.companies c on c.slug = v.slug
where not exists (select 1 from public.company_photos f where f.company_id = c.id and f.path = v.path);

-- Job posts of sample companies.
insert into public.market_posts (id, author_id, company_id, service, details, declared_kwp, people, days, day_price_centavos, start_date, visit_window, address, location, contact_phone, city, province, on_board, created_at)
select v.id::uuid, 'de000000-0000-4000-8000-000000000005', c.id, v.service, v.details, v.kwp, v.people, v.days, v.pay, public.manila_today() + v.ahead, v.part, 'Sample address',
  extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography, '+639000000000', v.city, v.province, true, now() - make_interval(hours => v.ago)
from (values
  ('de000000-0000-4000-b000-000000000001', 'demo-rooftop-solar', 'crew', 'Metal roof, one floor. Bring your harness. Tools are there. We start at 7 in the morning.', 10.0, 4, 3, 120000::bigint, 45, 'morning', 'Biñan', 'Laguna', 121.08, 14.33, 5),
  ('de000000-0000-4000-b000-000000000002', 'demo-rooftop-solar', 'repair', 'Warranty visit: swap a 5 kW inverter. The new one is on site.', 5.0, 1, 1, 300000, 50, 'morning', 'Calamba', 'Laguna', 121.16, 14.21, 26),
  ('de000000-0000-4000-b000-000000000003', 'demo-bright-homes', 'crew', 'Two-floor house with a battery on the wall. Tell us your price for a day and what tools you have.', 6.0, 2, 2, null, 52, 'morning', 'Quezon City', 'Metro Manila', 121.04, 14.65, 50)
) v(id, slug, service, details, kwp, people, days, pay, ahead, part, city, province, lng, lat, ago) join public.companies c on c.slug = v.slug
on conflict (id) do update set start_date = excluded.start_date, status = 'open';

-- Repairs of the sample homeowner.
insert into public.market_posts (id, author_id, service, details, declared_kwp, start_date, visit_window, address, location, contact_phone, city, province, on_board, created_at)
select v.id::uuid, 'de000000-0000-4000-8000-000000000001', v.service, v.details, v.kwp, public.manila_today() + v.ahead, v.part, 'Sample address',
  extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography, '+639000000000', v.city, 'Laguna', true, now() - make_interval(hours => v.ago)
from (values
  ('de000000-0000-4000-b000-000000000011', 'repair', 'The inverter shows a red light. It started yesterday after the storm.', 5.0, 45, 'morning', 'Biñan', 121.08, 14.33, 3),
  ('de000000-0000-4000-b000-000000000012', 'diagnostics', 'The app stopped showing power. The panels are clean.', 3.0, 48, 'afternoon', 'Cabuyao', 121.13, 14.28, 20),
  ('de000000-0000-4000-b000-000000000013', 'inspection', 'Please check the roof and the cables before the rainy season.', 8.0, 55, 'morning', 'Santa Rosa', 121.11, 14.31, 44)
) v(id, service, details, kwp, ahead, part, city, lng, lat, ago)
on conflict (id) do update set start_date = excluded.start_date, status = 'open';

insert into public.market_answers (post_id, technician_id, day_price_centavos, note, created_at)
select v.post::uuid, t.id, coalesce(p.day_price_centavos, v.price), v.note, now() - make_interval(hours => v.ago)
from (values
  ('de000000-0000-4000-b000-000000000011', 'Tony Dela Cruz (Demo)', 180000::bigint, 'I can come in the morning. The price includes the check.', 2),
  ('de000000-0000-4000-b000-000000000011', 'Liza Aquino (Demo)', 220000, 'I bring a tester and the usual spare parts.', 1),
  ('de000000-0000-4000-b000-000000000013', 'Liza Aquino (Demo)', 250000, 'With a written report and photos.', 12),
  ('de000000-0000-4000-b000-000000000001', 'Liza Aquino (Demo)', null, 'I have my own harness.', 3),
  ('de000000-0000-4000-b000-000000000001', 'Demo Bright Homes Solar', null, 'We can send one person.', 2)
) v(post, name, price, note, ago)
join public.market_posts p on p.id = v.post::uuid join public.technicians t on t.display_name = v.name and t.licence_no = 'DEMO-0000'
on conflict (post_id, technician_id) do nothing;

-- Customers who want solar, shown in the marketplace.
insert into public.customer_profiles (id, owner_id, address, location, city, province, property_type, roof_type, utility, monthly_kwh, daytime_share_pct, goals, budget_centavos, financing_interest)
select ('de000000-0000-4000-c000-00000000000' || v.n)::uuid, ('de000000-0000-4000-8000-00000000000' || v.n)::uuid, 'Sample address',
  extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography, v.city, 'Laguna', v.kind, v.roof, 'Meralco', array[v.kwh]::numeric[], v.daytime,
  jsonb_build_object('goal', v.goal, 'timeline_months', v.months), v.budget, v.loan
from (values
  (6, 'Cabuyao', 121.13, 14.28, 'house', 'metal', 700, 45, 'save', 3, 35000000::bigint, true),
  (7, 'San Pedro', 121.05, 14.36, 'commercial', 'metal', 1150, 75, 'save', 3, 60000000, true),
  (8, 'Calamba', 121.16, 14.21, 'commercial', 'metal', 6400, 80, 'save', 6, 320000000, false)
) v(n, city, lng, lat, kind, roof, kwh, daytime, goal, months, budget, loan)
on conflict (id) do nothing;
insert into public.proposal_requests (id, owner_id, customer_profile_id, location, city, card, notes, on_board, created_at)
select ('de000000-0000-4000-a000-00000000000' || v.n)::uuid, p.owner_id, p.id, p.location, p.city, jsonb_build_object('city', p.city, 'province', p.province, 'property_type', p.property_type,
    'roof_type', p.roof_type, 'utility', p.utility, 'avg_monthly_kwh', p.monthly_kwh[1], 'daytime_share_pct', p.daytime_share_pct, 'goal', p.goals ->> 'goal',
    'timeline_months', (p.goals ->> 'timeline_months')::integer, 'budget_centavos', p.budget_centavos, 'financing_interest', p.financing_interest,
    'roof', jsonb_build_object('source', 'manual', 'est_kwp', v.kwp, 'max_panels', v.panels)), 'Sample request. ' || v.note, true, now() - make_interval(hours => v.ago)
from (values
  (6, 8.2, 14, 'We also want to know the price with a battery.', 7),
  (7, 12.9, 22, 'The ovens run from 4 in the morning.', 30),
  (8, 70.0, 120, 'Large flat roof. Please visit first.', 52)
) v(n, kwp, panels, note, ago) join public.customer_profiles p on p.id = ('de000000-0000-4000-c000-00000000000' || v.n)::uuid
on conflict (id) do nothing;
-- Two companies are already deciding about the house, so one place is left, and one about the bakery.
insert into public.request_invites (request_id, company_id, slot, status, rank, reasons, offered_at, expires_at)
select v.request::uuid, c.id, v.slot, 'offered', v.slot, jsonb_build_object('level', c.verification_level, 'area', 'city'), now() - interval '2 hours', now() + interval '60 days'
from (values
  ('de000000-0000-4000-a000-000000000006', 'demo-bright-homes', 1), ('de000000-0000-4000-a000-000000000006', 'demo-visayas-solar', 2),
  ('de000000-0000-4000-a000-000000000007', 'demo-bright-homes', 1)
) v(request, slug, slot) join public.companies c on c.slug = v.slug
on conflict (request_id, company_id) do nothing;

-- Two sample reviews, from the sample customer's own request (logins.sql).
insert into public.reviews (company_id, invite_id, reviewer_id, rating, body, system_kwp, status, reply, reply_at, created_at)
select i.company_id, i.id, r.owner_id, v.stars, v.body, 5.85, 'published', v.reply, case when v.reply is not null then now() end, now() - make_interval(days => v.ago)
from (values
  ('demo-rooftop-solar', 5, 'Sample review: on time, clean wiring, and they showed us the app before leaving.', 'Sample reply: thank you! Call us before your first cleaning.', 6),
  ('demo-bright-homes', 4, 'Sample review: good work and a clean roof. The permit took one week longer than they said.', null, 9)
) v(slug, stars, body, reply, ago) join public.companies c on c.slug = v.slug
join public.request_invites i on i.company_id = c.id and i.request_id = 'de000000-0000-4000-a000-000000000001' join public.proposal_requests r on r.id = i.request_id
on conflict (invite_id) do nothing;
delete from public.notifications where created_at = now() and (company_id in (select id from public.companies where slug like 'demo-%') or profile_id::text like 'de000000-0000-4000-8000-%');
commit;
select (select count(*) from public.market_posts) posts, (select count(*) from public.market_answers) answers, (select count(*) from public.proposal_requests where on_board) customers,
  (select count(*) from public.company_photos) photos, (select count(*) from public.reviews) reviews;
