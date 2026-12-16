-- Prompt 08 part 1: campaign spend and UTM attribution.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000003', 'sales@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test');
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.campaigns (id, company_id, name, channel, utm_campaign, spend_centavos) values
  ('cccccccc-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'Dec FB', 'meta', 'dec-fb', '{"2026-12": 1500000}'),
  ('cccccccc-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000000', 'B promo', 'google', 'dec-fb', '{}');

create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute stmt; exception when others then m := sqlerrm; end;
  execute 'reset role';
  return m;
end $$;

-- Spend shape
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$update public.campaigns set spend_centavos = '{"2026-13": 100}' where id = 'cccccccc-0000-0000-0000-000000000001'$q$),
  'campaigns_spend_valid', 'months must be YYYY-MM');
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$update public.campaigns set spend_centavos = '{"2026-12": 10.5}' where id = 'cccccccc-0000-0000-0000-000000000001'$q$),
  'campaigns_spend_valid', 'spend is whole centavos');
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$update public.campaigns set spend_centavos = '{"2026-12": -1}' where id = 'cccccccc-0000-0000-0000-000000000001'$q$),
  'campaigns_spend_valid', 'spend is not negative');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$update public.campaigns set spend_centavos = '{"2026-11": 0, "2026-12": 2000000}' where id = 'cccccccc-0000-0000-0000-000000000001'$q$),
  'ok', 'the owner enters monthly spend');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003',
  $q$update public.campaigns set spend_centavos = '{"2026-12": 1}' where id = 'cccccccc-0000-0000-0000-000000000001'$q$),
  'ok', 'sales cannot change spend (no row changes)');
select is((select (spend_centavos ->> '2026-12')::bigint from public.campaigns where id = 'cccccccc-0000-0000-0000-000000000001'),
  2000000::bigint, '...and the spend stays as the owner set it');
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$insert into public.campaigns (company_id, name, channel, utm_campaign) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Copy', 'meta', 'dec-fb')$q$),
  'duplicate key', 'utm_campaign is unique within a company');

-- Attribution
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$
  insert into public.leads (company_id, full_name, source, utm)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'Ana Reyes', 'landing_page',
    '{"utm_source": "facebook", "utm_campaign": "DEC-FB", "evil": "x", "utm_term": 5}')$q$), 'ok', 'lead with UTMs');
select is((select campaign_id from public.leads where full_name = 'Ana Reyes'), 'cccccccc-0000-0000-0000-000000000001'::uuid,
  'utm_campaign joins the company''s own campaign (not another company''s with the same key)');
select is((select utm from public.leads where full_name = 'Ana Reyes'), '{"utm_source": "facebook", "utm_campaign": "DEC-FB"}'::jsonb,
  'only known UTM keys with text values are kept');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$
  insert into public.leads (company_id, full_name, campaign_id)
  values ('aaaaaaaa-0000-0000-0000-000000000000', 'Ben Cruz', 'cccccccc-0000-0000-0000-000000000002')$q$),
  'campaign is not in this company', 'a lead cannot point at another company''s campaign');

select * from finish();
rollback;
