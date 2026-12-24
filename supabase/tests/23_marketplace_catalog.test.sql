-- Prompt 17 part 1: catalogue categories, listings by Verified sellers, public search, B2B tiers.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'owner@verified.test'),
  ('a1000000-0000-0000-0000-000000000002', 'sales@verified.test'),
  ('a2000000-0000-0000-0000-000000000001', 'owner@basic.test'),
  ('a3000000-0000-0000-0000-000000000001', 'owner@vserve.test'),
  ('ad000000-0000-0000-0000-000000000001', 'admin@vserve.test');
update public.profiles set is_admin = true where id = 'ad000000-0000-0000-0000-000000000001';
insert into public.companies (id, type, legal_name, slug, verification_level) values
  ('a1000000-0000-0000-0000-000000000000', 'distributor', 'Verified Supply', 'verified-supply', 'verified'),
  ('a2000000-0000-0000-0000-000000000000', 'installer', 'Basic Solar', 'basic-solar', 'basic'),
  ('a3000000-0000-0000-0000-000000000000', 'distributor', 'VServe Trading', 'vserve', 'pro');
insert into public.company_members (company_id, profile_id, role) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001', 'owner'),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000002', 'sales'),
  ('a2000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000001', 'owner'),
  ('a3000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000001', 'owner');

\set specs '{"watts": 600, "width_m": 1.134, "height_m": 2.382, "voc_v": 52.6, "isc_a": 14.6, "vmp_v": 44.2, "imp_a": 13.6, "temp_coeff_pmax_pct": -0.29, "temp_coeff_voc_pct": -0.25, "max_system_voltage_v": 1500, "max_series_fuse_a": 25}'
insert into public.products (id, category, brand, model, specs) values
  ('b0000000-0000-0000-0000-000000000001', 'panel', 'Sun', 'S-600', :'specs'),
  ('b0000000-0000-0000-0000-000000000002', 'mounting', 'Rail', 'R-4.2', '{"length_m": 4.2}');
insert into public.products (id, company_id, category, brand, model, specs) values
  ('b0000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000000', 'cable', 'Wire', 'PV-6mm', '{}'),
  ('b0000000-0000-0000-0000-000000000004', 'a2000000-0000-0000-0000-000000000000', 'cable', 'Hidden', 'B-only', '{}');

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
create function pg_temp.listing(company text, product text, price bigint, tiers text, extra text default '') returns text
language sql as $$
  select format($q$select public.save_listing(%L, null, '{"product_id": "%s", "price_centavos": %s, "b2b_tiers": %s, "stock": 40, "lead_time_days": 3, "warranty_years": 12, "ships_from": "Cabuyao, Laguna", "returns_policy": "Returns within 7 days if unopened and undamaged."%s}')$q$,
    company, product, price, tiers, extra);
$$;

-- ---------------------------------------------------------------- VServe's own company
select is(pg_temp.err_as('a3000000-0000-0000-0000-000000000001', $q$select public.admin_set_vserve_company('vserve')$q$),
  'admins only', 'only VServe admins name VServe''s company');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', $q$select public.admin_set_vserve_company('vserve')$q$),
  'ok', 'an admin names it');

-- ---------------------------------------------------------------- catalogue
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', $q$insert into public.products (category, brand, model, specs) values ('panel', 'Half', 'H-1', '{"watts": 500}')$q$),
  'new row for relation "products" violates check constraint "products_specs"', 'panels still need complete electrical specs');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', $q$insert into public.products (category, brand, model, specs) values ('protection', 'Breaker', 'DC-32A', '{"rating_a": 32}')$q$),
  'ok', 'protection devices join the catalogue');
select is(pg_temp.err_as('ad000000-0000-0000-0000-000000000001', $q$insert into public.products (category, brand, model, specs) values ('toaster', 'X', 'Y', '{}')$q$),
  'new row for relation "products" violates check constraint "products_category_check"', 'only marketplace categories');

