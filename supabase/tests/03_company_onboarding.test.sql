-- Prompt 04 part 2: role permissions for each role, invites (7-day expiry, email match, one use),
-- licences, and "a company can't raise its own level".
begin;
create extension if not exists pgtap with schema extensions;
select plan(61);

-- ------------------------------------------------------------------ fixtures (as postgres)
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000002', 'admin@a.test'),
  ('10000000-0000-0000-0000-000000000003', 'sales@a.test'),
  ('10000000-0000-0000-0000-000000000004', 'engineer@a.test'),
  ('10000000-0000-0000-0000-000000000005', 'installer@a.test'),
  ('10000000-0000-0000-0000-000000000006', 'viewer@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test'),
  ('30000000-0000-0000-0000-000000000001', 'new@person.test');

insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000002', 'admin'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000004', 'engineer'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000005', 'installer'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000006', 'viewer'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.company_invites (company_id, email, role, token_hash) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'pending@x.test', 'sales', 'fixture-hash');

-- Runs one statement as a signed-in user. Returns rows affected, or -1 when refused.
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

-- Runs a count query as a signed-in user.
create function pg_temp.count_as(uid uuid, q text) returns bigint language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute q into n;
  execute 'reset role';
  return n;
end $$;

-- ------------------------------------------------------------------ every role, five checks
create temp table roles (uid uuid, role text, manages boolean);
insert into roles values
  ('10000000-0000-0000-0000-000000000001', 'owner', true),
  ('10000000-0000-0000-0000-000000000002', 'admin', true),
  ('10000000-0000-0000-0000-000000000003', 'sales', false),
  ('10000000-0000-0000-0000-000000000004', 'engineer', false),
  ('10000000-0000-0000-0000-000000000005', 'installer', false),
  ('10000000-0000-0000-0000-000000000006', 'viewer', false);
grant select on roles to authenticated;

select is(pg_temp.count_as(uid, $q$select count(*) from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$), 1::bigint,
  role || ' can see the company') from roles order by uid;

select is(pg_temp.as_user(uid, $q$update public.companies set trade_name = 'Changed' where id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$),
  case when manages then 1 else 0 end,
  role || (case when manages then ' can' else ' cannot' end) || ' edit company details') from roles order by uid;

select is(pg_temp.as_user(uid, format($q$select public.create_invite('aaaaaaaa-0000-0000-0000-000000000000', 'hire-%s@x.test', 'viewer')$q$, role)),
  case when manages then 1 else -1 end,
  role || (case when manages then ' can' else ' cannot' end) || ' invite') from roles order by uid;

select cmp_ok(pg_temp.count_as(uid, $q$select count(*) from public.company_invites where company_id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$),
  case when manages then '>' else '=' end, 0::bigint,
  role || (case when manages then ' sees' else ' does not see' end) || ' invites') from roles order by uid;

select is(pg_temp.as_user(uid, $q$insert into public.company_licences (company_id, full_name, licence_type, licence_no) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Engr. Test', 'PRC REE', '0012345')$q$),
  case when manages then 1 else -1 end,
  role || (case when manages then ' can' else ' cannot' end) || ' add a licensed engineer') from roles order by uid;

-- ------------------------------------------------------------------ nobody raises their own level
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000001', $q$update public.companies set verification_level = 'pro' where id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$),
  -1, 'owner cannot raise the verification level');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000002', $q$update public.companies set verification_level = 'verified', rating_avg = 5 where id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$),
  -1, 'admin cannot raise the level or rating');
select is((select verification_level::text from public.companies where id = 'aaaaaaaa-0000-0000-0000-000000000000'), 'unverified', 'level unchanged');

-- ------------------------------------------------------------------ the owner is protected
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000002', $q$update public.company_members set role = 'viewer' where profile_id = '10000000-0000-0000-0000-000000000001'$q$),
  0, 'admin cannot demote the owner');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000002', $q$delete from public.company_members where profile_id = '10000000-0000-0000-0000-000000000001'$q$),
  0, 'admin cannot remove the owner');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000002', $q$update public.company_members set role = 'owner' where profile_id = '10000000-0000-0000-0000-000000000003'$q$),
  -1, 'admin cannot make someone owner');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000002', $q$update public.company_members set role = 'engineer' where profile_id = '10000000-0000-0000-0000-000000000003'$q$),
  1, 'admin can change a sales member to engineer');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000003', $q$update public.company_members set role = 'admin' where profile_id = '10000000-0000-0000-0000-000000000006'$q$),
  0, 'a non-manager cannot change roles');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000001', $q$insert into public.company_members (company_id, profile_id, role) values ('aaaaaaaa-0000-0000-0000-000000000000', '30000000-0000-0000-0000-000000000001', 'sales')$q$),
  -1, 'members join only through invites');

