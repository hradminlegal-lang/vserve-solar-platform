-- Prompt 17 part 3: shipping with serials, release and commission, cancelling, disputes, refunds,
-- payouts, the Odoo queue, and every policy on the new tables.
begin;
create extension if not exists pgtap with schema extensions;
select plan(117);

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'owner@alpha.test'),
  ('a2000000-0000-0000-0000-000000000001', 'owner@beta.test'),
  ('c0000000-0000-0000-0000-000000000001', 'rosa@customer.test'),
  ('c0000000-0000-0000-0000-000000000002', 'ben@customer.test'),
  ('b1000000-0000-0000-0000-000000000001', 'owner@buyer.test'),
  ('b1000000-0000-0000-0000-000000000002', 'sales@buyer.test'),
  ('a3000000-0000-0000-0000-000000000001', 'owner@vserve.test'),
  ('99000000-0000-0000-0000-000000000001', 'staff@vserve.test');
update public.profiles set is_admin = true where id = '99000000-0000-0000-0000-000000000001';
update public.profiles set privacy_consent_at = now();
update public.profiles set full_name = 'Rosa Santos' where id = 'c0000000-0000-0000-0000-000000000001';
insert into public.companies (id, type, legal_name, slug, verification_level) values
  ('a1000000-0000-0000-0000-000000000000', 'distributor', 'Alpha Supply', 'alpha', 'verified'),
  ('a2000000-0000-0000-0000-000000000000', 'distributor', 'Beta Supply', 'beta', 'pro'),
  ('b1000000-0000-0000-0000-000000000000', 'installer', 'Buyer Solar', 'buyer', 'basic'),
  ('a3000000-0000-0000-0000-000000000000', 'distributor', 'VServe Trading', 'vserve-solar-store', 'verified');
update public.settings set value = '"a3000000-0000-0000-0000-000000000000"' where key = 'marketplace.vserve_company_id';
insert into public.company_members (company_id, profile_id, role) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001', 'owner'),
  ('a2000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000001', 'owner'),
  ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000001', 'owner'),
  ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000002', 'sales'),
  ('a3000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000001', 'owner');
insert into public.products (id, category, brand, model, specs) values
  ('d0000000-0000-0000-0000-000000000001', 'cable', 'Wire', 'PV6', '{}'),
  ('d0000000-0000-0000-0000-000000000002', 'mounting', 'Rail', 'R42', '{}'),
  ('d0000000-0000-0000-0000-000000000003', 'accessory', 'Clamp', 'C1', '{}');
-- Alpha sells cable, Beta rails, VServe clamps (Odoo SKU CL-1).
insert into public.listings (id, company_id, product_id, price_centavos, stock, lead_time_days, ships_from, returns_policy) values
  ('e0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000001', 10000, 20, 2, 'Cabuyao', 'Returns within 7 days if unopened.'),
  ('e0000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000002', 200000, 5, 3, 'Calamba', 'Returns within 7 days if unopened.'),
  ('e0000000-0000-0000-0000-000000000003', 'a3000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000003', 5000, 5, 3, 'Cabuyao', 'Returns within 7 days if unopened.');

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
-- A paid shop order of Rosa's, through the real payment function.
create function pg_temp.paid_order(p_order uuid, p_charge uuid, p_seller uuid, p_listing uuid, p_product uuid, p_cat text,
  p_qty integer, p_unit bigint, p_fee bigint) returns void language plpgsql as $$
