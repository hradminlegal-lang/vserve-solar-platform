-- Community: everything waits for staff, visitors read only published text, writers keep control.
begin;
create extension if not exists pgtap with schema extensions;
select plan(43);
create function pg_temp.err_as(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '{"role":"anon"}' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
  execute 'set local role ' || case when p_uid is null then 'anon' else 'authenticated' end;
  begin execute p_sql; exception when others then m := sqlerrm; end;
  reset role;
  return m;
end $$;
create function pg_temp.val_as(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '{"role":"anon"}' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
  execute 'set local role ' || case when p_uid is null then 'anon' else 'authenticated' end;
  execute p_sql into v;
  reset role;
  return v;
end $$;

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'rosa@x.test'), ('a0000000-0000-0000-0000-000000000002', 'jun@x.test'),
  ('a0000000-0000-0000-0000-000000000003', 'owner@x.test'), ('a0000000-0000-0000-0000-000000000004', 'staff@x.test'),
  ('a0000000-0000-0000-0000-000000000005', 'noconsent@x.test');
update public.profiles set privacy_consent_at = now() where email <> 'noconsent@x.test' and email like '%@x.test';
update public.profiles set is_admin = true where email = 'staff@x.test';
insert into public.technicians (kind, profile_id, display_name, status) values ('individual', 'a0000000-0000-0000-0000-000000000002', 'Jun', 'approved');
insert into public.companies (id, type, legal_name, slug, verification_level) values ('c0000000-0000-0000-0000-000000000001', 'installer', 'Araw Inc.', 'araw-inc', 'basic');
insert into public.company_members (company_id, profile_id, role) values ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000003', 'owner');
create temp table t (k text primary key, v uuid);
grant all on t to anon, authenticated;

-- Asking
select is(pg_temp.err_as(null, $q$select public.community_ask('care', 'Is rain enough to clean?', '', 'Ella')$q$), 'permission denied for function community_ask', 'visitors cannot ask');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000005', $q$select public.community_ask('care', 'Is rain enough to clean?', '', 'Ella')$q$), 'agree to the privacy notice first', 'consent comes first');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.community_ask('care', 'Is rain enough to clean?', 'Call me 0917 555 0143', 'Ella')$q$), 'leave phone numbers, emails and links out', 'no phone numbers');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.community_ask('care', 'Is rain enough to clean?', 'see www.spam.test', 'Ella')$q$), 'leave phone numbers, emails and links out', 'no links');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.community_ask('care', 'Is rain enough to clean?', '', 'ella@x.test')$q$), 'leave phone numbers, emails and links out', 'no email as a name');
select matches(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.community_ask('care', 'Short', '', 'Ella')$q$), 'violates check constraint', 'the title says something');
select matches(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.community_ask('politics', 'Is rain enough to clean?', '', 'Ella')$q$), 'violates check constraint', 'topics are fixed');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$insert into t values ('q', public.community_ask('care', 'Is rain enough to clean?', 'They are 2 years old. A 5 kWp system for ₱250,000 to ₱300,000.', ' Ella '))$q$), 'ok', 'prices are fine');

-- Waiting for staff
select is(pg_temp.val_as(null, 'select count(*)::text from public.community_questions()'), '0', 'a new question is not public');
select is(pg_temp.val_as(null, 'select count(*)::text from public.community_thread((select v from t where k = ''q''))'), '0', 'not by its address either');
select is(pg_temp.err_as(null, 'select * from public.community_posts'), 'permission denied for table community_posts', 'visitors never read the table');
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000001', 'select status from public.community_posts'), 'pending', 'the writer sees it waiting');
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000002', 'select count(*)::text from public.community_posts'), '0', 'other people do not');
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000004', 'select count(*)::text from public.community_queue()'), '1', 'staff see it in the queue');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000002', 'select * from public.community_queue()'), 'admins only', 'only staff see the queue');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000002', $q$select public.community_answer((select v from t where k = 'q'), 'Rain helps a little.', 'Jun')$q$), 'question not found', 'nobody answers a hidden question');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.community_moderate((select v from t where k = 'q'), true, null)$q$), 'admins only', 'writers cannot publish themselves');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$update public.community_posts set status = 'published'$q$), 'permission denied for table community_posts', 'not by changing the row');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$insert into public.community_posts (topic, title, shown_as, status) values ('care', 'Sneaky new post', 'Ella', 'published')$q$), 'permission denied for table community_posts', 'or by adding one');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000004', $q$select public.community_moderate((select v from t where k = 'q'), true, null)$q$), 'ok', 'staff publish it');
select is(pg_temp.val_as(null, $q$select shown_as || '|' || badge || '|' || answers || '|' || sample from public.community_questions('care')$q$), 'Ella|customer|0|false', 'everyone sees the chosen name and a badge');
select is(pg_temp.val_as(null, $q$select count(*)::text from public.community_questions('price')$q$), '0', 'topics filter the list');
select is((select kind from public.notifications where profile_id = 'a0000000-0000-0000-0000-000000000001'), 'community_published', 'the writer is told');