-- ------------------------------------------------------------------ other companies
select is(pg_temp.count_as('20000000-0000-0000-0000-000000000001', $q$select count(*) from public.company_invites where company_id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$),
  0::bigint, 'B cannot see A invites');
select is(pg_temp.as_user('20000000-0000-0000-0000-000000000001', $q$select public.create_invite('aaaaaaaa-0000-0000-0000-000000000000', 'spy@b.test', 'admin')$q$),
  -1, 'B cannot invite into A');
select is(pg_temp.count_as('20000000-0000-0000-0000-000000000001', $q$select count(*) from public.company_licences where company_id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$),
  0::bigint, 'B cannot read A licences');
select is(pg_temp.count_as('20000000-0000-0000-0000-000000000001', $q$select count(*) from public.company_team('aaaaaaaa-0000-0000-0000-000000000000')$q$),
  0::bigint, 'B cannot list A team');
select is(pg_temp.count_as('10000000-0000-0000-0000-000000000006', $q$select count(*) from public.company_team('aaaaaaaa-0000-0000-0000-000000000000')$q$),
  6::bigint, 'a viewer sees the A team list');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000001', $q$insert into public.company_invites (company_id, email, role, token_hash) values ('aaaaaaaa-0000-0000-0000-000000000000', 'x@x.test', 'admin', 'h')$q$),
  -1, 'invites are not written directly');

-- ------------------------------------------------------------------ invite rules
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.create_invite('aaaaaaaa-0000-0000-0000-000000000000', 'x@x.test', 'owner')$$,
  '22023', 'there can be only one owner', 'no invites for owner');
select throws_ok($$select public.create_invite('aaaaaaaa-0000-0000-0000-000000000000', 'SALES@a.test', 'viewer')$$,
  '23505', 'already a member', 'no invites for existing members');
select throws_ok($$select public.create_invite('aaaaaaaa-0000-0000-0000-000000000000', 'not-an-email', 'viewer')$$,
  '22023', 'invalid email', 'email is checked');
create temp table tok (name text, token text);
grant all on tok to authenticated;
insert into tok select 'first', public.create_invite('aaaaaaaa-0000-0000-0000-000000000000', ' New@Person.test ', 'engineer');
insert into tok select 'second', public.create_invite('aaaaaaaa-0000-0000-0000-000000000000', 'new@person.test', 'sales');
insert into tok select 'expired', public.create_invite('aaaaaaaa-0000-0000-0000-000000000000', 'late@x.test', 'viewer');
insert into tok select 'revoked', public.create_invite('aaaaaaaa-0000-0000-0000-000000000000', 'gone@x.test', 'viewer');
select lives_ok($$select public.revoke_invite((select id from public.company_invites where email = 'gone@x.test'))$$, 'owner can cancel an invite');
reset role;

select is((select expires_at - created_at from public.company_invites where email = 'new@person.test' and revoked_at is null),
  interval '7 days', 'invites expire after 7 days');
select is((select count(*) from public.company_invites where email = 'new@person.test' and revoked_at is not null),
  1::bigint, 'inviting again cancels the earlier invite');
select ok((select bool_and(token_hash <> t.token) from public.company_invites, tok t), 'only a hash of the token is stored');
update public.company_invites set expires_at = now() - interval '1 second' where email = 'late@x.test';

-- B's owner tries A's invite for new@person.test
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(format('select public.accept_invite(%L)', (select token from tok where name = 'second')),
  '42501', 'invite is for another email', 'an invite works only for its email');
select set_config('request.jwt.claims', '{"sub":"30000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(format('select public.accept_invite(%L)', (select token from tok where name = 'first')),
  '22023', 'invite cancelled', 'a replaced invite no longer works');
select throws_ok('select public.accept_invite(''nope'')', 'P0002', 'invite not found', 'unknown token');
select is(public.accept_invite((select token from tok where name = 'second')), 'aaaaaaaa-0000-0000-0000-000000000000'::uuid, 'invitee joins');
select throws_ok(format('select public.accept_invite(%L)', (select token from tok where name = 'second')),
  '22023', 'invite already used', 'an invite works once');
reset role;
select is((select role::text from public.company_members where profile_id = '30000000-0000-0000-0000-000000000001'), 'sales', 'joined with the invited role');

update auth.users set email = 'late@x.test' where id = '30000000-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok(format('select public.accept_invite(%L)', (select token from tok where name = 'expired')),
  '22023', 'invite expired', 'an expired invite does not work');
reset role;
update auth.users set email = 'gone@x.test' where id = '30000000-0000-0000-0000-000000000001';
set local role authenticated;
select throws_ok(format('select public.accept_invite(%L)', (select token from tok where name = 'revoked')),
  '22023', 'invite cancelled', 'a cancelled invite does not work');
reset role;

select ok((select count(*) from public.audit_log where action like 'invite.%') >= 4, 'invites are written to the audit log');

select * from finish();
rollback;