begin
  insert into public.charges (id, kind, payer_id, amount_centavos, description, expires_at)
  values (p_charge, 'order', 'c0000000-0000-0000-0000-000000000001', p_qty * p_unit + p_fee, 'Equipment order', now() + interval '1 hour');
  insert into public.orders (id, charge_id, buyer_id, seller_company_id, fulfilment, delivery_address, contact_phone, items_centavos,
    delivery_fee_centavos, total_centavos)
  values (p_order, p_charge, 'c0000000-0000-0000-0000-000000000001', p_seller, 'delivery', '12 Mabini St, Cabuyao', '+639171234567',
    p_qty * p_unit, p_fee, p_qty * p_unit + p_fee);
  insert into public.order_items (id, order_id, listing_id, product_id, category, brand, model, qty, unit_price_centavos, line_centavos)
  values (p_order, p_order, p_listing, p_product, p_cat, 'Brand', 'Model', p_qty, p_unit, p_qty * p_unit);
  perform public.record_charge_payment('evt_' || p_order, p_charge, p_qty * p_unit + p_fee, 'pay_' || p_order, 'webhook');
end $$;

-- ---------------------------------------------------------------- ship with serials, confirm, payout less 5%
select pg_temp.paid_order('0a000000-0000-0000-0000-000000000001', '0c000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'panel', 2, 500000, 50000);
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', $q$select public.ship_order('0a000000-0000-0000-0000-000000000001', 'x', '{}')$q$),
  'order not found', 'another seller cannot ship it');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.ship_order('0a000000-0000-0000-0000-000000000001', 'x', '{}')$q$),
  'order not found', 'nor can the buyer');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.mark_order_delivered('0a000000-0000-0000-0000-000000000001')$q$),
  'ship the order first', 'delivery comes after shipping');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.ship_order('0a000000-0000-0000-0000-000000000001', 'LBC 1', '{"0a000000-0000-0000-0000-000000000001": ["S1", "S1"]}')$q$),
  'enter 2 serial numbers for Brand Model', 'one distinct serial per panel');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.ship_order('0a000000-0000-0000-0000-000000000001', 'LBC 1', '{"0a000000-0000-0000-0000-000000000001": ["S1", "S2"]}')$q$),
  'ok', 'shipped with serials');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.cancel_order('0a000000-0000-0000-0000-000000000001', 'changed my mind')$q$),
  'only paid orders that have not shipped can be cancelled', 'no cancelling after shipping');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select (public.sale_status('order', '0a000000-0000-0000-0000-000000000001') -> 'items' -> 0 -> 'serials')::text$q$),
  '["S1", "S2"]', 'the buyer sees the serials');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.shipments$q$),
  '0', 'shipments are private');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.shipment_serials$q$),
  '0', 'serials are private');
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.shipment_serials$q$),
  '0', 'another company sees no serials');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', $q$select public.confirm_order_received('0a000000-0000-0000-0000-000000000001')$q$),
  'order not found', 'only the buyer confirms');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.confirm_order_received('0a000000-0000-0000-0000-000000000001')$q$),
  'order not found', 'the seller cannot confirm for the buyer');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.confirm_order_received('0a000000-0000-0000-0000-000000000001')$q$),
  'ok', 'the buyer confirms');
select is((select status from public.orders where id = '0a000000-0000-0000-0000-000000000001')::text,
  'released', 'the order is complete');
select is((select gross_centavos || '-' || commission_centavos || '=' || amount_centavos || ':' || status from public.sale_payouts where order_id = '0a000000-0000-0000-0000-000000000001')::text,
  '1050000-50000=1000000:pending', '5% of the items, not of the delivery fee');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.sale_payouts$q$),
  '1', 'the seller sees its payout');
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.sale_payouts$q$),
  '0', 'another company does not');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.sale_payouts$q$),
  '0', 'the buyer does not see the commission');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select coalesce(public.sale_status('order', '0a000000-0000-0000-0000-000000000001') ->> 'payout', 'hidden')$q$),
  'hidden', 'not in the order page either');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.confirm_order_received('0a000000-0000-0000-0000-000000000001')$q$),
  'this order cannot be confirmed now', 'released once only');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$insert into public.sale_payouts (charge_id) values (null)$q$),
  'permission denied for table sale_payouts', 'payouts are written only by the database');
