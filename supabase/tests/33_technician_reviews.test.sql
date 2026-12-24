-- Technician reviews and the 5% fee.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);
create function pg_temp.run_as(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare m text;
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '{"role":"anon"}' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
  execute 'set local role ' || case when p_uid is null then 'anon' else 'authenticated' end;
  begin
    if p_sql ~* '^\s*select' then execute p_sql into m; else execute p_sql; m := 'ok'; end if;
  exception when others then m := 'ERR ' || sqlerrm; end;
  reset role;
  return m;
end $$;
insert into auth.users (id, email) values ('c1000000-0000-0000-0000-000000000001', 'rosa@c.test'), ('c2000000-0000-0000-0000-000000000001', 'ben@c.test'),
  ('a1000000-0000-0000-0000-000000000001', 'tony@t.test'), ('a2000000-0000-0000-0000-000000000001', 'liza@t.test'), ('90000000-0000-0000-0000-000000000001', 'admin@v.test'),
  ('b1000000-0000-0000-0000-000000000001', 'owner@hire.test');
update public.profiles set is_admin = true where id = '90000000-0000-0000-0000-000000000001';
update public.profiles set full_name = 'Rosa Santos', created_at = now() - interval '30 days' where id = 'c1000000-0000-0000-0000-000000000001';
update public.profiles set created_at = now() - interval '30 days' where id = 'b1000000-0000-0000-0000-000000000001';
insert into public.companies (id, type, legal_name, slug, verification_level) values ('b1000000-0000-0000-0000-000000000000', 'installer', 'Hire Solar', 'hire', 'basic');
insert into public.company_members (company_id, profile_id, role) values ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000001', 'owner');
insert into public.technicians (id, kind, profile_id, display_name, licence_type, licence_no, licence_expiry, base_location, base_city, status, listed, work) values
  ('d1000000-0000-0000-0000-000000000000', 'individual', 'a1000000-0000-0000-0000-000000000001', 'Tony', 'TESDA', 'T-111', current_date + 100, 'SRID=4326;POINT(121.12 14.27)', 'Cabuyao', 'approved', true, '{cleaning}'),
  ('d2000000-0000-0000-0000-000000000000', 'individual', 'a2000000-0000-0000-0000-000000000001', 'Liza', 'TESDA', 'T-222', current_date + 100, 'SRID=4326;POINT(121.13 14.28)', 'Cabuyao', 'approved', true, '{cleaning}');
insert into public.service_bookings (id, customer_id, company_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone, price_centavos, tech_centavos, technician_id, completed_at)
select ('e' || n || '000000-0000-0000-0000-000000000000')::uuid, cust::uuid, comp::uuid, 'cleaning', st, 4, '12 Mabini St', 'Cabuyao', 'SRID=4326;POINT(121.12 14.27)', current_date + d, 'morning', '+639171234567', 250000, 237500,
  'd1000000-0000-0000-0000-000000000000', case when st = 'completed' then now() - make_interval(days => ago) end
from (values (1, 'c1000000-0000-0000-0000-000000000001', null, 'completed', -1, 1), (2, 'c1000000-0000-0000-0000-000000000001', null, 'awaiting_approval', 0, 0),
  (3, 'c1000000-0000-0000-0000-000000000001', null, 'completed', -200, 181), (4, 'c2000000-0000-0000-0000-000000000001', null, 'completed', -1, 1),
  (5, 'b1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'completed', -1, 1), (6, 'c1000000-0000-0000-0000-000000000001', null, 'quote_requested', 5, 0)) v(n, cust, comp, st, d, ago);
\set rosa '''c1000000-0000-0000-0000-000000000001'''
\set ben '''c2000000-0000-0000-0000-000000000001'''
\set tony '''a1000000-0000-0000-0000-000000000001'''
\set liza '''a2000000-0000-0000-0000-000000000001'''
\set admin '''90000000-0000-0000-0000-000000000001'''
\set hirer '''b1000000-0000-0000-0000-000000000001'''

-- 5% everywhere
select is((select string_agg(price_centavos || '/' || tech_centavos, ' ' order by max_kwp) from public.service_prices where version = 2), '150000/142500 250000/237500 400000/380000', 'customers pay the same; technicians get 95%');
select is((select count(*)::int from public.service_prices where version = 1), 3, 'the old version stays, for bookings made with it');
select is(pg_temp.run_as(:admin, $q$select public.price_quote_request('e6000000-0000-0000-0000-000000000000', 300000, 1)::text$q$), '', 'VServe prices a job');
select is((select tech_centavos from public.service_bookings where id = 'e6000000-0000-0000-0000-000000000000'), 285000::bigint, 'the technician''s part is always 95%');
select is(pg_temp.run_as(:rosa, $q$select public.price_quote_request('e6000000-0000-0000-0000-000000000000', 300000, 1)::text$q$), 'ERR admins only', 'still admins only');

-- Who can review
select is(pg_temp.run_as(null, $q$select public.submit_technician_review('e1000000-0000-0000-0000-000000000000', 5, 'Very clean and on time, thank you.')$q$), 'ERR permission denied for function submit_technician_review', 'not visitors');
select is(pg_temp.run_as(:ben, $q$select public.submit_technician_review('e1000000-0000-0000-0000-000000000000', 1, 'Very bad work, do not hire him.')$q$), 'ERR booking not found', 'not someone else');
select is(pg_temp.run_as(:tony, $q$select public.submit_technician_review('e1000000-0000-0000-0000-000000000000', 5, 'I did very good work here, honest.')$q$), 'ERR booking not found', 'not the technician');
select is(pg_temp.run_as(:rosa, $q$select public.submit_technician_review('e2000000-0000-0000-0000-000000000000', 5, 'Very clean and on time, thank you.')$q$), 'ERR reviews are not open for this job', 'not before the work is approved');
select is(pg_temp.run_as(:rosa, $q$select public.submit_technician_review('e3000000-0000-0000-0000-000000000000', 5, 'Very clean and on time, thank you.')$q$), 'ERR reviews are not open for this job', 'not after 180 days');
select is(pg_temp.run_as(:rosa, $q$select public.submit_technician_review('e1000000-0000-0000-0000-000000000000', null, 'Very clean and on time, thank you.')$q$), 'ERR choose 1 to 5 stars', 'stars are needed');
select is(pg_temp.run_as(:rosa, $q$select public.submit_technician_review('e1000000-0000-0000-0000-000000000000', 5, 'Good')$q$), 'ERR write 20 to 2000 characters', 'and a few words');
select is(pg_temp.run_as(:rosa, $q$select public.submit_technician_review('e1000000-0000-0000-0000-000000000000', 5, 'Very clean and on time, thank you.')$q$), 'published', 'Rosa reviews Tony');
select is(pg_temp.run_as(:rosa, $q$select public.submit_technician_review('e1000000-0000-0000-0000-000000000000', 1, 'Changed my mind about this one.')$q$), 'ERR reviews are not open for this job', 'once per job');
select is(pg_temp.run_as(:ben, $q$select public.submit_technician_review('e4000000-0000-0000-0000-000000000000', 1, 'Text me at 0917 123 4567 for the story')$q$), 'pending', 'contact details and new accounts wait for VServe');
select is((select flags::text from public.technician_reviews where booking_id = 'e4000000-0000-0000-0000-000000000000'), '{contact_or_link,new_account}', 'flagged for both');
select is(pg_temp.run_as(:hirer, $q$select public.submit_technician_review('e5000000-0000-0000-0000-000000000000', 4, 'Good crew, finished a day early.')$q$), 'published', 'companies review too');
select is(pg_temp.run_as(:rosa, $q$insert into public.technician_reviews (technician_id, booking_id, rating, body) values ('d1000000-0000-0000-0000-000000000000', 'e2000000-0000-0000-0000-000000000000', 5, 'Straight into the table, no checks.')$q$), 'ERR permission denied for table technician_reviews', 'no way around it');

-- What people see
select is((select rating_avg || '/' || rating_count from public.technicians where display_name = 'Tony'), '4.50/2', 'only published reviews count');
select is(pg_temp.run_as(null, $q$select string_agg(reviewer || ' ' || rating, ', ' order by rating desc) from public.technician_public_reviews('d1000000-0000-0000-0000-000000000000')$q$), 'Rosa S. 5, Hire Solar 4', 'first name and initial, or the company');
select is(pg_temp.run_as(null, $q$select rating_avg || '/' || rating_count from public.technician_directory(null, null, null, 'd1000000-0000-0000-0000-000000000000')$q$), '4.50/2', 'the list shows the rating');
select is(pg_temp.run_as(null, 'select count(*)::text from public.technician_reviews'), 'ERR permission denied for table technician_reviews', 'visitors cannot read the table');
select is(pg_temp.run_as(:tony, 'select count(*)::text from public.technician_reviews'), '3', 'Tony sees all of his');
select is(pg_temp.run_as(:liza, 'select count(*)::text from public.technician_reviews'), '0', 'Liza sees none');
select is(pg_temp.run_as(:ben, 'select count(*)::text from public.technician_reviews'), '1', 'Ben sees his own');
select is(pg_temp.run_as(null, $q$select string_agg(display_name, ',') from public.technician_directory()$q$), 'Tony,Liza', 'better rated first');

-- Checking and replying
select is(pg_temp.run_as(:tony, $q$select public.moderate_technician_review(id, false, 'I do not like it') from public.technician_reviews where rating = 1$q$), 'ERR admins only', 'Tony cannot remove a review');
select is(pg_temp.run_as(:tony, $q$select public.reply_technician_review(id, 'Not true')::text from public.technician_reviews where rating = 1$q$), 'ERR reply after the review is published', 'or answer one still being checked');
select is(pg_temp.run_as(:admin, $q$select public.moderate_technician_review(id, false, '')::text from public.technician_reviews where rating = 1$q$), 'ERR give a reason', 'VServe needs a reason to remove');
select is(pg_temp.run_as(:admin, $q$select public.moderate_technician_review(id, false, 'Phone number in the text')::text from public.technician_reviews where rating = 1$q$), '', 'and removes it');
select is(pg_temp.run_as(null, $q$select max(removed)::text from public.technician_public_reviews('d1000000-0000-0000-0000-000000000000')$q$), '1', 'the page says how many were removed');
select is(pg_temp.run_as(:tony, $q$select public.reply_technician_review(id, 'Thank you Rosa')::text from public.technician_reviews where rating = 5$q$), '', 'Tony replies');
select is(pg_temp.run_as(:tony, $q$select public.reply_technician_review(id, 'And again')::text from public.technician_reviews where rating = 5$q$), 'ERR you already replied', 'once');
select is(pg_temp.run_as(:liza, $q$select public.reply_technician_review((select id from public.technician_reviews limit 1), 'Hi')::text$q$), 'ERR review not found', 'only for his own');

-- Asking
delete from public.notifications;
select is(pg_temp.run_as(:rosa, $q$select public.transition_booking('e2000000-0000-0000-0000-000000000000', 'completed')$q$), 'completed', 'Rosa approves a job');
select is((select string_agg(kind, ',') from public.notifications), 'review_ask', 'and is asked for a review');
select * from finish();
rollback;