-- Answers
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000002', $q$insert into t values ('a1', public.community_answer((select v from t where k = 'q'), 'Rain helps, but dust stays at the bottom edge.', 'Jun'))$q$), 'ok', 'a technician answers');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000003', $q$insert into t values ('a2', public.community_answer((select v from t where k = 'q'), 'Compare a sunny day with last year in your app.', 'Marco'))$q$), 'ok', 'a company answers');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000003', $q$select public.community_answer((select v from t where k = 'a1'), 'An answer to an answer.', 'Marco')$q$), 'question not found', 'answers have no answers');
select is(pg_temp.val_as(null, 'select count(*)::text from public.community_thread((select v from t where k = ''q''))'), '1', 'answers wait too');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000004', $q$select public.community_moderate(v, true, null) from t where k in ('a1', 'a2')$q$), 'ok', 'staff publish both');
select is(pg_temp.val_as(null, $q$select string_agg(badge || coalesce(':' || company, ''), ',' order by not is_question, created_at, shown_as) from public.community_thread((select v from t where k = 'q'))$q$), 'customer,technician,company:Araw Inc.', 'badges come from the account, not from the writer');
select is((select count(*)::integer from public.notifications where profile_id = 'a0000000-0000-0000-0000-000000000001' and kind = 'community_answer'), 2, 'the asker hears about each answer');

-- Reports and hiding
select is(pg_temp.err_as(null, $q$select public.community_report((select v from t where k = 'a2'), 'This is an ad')$q$), 'permission denied for function community_report', 'visitors cannot report');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.community_report((select v from t where k = 'a2'), 'This is an ad')$q$), 'ok', 'a member reports');
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000004', 'select reports[1] from public.community_queue()'), 'This is an ad', 'staff see the reason');
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000002', 'select count(*)::text from public.community_reports'), '0', 'other members do not see who reported');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000004', $q$select public.community_moderate((select v from t where k = 'a2'), false, '')$q$), 'give a reason', 'hiding needs a reason');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000004', $q$select public.community_moderate((select v from t where k = 'a2'), false, 'This is an advert.')$q$), 'ok', 'staff hide it');
select is(pg_temp.val_as(null, 'select count(*)::text from public.community_thread((select v from t where k = ''q''))'), '2', 'it is gone for everyone');
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000004', 'select count(*)::text from public.community_queue()'), '0', 'and out of the queue');

-- Taking back
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000002', $q$select public.community_remove((select v from t where k = 'q'))$q$), 'post not found', 'only the writer takes a post back');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.community_remove((select v from t where k = 'q'))$q$), 'ok', 'the writer takes the question back');
select is((select shown_as || '|' || status || '|' || body from public.community_posts where id = (select v from t where k = 'q')), 'Removed|hidden|', 'its words and name are gone, the answers are kept');

-- Daily limit
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.community_ask('price', 'Question number ' || n || ' of today', '', 'Ella') from generate_series(1, 4) n$q$), 'ok', 'five posts in 24 hours');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.community_ask('price', 'One question too many', '', 'Ella')$q$), 'that is enough for today', 'not six');
select * from finish();
rollback;