-- ---------------------------------------------------------------- 7 days without an answer
select pg_temp.paid_order('0a000000-0000-0000-0000-000000000002', '0c000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'cable', 3, 10000, 0);
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.ship_order('0a000000-0000-0000-0000-000000000002', null, '{}')$q$),
  'ok', 'cable needs no serials');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.mark_order_delivered('0a000000-0000-0000-0000-000000000002')$q$),
  'ok', 'the seller records delivery');
select is((select round(extract(epoch from release_at - now()) / 86400) from public.orders where id = '0a000000-0000-0000-0000-000000000002')::text,
  '7', 'release is set 7 days ahead');
select is((select public.sales_release_tick())::text,
  '0', 'nothing is released early');
update public.orders set release_at = now() - interval '1 minute' where id = '0a000000-0000-0000-0000-000000000002';
select is((select public.sales_release_tick())::text,
  '1', 'released after 7 days');
select is((select o.status || ':' || y.amount_centavos from public.orders o join public.sale_payouts y on y.order_id = o.id where o.id = '0a000000-0000-0000-0000-000000000002')::text,
  'released:28500', '30,000 less 5%');
select is((select public.sales_release_tick())::text,
  '0', 'and only once');
-- ---------------------------------------------------------------- cancel before shipping
select pg_temp.paid_order('0a000000-0000-0000-0000-000000000003', '0c000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'cable', 4, 10000, 50000);
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', $q$select public.cancel_order('0a000000-0000-0000-0000-000000000003', 'not mine')$q$),
  'order not found', 'strangers cannot cancel');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.cancel_order('0a000000-0000-0000-0000-000000000003', '')$q$),
  'write a reason', 'a reason is needed');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.cancel_order('0a000000-0000-0000-0000-000000000003', 'Bought the wrong size')$q$),
  'ok', 'the buyer cancels');
select is((select o.status || ':' || r.amount_centavos || ':' || r.provider_payment_id || ':' || r.status from public.orders o join public.sale_refunds r on r.order_id = o.id where o.id = '0a000000-0000-0000-0000-000000000003')::text,
  'cancelled:90000:pay_0a000000-0000-0000-0000-000000000003:pending', 'full refund of that payment, delivery fee included');
select is((select stock from public.listings where id = 'e0000000-0000-0000-0000-000000000001')::text,
  '24', 'the stock goes back');
select is((select count(*) from public.sale_payouts where order_id = '0a000000-0000-0000-0000-000000000003')::text,
  '0', 'the seller gets nothing');
-- ---------------------------------------------------------------- disputes
select pg_temp.paid_order('0a000000-0000-0000-0000-000000000004', '0c000000-0000-0000-0000-000000000004', 'a2000000-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000002', 'mounting', 5, 200000, 80000);
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', $q$select public.ship_order('0a000000-0000-0000-0000-000000000004', 'Lalamove', '{}')$q$),
  'ok', 'shipped');
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', $q$select public.mark_order_delivered('0a000000-0000-0000-0000-000000000004')$q$),
  'ok', 'delivered');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', $q$select public.open_sale_dispute('order', '0a000000-0000-0000-0000-000000000004', 'Two rails are bent badly', '{}')$q$),
  'sale not found', 'strangers cannot open a dispute');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.open_sale_dispute('order', '0a000000-0000-0000-0000-000000000004', 'bent', '{}')$q$),
  'describe the problem in 10 to 2,000 characters', 'say what is wrong');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.open_sale_dispute('order', '0a000000-0000-0000-0000-000000000004', 'Two rails are bent badly', '{order/0a000000-0000-0000-0000-000000000001/x.jpg}')$q$),
  'photo not found', 'photos must belong to this order');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select public.can_use_dispute_photo('order/0a000000-0000-0000-0000-000000000004/x.jpg', true)::text$q$),
  'true', 'the buyer may add photos');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select public.can_use_dispute_photo('order/0a000000-0000-0000-0000-000000000004/x.jpg', false)::text$q$),
  'false', 'strangers may not see them');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.open_sale_dispute('order', '0a000000-0000-0000-0000-000000000004', 'Two rails are bent badly', '{order/0a000000-0000-0000-0000-000000000004/x.jpg}')$q$),
  'ok', 'the buyer reports a problem');
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', $q$select public.open_sale_dispute('order', '0a000000-0000-0000-0000-000000000004', 'The buyer bent them', '{}')$q$),
  'a problem is already reported', 'one open dispute at a time');