-- ---------------------------------------------------------------- who can sell
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', pg_temp.listing('a2000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000001', 950000, '[]')),
  'only Verified companies can sell in the marketplace', 'Basic companies cannot sell');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000002', pg_temp.listing('a1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000001', 950000, '[]')),
  'only the owner or an admin can manage listings', 'sales staff cannot');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', pg_temp.listing('a1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000004', 950000, '[]')),
  'product not found', 'nobody lists another company''s private product');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', pg_temp.listing('a1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000001', 950000, '[{"min_qty": 1, "price_centavos": 900000}]')),
  'quantity prices must start at 2 or more, go up in quantity and down in price, and stay below the unit price', 'tiers start at 2');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', pg_temp.listing('a1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000001', 950000, '[{"min_qty": 10, "price_centavos": 900000}, {"min_qty": 50, "price_centavos": 910000}]')),
  'quantity prices must start at 2 or more, go up in quantity and down in price, and stay below the unit price', 'tier prices fall as quantity rises');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', pg_temp.listing('a1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000001', 950000, '[{"min_qty": 10, "price_centavos": 1000000}]')),
  'quantity prices must start at 2 or more, go up in quantity and down in price, and stay below the unit price', 'tier prices stay below the unit price');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', 'insert into t select ''l1'', (' || pg_temp.listing('a1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000001', 950000, '[{"min_qty": 10, "price_centavos": 900000}, {"min_qty": 50, "price_centavos": 870000}]') || ')::text'),
  'ok', 'a Verified seller lists a platform panel with quantity prices');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', 'insert into t select ''l2'', (' || pg_temp.listing('a1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000003', 4500, '[]') || ')::text'),
  'ok', 'and its own cable');
select is(pg_temp.err_as('a3000000-0000-0000-0000-000000000001', 'insert into t select ''l3'', (' || pg_temp.listing('a3000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000001', 990000, '[]') || ')::text'),
  'ok', 'VServe lists the same panel');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', pg_temp.listing('a1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000001', 950000, '[]')),
  'duplicate key value violates unique constraint "listings_company_id_product_id_key"', 'one listing per product per seller');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$update public.listings set price_centavos = 1$q$),
  'permission denied for table listings', 'listings change only through save_listing');
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', format($q$select public.save_listing('a1000000-0000-0000-0000-000000000000', %L, '{"product_id": "b0000000-0000-0000-0000-000000000001", "price_centavos": 1, "lead_time_days": 1, "ships_from": "X city", "returns_policy": "Returns within 7 days if unopened."}')$q$, (select v from t where k = 'l1'))),
  'only the owner or an admin can manage listings', 'another company cannot edit it');

-- ---------------------------------------------------------------- public shop
select is(pg_temp.val_as(null, $q$select count(*)::text from public.market_search(null, null, null)$q$), '3',
  'visitors see the three active listings');
select is(pg_temp.val_as(null, $q$select string_agg(model, ',' order by model) from public.products$q$), 'PV-6mm,S-600',
  'and the listed products, not unlisted ones');
select is(pg_temp.val_as(null, $q$select string_agg(seller_name || ':' || sold_by_vserve, ',' order by seller_name collate "C") from public.market_search('panel', 'sun s-600', null)$q$),
  'VServe Trading:true,Verified Supply:false', 'search by brand and model; VServe''s listing is marked');
select is(pg_temp.val_as(null, $q$select count(*)::text from public.market_search('panel', '%', null)$q$), '2',
  'wildcards in the search box are ignored');
select is(pg_temp.err_as(null, format($q$select public.save_listing('a1000000-0000-0000-0000-000000000000', %L, '{}')$q$, (select v from t where k = 'l1'))),
  'permission denied for function save_listing', 'visitors cannot change listings');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', format($q$select public.save_listing('a1000000-0000-0000-0000-000000000000', %L, '{"product_id": "b0000000-0000-0000-0000-000000000003", "price_centavos": 4500, "lead_time_days": 3, "ships_from": "Cabuyao", "returns_policy": "Returns within 7 days if unopened.", "active": false}')$q$, (select v from t where k = 'l2'))),
  'ok', 'the seller pauses the cable listing');
select is(pg_temp.val_as(null, $q$select count(*)::text from public.market_search('cable', null, null)$q$), '0',
  'paused listings disappear from the shop');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.listings where company_id = 'a1000000-0000-0000-0000-000000000000'$q$), '2',
  'the seller still sees both of its listings');
update public.companies set verification_level = 'basic' where id = 'a1000000-0000-0000-0000-000000000000';
select is(pg_temp.val_as(null, $q$select string_agg(seller_name, ',') from public.market_search(null, null, null)$q$), 'VServe Trading',
  'when a seller drops below Verified, its listings leave the shop');

select * from finish();
rollback;
