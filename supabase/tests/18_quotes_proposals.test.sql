-- Prompt 13: quotes, proposals, tracking, acceptance; tenancy and token rules.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000003', 'sales@a.test'),
  ('10000000-0000-0000-0000-000000000004', 'engineer@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test');
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000004', 'engineer'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.leads (id, company_id, full_name, stage) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Rosa Santos', 'design'),
  ('11111111-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000000', 'Other Lead', 'new');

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
grant all on t to authenticated, anon;

-- Price list
insert into public.price_lists (id, company_id) values ('cccccccc-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$insert into public.price_list_items (company_id, price_list_id, match_key, item, unit, unit_cost_centavos)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'cccccccc-0000-0000-0000-000000000001', 'item:labour', 'Labour', 'kWp', 800000)$q$), 'ok', 'sales add costs');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$insert into public.price_list_items (company_id, price_list_id, match_key, item, unit, unit_cost_centavos)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'cccccccc-0000-0000-0000-000000000001', 'item:permit', 'Permit', 'lot', 1)$q$),
  'new row violates row-level security policy for table "price_list_items"', 'engineers do not price');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', 'select count(*) from public.price_list_items'), '0', 'other companies cannot see costs');
select is(pg_temp.err_as(null, 'select * from public.price_list_items'), 'permission denied for table price_list_items', 'the public cannot see costs');

-- Quotes
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$insert into public.quotes (id, company_id, lead_id, valid_until, margin_pct, vat, milestones)
  values ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', current_date + 14, 25, true, '[]')$q$), 'ok', 'sales start a quote');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$insert into public.quotes (company_id, lead_id, valid_until, margin_pct, vat, milestones)
  values ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000002', current_date, 25, true, '[]')$q$),
  'new row violates row-level security policy for table "quotes"', 'not for another company''s lead');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$insert into public.quotes (company_id, lead_id, valid_until, margin_pct, vat, milestones)
  values ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', current_date, 25, true, '[]')$q$),
  'new row violates row-level security policy for table "quotes"', 'engineers do not quote');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$select public.send_quote('dddddddd-0000-0000-0000-000000000001', '{}', null)$q$),
  'add an option first', 'a quote needs an option');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$insert into public.quote_options (quote_id, company_id, position, name, system_type, total_centavos, cost_centavos)
  values ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 1, 'Grid-tied', 'grid_tied', 30000000, 22000000)$q$), 'ok', 'add an option');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', 'select count(*) from public.quote_options'), '0', 'other companies see no quotes');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$select public.send_quote('dddddddd-0000-0000-0000-000000000001', '{"options": [{"position": 1, "name": "Grid-tied", "totalCentavos": 30000000}]}', '12')$q$),
  'PIN must be 4 to 6 digits', 'PIN format');

-- Send
insert into t select 'token', pg_temp.val_as('10000000-0000-0000-0000-000000000003',
  $q$select public.send_quote('dddddddd-0000-0000-0000-000000000001', '{"options": [{"position": 1, "name": "Grid-tied", "totalCentavos": 30000000}]}', '4321')$q$);
select ok((select length(v) = 48 and v ~ '^[0-9a-f]+$' from t where k = 'token'), 'the link token is 24 random bytes');
select is((select token_hash <> (select v from t where k = 'token') from public.proposals), true, 'only the hash is stored');
select is((select stage::text from public.leads where id = '11111111-0000-0000-0000-000000000001'), 'proposal_sent', 'the lead moves to Proposal sent');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$update public.quote_options set total_centavos = 1$q$), 'ok', 'an update to a sent quote…');
select is((select total_centavos::text from public.quote_options), '30000000', '…changes nothing');
insert into t select 'v2', pg_temp.val_as('10000000-0000-0000-0000-000000000003', $q$select public.revise_quote('dddddddd-0000-0000-0000-000000000001')$q$);
select is((select q.version || '/' || q.status || '/' || (select count(*) from public.quote_options o where o.quote_id = q.id)
  from public.quotes q where q.id = (select v from t where k = 'v2')::uuid), '2/draft/1', 'a new version is a draft copy with its options');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$select public.revise_quote('dddddddd-0000-0000-0000-000000000001')$q$),
  'a draft version already exists', 'only one draft at a time');

-- Customer side
select is(pg_temp.val_as(null, $q$select public.get_proposal('nope') ->> 'state'$q$), 'not_found', 'a wrong token finds nothing');
select is(pg_temp.val_as(null, format($q$select public.get_proposal(%L) ->> 'state'$q$, (select v from t where k = 'token'))), 'pin_required', 'the PIN is asked for');
select is(pg_temp.val_as(null, format($q$select public.get_proposal(%L, '1111') ->> 'wrong'$q$, (select v from t where k = 'token'))), 'true', 'a wrong PIN is refused');
select is(pg_temp.val_as(null, format($q$select coalesce(public.accept_proposal(%L, '1111', 1, 'Guess Er', true, '', '')::text, 'refused')$q$, (select v from t where k = 'token'))), 'refused', 'a wrong PIN cannot accept');
select is((select count(*) from public.proposal_events where kind = 'pin_failed'), 2::bigint, 'and that try is counted towards the limit');
select is(pg_temp.val_as(null, format($q$select (public.get_proposal(%L, '4321') -> 'snapshot')::text$q$, (select v from t where k = 'token'))),
  '{"options": [{"name": "Grid-tied", "position": 1, "totalCentavos": 30000000}]}', 'the right PIN shows the snapshot, with no cost');
select is(pg_temp.err_as(null, 'select * from public.proposals'), 'permission denied for table proposals', 'the table itself stays closed');
select is(pg_temp.err_as(null, format($q$select public.track_proposal(%L, 'opened')$q$, (select v from t where k = 'token'))), 'ok', 'opening is tracked');
select is(pg_temp.err_as(null, format($q$select public.accept_proposal(%L, '4321', 1, 'Rosa Santos', false, '1.2.3.4', 'test')$q$, (select v from t where k = 'token'))),
  'accept the terms', 'terms must be ticked');
select is(pg_temp.err_as(null, format($q$select public.accept_proposal(%L, '4321', 1, 'Rosa Santos', true, '1.2.3.4', 'test')$q$, (select v from t where k = 'token'))),
  'ok', 'the customer accepts');
select is((select l.stage || '/' || (a.version_hash = p.snapshot_hash)::text || '/' || c.status || '/' || (select count(*) from public.tasks)
  from public.leads l, public.acceptances a, public.proposals p, public.contracts c where l.id = '11111111-0000-0000-0000-000000000001'),
  'won/true/awaiting_signature/1', 'won, version hash stored, contract waiting, task for sales');

-- Expired proposals cannot be accepted
update public.proposals set status = 'sent', expires_at = now() - interval '1 minute';
delete from public.acceptances;
select is(pg_temp.err_as(null, format($q$select public.accept_proposal(%L, '4321', 1, 'Rosa Santos', true, '1.2.3.4', 'test')$q$, (select v from t where k = 'token'))),
  'proposal expired', 'an expired proposal cannot be accepted');

select * from finish();
rollback;