select is((select status || ':' || (release_at is null) from public.orders where id = '0a000000-0000-0000-0000-000000000004')::text,
  'disputed:true', 'the clock stops');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.confirm_order_received('0a000000-0000-0000-0000-000000000004')$q$),
  'this order cannot be confirmed now', 'no release while disputed');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.sale_disputes$q$),
  '0', 'disputes are private');
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.sale_disputes$q$),
  '1', 'the seller sees it');
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', $q$select public.resolve_sale_dispute((select id from public.sale_disputes limit 1), 0, 'I decide for myself')$q$),
  'admins only', 'only VServe decides');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.resolve_sale_dispute((select id from public.sale_disputes limit 1), 2000000, 'Refund more than was paid')$q$),
  'the refund must be between 0 and the amount paid', 'no refund above the payment');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.resolve_sale_dispute((select id from public.sale_disputes limit 1), 400000, 'Two of five rails were bent')$q$),
  'ok', 'a partial refund');
select is((select gross_centavos || '-' || commission_centavos || '=' || amount_centavos from public.sale_payouts where order_id = '0a000000-0000-0000-0000-000000000004')::text,
  '680000-30000=650000', 'commission is 5% of the items the seller keeps');
select is((select amount_centavos from public.sale_refunds where order_id = '0a000000-0000-0000-0000-000000000004')::text,
  '400000', 'the buyer gets the rest back');
select is((select count(*) from public.audit_log where action = 'dispute.resolve' and actor_id = '99000000-0000-0000-0000-000000000001')::text,
  '1', 'the decision is in the audit log');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.resolve_sale_dispute((select id from public.sale_disputes limit 1), 0, 'Changed our minds later')$q$),
  'this dispute is already decided', 'decided once');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.open_sale_dispute('order', '0a000000-0000-0000-0000-000000000004', 'One more thing is wrong', '{}')$q$),
  'the payment is no longer held, so contact VServe', 'too late after release');
-- ---------------------------------------------------------------- Sold by VServe: no payout, Odoo queue
select is(pg_temp.err_as('a2000000-0000-0000-0000-000000000001', $q$select public.set_listing_odoo_sku('e0000000-0000-0000-0000-000000000002', 'X')$q$),
  'only VServe''s own listings sync with Odoo', 'other sellers have no Odoo link');
select is(pg_temp.err_as('a3000000-0000-0000-0000-000000000001', $q$select public.set_listing_odoo_sku('e0000000-0000-0000-0000-000000000003', 'CL-1')$q$),
  'ok', 'VServe links its listing');
select pg_temp.paid_order('0a000000-0000-0000-0000-000000000005', '0c000000-0000-0000-0000-000000000005', 'a3000000-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000003', 'accessory', 2, 5000, 0);
select pg_temp.paid_order('0a000000-0000-0000-0000-000000000006', '0c000000-0000-0000-0000-000000000006', 'a3000000-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000003', 'accessory', 1, 5000, 0);
select is((select count(*) from public.odoo_jobs)::text,
  '2', 'only VServe''s orders are queued for Odoo');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.odoo_jobs$q$),
  '0', 'sellers cannot see the queue');
select is(pg_temp.val_as('99000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.odoo_jobs$q$),
  '2', 'staff can');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select * from public.claim_odoo_jobs(5)$q$),
  'permission denied for function claim_odoo_jobs', 'the queue is for the Edge Function');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.cancel_order('0a000000-0000-0000-0000-000000000006', 'No longer needed')$q$),
  'ok', 'one is cancelled');
