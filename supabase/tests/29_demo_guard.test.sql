-- Sample companies (supabase/demo) can never take an order.
begin;
create extension if not exists pgtap with schema extensions;
select plan(2);
insert into auth.users (id, email) values ('c0000000-0000-0000-0000-000000000001', 'rosa@customer.test');
insert into public.companies (id, type, legal_name, slug, verification_level) values
  ('a1000000-0000-0000-0000-000000000000', 'distributor', 'Demo Shop', 'demo-shop', 'verified'),
  ('a2000000-0000-0000-0000-000000000000', 'distributor', 'Real Shop', 'real-shop', 'verified');
insert into public.products (id, category, brand, model, specs) values ('d0000000-0000-0000-0000-000000000001', 'cable', 'Wire', 'PV6', '{}');
insert into public.listings (company_id, product_id, price_centavos, stock, lead_time_days, ships_from, returns_policy)
  select id, 'd0000000-0000-0000-0000-000000000001', 100000, 5, 1, 'Cabuyao', 'Returns within 7 days if unopened.' from public.companies;
update public.profiles set privacy_consent_at = now();
create function pg_temp.buy(p_slug text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  delete from public.cart_items;
  insert into public.cart_items (owner_id, listing_id, qty) select 'c0000000-0000-0000-0000-000000000001', l.id, 1
  from public.listings l join public.companies c on c.id = l.company_id where c.slug = p_slug;
  perform set_config('request.jwt.claims', '{"sub":"c0000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
  begin perform public.checkout_cart('delivery', '12 Mabini St, Cabuyao', '+639171234567', null, null);
  exception when others then m := sqlerrm; end;
  return m;
end $$;
select is(pg_temp.buy('demo-shop'), 'demo items cannot be ordered', 'a demo item cannot be ordered');
select is(pg_temp.buy('real-shop'), 'ok', 'a real one can');
select * from finish();
rollback;