create temp table jobs as select * from public.claim_odoo_jobs(10);
select is((select string_agg(kind || ':' || (payload ->> 'status') || ':' || (payload -> 'items' -> 0 ->> 'sku'), ',' order by payload ->> 'status') from jobs)::text,
  'order:cancelled:CL-1,order:paid:CL-1', 'jobs carry the SKU; the cancellation waits for its order');
select is((select count(*) from public.claim_odoo_jobs(10))::text,
  '0', 'claimed jobs are leased');
select public.finish_odoo_job(id, payload ->> 'status' = 'cancelled', null, 'Odoo did not answer') from jobs;
select is((select status || ':' || attempts || ':' || last_error || ':' || (next_at > now()) from public.odoo_jobs where order_id = '0a000000-0000-0000-0000-000000000005')::text,
  'pending:1:Odoo did not answer:true', 'a failure is tried again later');
select is((select string_agg(kind, ',') from public.claim_odoo_jobs(10))::text,
  'cancel', 'then the cancellation goes');
update public.odoo_jobs set attempts = 8 where order_id = '0a000000-0000-0000-0000-000000000005';
select public.finish_odoo_job(id, false, null, 'No product') from public.odoo_jobs where order_id = '0a000000-0000-0000-0000-000000000005';
select is((select status from public.odoo_jobs where order_id = '0a000000-0000-0000-0000-000000000005')::text,
  'failed', 'after 8 tries staff take over');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_retry_odoo((select id from public.odoo_jobs where order_id = '0a000000-0000-0000-0000-000000000005'))$q$),
  'ok', 'staff can restart it');
select is((select string_agg(x, ',') from public.odoo_stock_skus() x)::text,
  'CL-1', 'stock is asked for linked listings only');
select is((select public.apply_odoo_stock('{"CL-1": 10.0, "R42": 99}'))::text,
  '1', 'one listing changes');
select is((select string_agg(stock::text, ',' order by id) from public.listings where id in ('e0000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000003'))::text,
  '5,8', 'Odoo stock less the 2 units in open orders; other sellers untouched');
select is(pg_temp.err_as('a3000000-0000-0000-0000-000000000001', $q$select public.ship_order('0a000000-0000-0000-0000-000000000005', null, '{}')$q$),
  'ok', 'VServe ships');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.confirm_order_received('0a000000-0000-0000-0000-000000000005')$q$),
  'ok', 'the buyer confirms');
select is((select o.status || ':' || (select count(*) from public.sale_payouts where order_id = o.id) from public.orders o where o.id = '0a000000-0000-0000-0000-000000000005')::text,
  'released:0', 'VServe does not pay itself');
-- ---------------------------------------------------------------- refunds sent, payouts marked
select is((select count(*) from public.sale_refunds where status = 'pending')::text,
  '3', 'three refunds wait');
create temp table rf as select * from public.claim_refunds();
select is((select count(*) from public.claim_refunds())::text,
  '0', 'claimed refunds are not claimed twice');
select public.finish_refund(id, case amount_centavos when 90000 then 'done' when 400000 then 'processing' else 'failed' end, 'ref_1', case when amount_centavos = 5000 then 'not allowed' end,
  case when amount_centavos = 400000 then 'https://pm.link/claim' end) from rf;
select is((select string_agg(amount_centavos || ':' || status, ',' order by amount_centavos) from public.sale_refunds)::text,
  '5000:failed,90000:done,400000:processing', 'each outcome is kept');
select is((select count(*) from public.refunds_in_progress())::text,
  '1', 'the one in progress is asked about again');
select is((select profile_id::text || ':' || (body like '%https://pm.link/claim%') from public.notifications where kind = 'refund_claim'),
  'c0000000-0000-0000-0000-000000000001:true', 'only the payer is emailed the link to claim a QR Ph refund');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_retry_refund((select id from public.sale_refunds where amount_centavos = 400000))$q$),
  'only failed refunds can be tried again', 'never send a refund twice');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_mark_refund_done((select id from public.sale_refunds where amount_centavos = 5000), 'GCash 8841')$q$),
  'ok', 'staff refunded one by hand');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.admin_mark_payout_paid((select id from public.sale_payouts limit 1), 'BPI 1')$q$),
  'admins only', 'only staff mark payouts');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_mark_payout_paid((select id from public.sale_payouts where order_id = '0a000000-0000-0000-0000-000000000001'), 'BPI 1')$q$),
  'ok', 'paid out');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.admin_mark_payout_paid((select id from public.sale_payouts where order_id = '0a000000-0000-0000-0000-000000000001'), 'BPI 2')$q$),
  'this payout is already sent', 'once');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.admin_sales_queue()$q$),
  'admins only', 'the staff queue is private');
select is(pg_temp.val_as('99000000-0000-0000-0000-000000000001', $q$select jsonb_array_length(q -> 'payouts') || ',' || jsonb_array_length(q -> 'refunds') || ',' || jsonb_array_length(q -> 'disputes') || ',' || jsonb_array_length(q -> 'odoo') from public.admin_sales_queue() q$q$),
  '2,1,0,2', 'what staff still have to do');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.sale_refunds$q$),
  '0', 'refunds are private');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.sale_refunds$q$),
  '3', 'the buyer sees theirs');
-- ---------------------------------------------------------------- parts purchase orders
insert into public.supplier_rfqs (id, company_id, title, delivery_address, delivery_region, needed_by)
values ('f0000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'Parts for Santos', '12 Mabini St', 'IV-A', current_date + 10);
insert into public.supplier_rfq_invites (id, rfq_id, buyer_company_id, supplier_company_id)
values ('f0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000');
insert into public.supplier_quotes (id, invite_id, rfq_id, buyer_company_id, supplier_company_id, valid_until, delivery_fee_centavos, delivery_date)
values ('f0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000001',
  'b1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', current_date + 10, 0, current_date + 5);
insert into public.purchase_orders (id, number, rfq_id, quote_id, buyer_company_id, supplier_company_id, items_centavos,
  delivery_fee_centavos, total_centavos, delivery_address, delivery_date)
values ('f0000000-0000-0000-0000-000000000004', 'PO-0001', 'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003',
  'b1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 1000000, 0, 1000000, '12 Mabini St', current_date + 5);
insert into public.purchase_orders (id, number, rfq_id, quote_id, buyer_company_id, supplier_company_id, items_centavos,
  delivery_fee_centavos, total_centavos, delivery_address, delivery_date, status) values
  ('f0000000-0000-0000-0000-000000000005', 'PO-0002', 'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003',
    'b1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 200000, 0, 200000, '12 Mabini St', current_date + 5, 'dispatched'),
  ('f0000000-0000-0000-0000-000000000006', 'PO-0003', 'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003',
    'b1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 300000, 0, 300000, '12 Mabini St', current_date + 5, 'issued');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$insert into t select 'po1', public.pay_purchase_order('f0000000-0000-0000-0000-000000000004')::text$q$),
  'ok', 'pay po1');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$insert into t select 'po2', public.pay_purchase_order('f0000000-0000-0000-0000-000000000005')::text$q$),
  'ok', 'pay po2');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$insert into t select 'po3', public.pay_purchase_order('f0000000-0000-0000-0000-000000000006')::text$q$),
  'ok', 'pay po3');
select is((select public.record_charge_payment('evt_po1', (select v from t where k = 'po1')::uuid, 1000000, 'pay_po1', 'webhook'))::text,
  'recorded', 'a purchase order is paid');
select is((select settlement from public.purchase_orders where id = 'f0000000-0000-0000-0000-000000000004')::text,
  'held', 'and held');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$select public.mark_po_paid('f0000000-0000-0000-0000-000000000004', 'BPI 123')$q$),
  'this order is already paid', 'an offline note cannot replace the online payment');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$select public.confirm_po_delivery('f0000000-0000-0000-0000-000000000004', 'Juan Cruz', 'po/f0000000-0000-0000-0000-000000000004/a.jpg', '{}')$q$),
  'ok', 'the buyer confirms delivery');
select is((select p.settlement || ':' || y.amount_centavos from public.purchase_orders p join public.sale_payouts y on y.po_id = p.id where p.id = 'f0000000-0000-0000-0000-000000000004')::text,
  'released:950000', 'released less 5%');
select is((select public.record_charge_payment('evt_po2', (select v from t where k = 'po2')::uuid, 200000, 'pay_po2', 'webhook'))::text,
  'recorded', 'a second one is paid');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$select public.mark_po_delivered('f0000000-0000-0000-0000-000000000005')$q$),
  'order not found', 'the buyer cannot use the supplier''s step');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.mark_po_delivered('f0000000-0000-0000-0000-000000000005')$q$),
  'ok', 'the supplier records delivery');
update public.purchase_orders set release_at = now() - interval '1 minute' where id = 'f0000000-0000-0000-0000-000000000005';
select is((select public.sales_release_tick())::text,
  '1', 'released after 7 days without an answer');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$select public.mark_po_paid('f0000000-0000-0000-0000-000000000006', 'Paid by bank')$q$),
  'ok', 'the third is paid by bank meanwhile');
select is((select public.record_charge_payment('evt_po3', (select v from t where k = 'po3')::uuid, 300000, 'pay_po3', 'webhook'))::text,
  'refund_due', 'so the online payment goes back');
select is((select r.reason || ':' || p.payment_note || ':' || coalesce(p.settlement, 'none') from public.sale_refunds r, public.purchase_orders p where r.provider_payment_id = 'pay_po3' and p.number = 'PO-0003')::text,
  'Paid twice or too late:Paid by bank:none', 'with a refund row and no double payment');
-- ---------------------------------------------------------------- project stages: no commission
insert into public.customer_profiles (id, owner_id) values ('cf000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001');
insert into public.leads (id, company_id, customer_profile_id, full_name, stage) values
  ('11000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'cf000000-0000-0000-0000-000000000001', 'Rosa Santos', 'won'),
  ('11000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', null, 'Walk-in', 'won');
insert into public.quotes (id, company_id, lead_id, valid_until, margin_pct, vat, milestones, status) values
  ('9a000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000001', current_date + 10, 20, true, '[]', 'accepted'),
  ('9a000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000002', current_date + 10, 20, true, '[]', 'accepted');
insert into public.proposals (id, company_id, quote_id, lead_id, token_hash, snapshot, snapshot_hash, expires_at, status) values
  ('9b000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', '9a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', 'x1',
   '{"options":[{"position":1,"name":"6 kWp","totalCentavos":30000000,"milestones":[{"label":"Contract","pct":30,"amountCentavos":9000000},{"label":"Delivery","pct":60,"amountCentavos":18000000},{"label":"Commissioning","pct":10,"amountCentavos":3000000}]}]}',
   'h', now() + interval '10 days', 'accepted'),
  ('9b000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', '9a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000002', 'x2',
   '{"options":[{"position":1,"name":"6 kWp","totalCentavos":30000000,"milestones":[{"label":"Contract","pct":100,"amountCentavos":30000000}]}]}',
   'h', now() + interval '10 days', 'accepted');
insert into public.acceptances (id, company_id, proposal_id, option_position, option_name, full_name, version_hash) values
  ('9c000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', '9b000000-0000-0000-0000-000000000001', 1, '6 kWp', 'Rosa Santos', 'h'),
  ('9c000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', '9b000000-0000-0000-0000-000000000002', 1, '6 kWp', 'Walk In', 'h');
insert into public.contracts (id, company_id, lead_id, proposal_id, acceptance_id) values
  ('9d000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000001', '9b000000-0000-0000-0000-000000000001', '9c000000-0000-0000-0000-000000000001'),
  ('9d000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000002', '9b000000-0000-0000-0000-000000000002', '9c000000-0000-0000-0000-000000000002');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$insert into t select 'm1', public.request_milestone_payment('9d000000-0000-0000-0000-000000000001', 1)::text$q$),
  'ok', 'ask for stage 1');
insert into t select gen_random_uuid()::text, pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$insert into t select 'mc1', public.pay_milestone(%L)::text$q$, (select v from t where k = 'm1')));
insert into t select gen_random_uuid()::text, public.record_charge_payment('evt_m1', (select v from t where k = 'mc1')::uuid, 9000000, 'pay_m1', 'webhook');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$insert into t select 'm2', public.request_milestone_payment('9d000000-0000-0000-0000-000000000001', 2)::text$q$),
  'ok', 'ask for stage 2');
insert into t select gen_random_uuid()::text, pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$insert into t select 'mc2', public.pay_milestone(%L)::text$q$, (select v from t where k = 'm2')));
insert into t select gen_random_uuid()::text, public.record_charge_payment('evt_m2', (select v from t where k = 'mc2')::uuid, 18000000, 'pay_m2', 'webhook');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$insert into t select 'm3', public.request_milestone_payment('9d000000-0000-0000-0000-000000000001', 3)::text$q$),
  'ok', 'ask for stage 3');
insert into t select gen_random_uuid()::text, pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$insert into t select 'mc3', public.pay_milestone(%L)::text$q$, (select v from t where k = 'm3')));
insert into t select gen_random_uuid()::text, public.record_charge_payment('evt_m3', (select v from t where k = 'mc3')::uuid, 3000000, 'pay_m3', 'webhook');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', format($q$select public.mark_milestone_done(%L)$q$, (select v from t where k = 'm1'))),
  'milestone not found', 'another company cannot mark it done');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.confirm_milestone(%L)$q$, (select v from t where k = 'm1'))),
  'milestone not found', 'the installer cannot confirm for the customer');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.confirm_milestone(%L)$q$, (select v from t where k = 'm1'))),
  'ok', 'the customer confirms a stage');
select is((select m.status || ':' || y.amount_centavos || ':' || y.commission_centavos from public.project_milestones m join public.sale_payouts y on y.milestone_id = m.id where m.position = 1)::text,
  'released:9000000:0', 'paid in full, no commission');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', format($q$select public.mark_milestone_done(%L)$q$, (select v from t where k = 'm2'))),
  'ok', 'the installer marks a stage done');
update public.project_milestones set release_at = now() - interval '1 minute' where position = 2;
select is((select public.sales_release_tick())::text,
  '1', 'released after 7 days without an answer');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.open_sale_dispute('milestone', %L, 'The inverter keeps tripping', '{}')$q$, (select v from t where k = 'm3'))),
  'ok', 'a problem with the last stage');
select is((select public.sales_release_tick())::text,
  '0', 'held while disputed');
insert into public.proposal_requests (id, owner_id, customer_profile_id, location, city, card) values
  ('8a000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'cf000000-0000-0000-0000-000000000001',
    'POINT(121.1 14.2)', 'Cabuyao', '{}');
insert into public.request_invites (id, request_id, company_id, slot, rank, expires_at, lead_id) values
  ('8b000000-0000-0000-0000-000000000001', '8a000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 1, 1,
    now() + interval '1 day', '11000000-0000-0000-0000-000000000001');
insert into public.reviews (company_id, invite_id, reviewer_id, rating, body, status) values
  ('b1000000-0000-0000-0000-000000000000', '8b000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 5,
    'Good work from start to finish', 'published');
select is((select status || ':' || array_to_string(flags, ',') from public.reviews),
  'pending:open_dispute', 'a review waits while a dispute on the project is open');
select is(pg_temp.err_as('99000000-0000-0000-0000-000000000001', $q$select public.resolve_sale_dispute((select id from public.sale_disputes where milestone_id is not null), 3000000, 'Never commissioned, full refund')$q$),
  'ok', 'full refund');
select is((select m.status || ':' || (select count(*) from public.sale_payouts where milestone_id = m.id) from public.project_milestones m where position = 3)::text,
  'refunded:0', 'nothing for the installer');

select * from finish();
rollback;
