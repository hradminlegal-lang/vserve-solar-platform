-- Prompt 17 part 2: cart, checkout split by seller, charges, verified payments (duplicate, missed,
-- late, wrong amount), expiry, parts orders and project milestones on the same rail.
begin;
create extension if not exists pgtap with schema extensions;
select plan(56);

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'owner@alpha.test'),
  ('a2000000-0000-0000-0000-000000000001', 'owner@beta.test'),
  ('c0000000-0000-0000-0000-000000000001', 'rosa@customer.test'),
  ('c0000000-0000-0000-0000-000000000002', 'ben@customer.test'),
  ('b1000000-0000-0000-0000-000000000001', 'owner@buyer.test'),
  ('b1000000-0000-0000-0000-000000000002', 'sales@buyer.test');
update public.profiles set privacy_consent_at = now();
update public.profiles set full_name = 'Rosa Santos' where id = 'c0000000-0000-0000-0000-000000000001';
insert into public.companies (id, type, legal_name, slug, verification_level) values
  ('a1000000-0000-0000-0000-000000000000', 'distributor', 'Alpha Supply', 'alpha', 'verified'),
  ('a2000000-0000-0000-0000-000000000000', 'distributor', 'Beta Supply', 'beta', 'pro'),
  ('b1000000-0000-0000-0000-000000000000', 'installer', 'Buyer Solar', 'buyer', 'basic');
insert into public.company_members (company_id, profile_id, role) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001', 'owner'),
  ('a2000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000001', 'owner'),
  ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000001', 'owner'),
  ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000002', 'sales');
insert into public.products (id, category, brand, model, specs) values
  ('d0000000-0000-0000-0000-000000000001', 'cable', 'Wire', 'PV6', '{}'),
  ('d0000000-0000-0000-0000-000000000002', 'mounting', 'Rail', 'R42', '{}'),
  ('d0000000-0000-0000-0000-000000000003', 'accessory', 'Clamp', 'C1', '{}');
-- Alpha: ₱100 cable, 10+ at ₱90 for business buyers, ₱500 delivery, pickup allowed, 30 in stock.
-- Beta: ₱2,000 rail, ₱800 delivery, no pickup, 5 in stock. Alpha's clamp is paused.
insert into public.listings (id, company_id, product_id, price_centavos, b2b_tiers, stock, lead_time_days, ships_from,
  returns_policy, delivery_fee_centavos, pickup_ok, active) values
  ('e0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000001',
    10000, '[{"min_qty": 10, "price_centavos": 9000}]', 30, 2, 'Cabuyao', 'Returns within 7 days if unopened.', 50000, true, true),
  ('e0000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000002',
    200000, '[]', 5, 3, 'Calamba', 'Returns within 7 days if unopened.', 80000, false, true),
  ('e0000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-000000000003',
    5000, '[]', 5, 3, 'Cabuyao', 'Returns within 7 days if unopened.', 0, true, false);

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
create function pg_temp.checkout(uid uuid, k text, fulfilment text, company text default null) returns text language sql as $$
  select pg_temp.err_as(uid, format($q$insert into t select %L, public.checkout_cart(%L, '12 Mabini St, Cabuyao, Laguna', '+639171234567', null, %L)::text$q$,
    k, fulfilment, company));
$$;

-- ---------------------------------------------------------------- cart
select is(pg_temp.err_as(null, $q$select public.cart_set('e0000000-0000-0000-0000-000000000001', 1)$q$),
  'permission denied for function cart_set', 'visitors have no cart');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.cart_set('e0000000-0000-0000-0000-000000000003', 1)$q$),
  'this item is not for sale', 'paused listings cannot be added');
select is(pg_temp.checkout('c0000000-0000-0000-0000-000000000001', 'x', 'delivery'), 'your cart is empty', 'empty cart');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.cart_set('e0000000-0000-0000-0000-000000000001', 12); select public.cart_set('e0000000-0000-0000-0000-000000000002', 6)$q$),
  'ok', 'a customer adds two sellers'' items');
select is(pg_temp.checkout('c0000000-0000-0000-0000-000000000001', 'x', 'delivery'), 'not enough stock for an item in your cart',
  'stock is checked');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$select public.cart_set('e0000000-0000-0000-0000-000000000002', 1)$q$), 'ok', 'fewer rails');
select is(pg_temp.checkout('c0000000-0000-0000-0000-000000000001', 'x', 'pickup'), 'a seller in your cart does not offer pickup',
  'pickup only where the seller allows it');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.cart_items$q$), 'ok',
  'carts are private');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.cart_items$q$), '0',
  'another customer sees no cart items');

-- ---------------------------------------------------------------- checkout
select is(pg_temp.checkout('c0000000-0000-0000-0000-000000000001', 'c1', 'delivery'), 'ok', 'checkout');
select is((select string_agg(c.legal_name || ':' || o.items_centavos || '+' || o.delivery_fee_centavos || '=' || o.total_centavos, ',' order by c.legal_name)
  from public.orders o join public.companies c on c.id = o.seller_company_id where o.charge_id = (select v from t where k = 'c1')::uuid),
  'Alpha Supply:120000+50000=170000,Beta Supply:200000+80000=280000',
  'one order per seller; a personal buyer pays the unit price; each seller''s delivery fee');
select is((select amount_centavos::text || '|' || status || '|' || kind from public.charges where id = (select v from t where k = 'c1')::uuid),
  '450000|pending|order', 'one charge for the whole cart');
select is((select string_agg(stock::text, ',' order by id) from public.listings where id in
  ('e0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002')), '18,4', 'stock is held');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select count(*)::text from public.cart_items$q$), '0', 'the cart empties');
select is(pg_temp.val_as('a1000000-0000-0000-0000-000000000001', $q$select string_agg(o.total_centavos::text, ',') from public.orders o$q$),
  '170000', 'Alpha sees only its own order');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.orders$q$), '0',
  'other customers see nothing');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$select public.cart_set('e0000000-0000-0000-0000-000000000001', 10)$q$), 'ok', 'business buyer');
select is(pg_temp.checkout('b1000000-0000-0000-0000-000000000001', 'c2', 'pickup', 'b1000000-0000-0000-0000-000000000000'), 'ok',
  'buying for a company, with pickup');
select is((select items_centavos || '+' || delivery_fee_centavos from public.orders where charge_id = (select v from t where k = 'c2')::uuid),
  '90000+0', 'business buyers get the quantity price; pickup has no delivery fee');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', format($q$select public.set_charge_session(%L, 'cs_x')$q$, (select v from t where k = 'c1'))),
  'not payable', 'only the payer can start the payment');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.set_charge_session(%L, 'cs_one')$q$, (select v from t where k = 'c1'))),
  'ok', 'the payer opens PayMongo checkout');

-- ---------------------------------------------------------------- payments
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.record_charge_payment('evt_x', %L, 450000, 'pay_x', 'webhook')$q$, (select v from t where k = 'c1'))),
  'permission denied for function record_charge_payment', 'nobody marks a payment paid except the verified webhook');
select is(public.record_charge_payment('evt_1', (select v from t where k = 'c1')::uuid, 450000, 'pay_1', 'webhook'), 'recorded',
  'the verified webhook records the payment');
select is((select string_agg(status, ',') from public.orders where charge_id = (select v from t where k = 'c1')::uuid), 'paid,paid',
  'both orders are paid');
select is((select count(*)::text from public.notifications where kind = 'order_paid'), '2', 'each seller is told');
select is(public.record_charge_payment('evt_1', (select v from t where k = 'c1')::uuid, 450000, 'pay_1', 'webhook'), 'duplicate',
  'the same event twice is ignored');
select is(public.record_charge_payment('recon_1', (select v from t where k = 'c1')::uuid, 450000, 'pay_1', 'reconcile'), 'duplicate',
  'reconciliation does not count a payment the webhook already counted');

-- Missed webhook: reconciliation finds it; the late webhook is then ignored.
update public.charges set session_id = 'cs_two', created_at = now() - interval '20 minutes' where id = (select v from t where k = 'c2')::uuid;
select is((select string_agg(session_id, ',') from public.unsettled_charges()), 'cs_two', 'charges still pending after 15 minutes are checked');
select is(public.record_charge_payment('reconcile:pay_2', (select v from t where k = 'c2')::uuid, 90000, 'pay_2', 'reconcile'), 'recorded',
  'reconciliation records a payment the webhook missed');
select is(public.record_charge_payment('evt_2', (select v from t where k = 'c2')::uuid, 90000, 'pay_2', 'webhook'), 'duplicate',
  'the late webhook for the same payment is ignored');
select is((select count(*)::text from public.unsettled_charges()), '0', 'nothing left to check');

-- Wrong amount, then expiry and a late payment.
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', $q$select public.cart_set('e0000000-0000-0000-0000-000000000002', 2)$q$), 'ok', 'cart');
select is(pg_temp.checkout('c0000000-0000-0000-0000-000000000002', 'c3', 'delivery'), 'ok', 'another checkout');
select is(public.record_charge_payment('evt_3', (select v from t where k = 'c3')::uuid, 100, 'pay_3', 'webhook'), 'amount_mismatch',
  'a wrong amount does not pay the order');
update public.charges set expires_at = now() - interval '1 minute' where id = (select v from t where k = 'c3')::uuid;
select is(public.charges_tick()::text, '1', 'the unpaid checkout expires');
select is((select o.status || '|' || l.stock from public.orders o, public.listings l
  where o.charge_id = (select v from t where k = 'c3')::uuid and l.id = 'e0000000-0000-0000-0000-000000000002'), 'expired|4',
  'its order closes and the stock goes back on sale');
select is(public.record_charge_payment('evt_4', (select v from t where k = 'c3')::uuid, 480000, 'pay_4', 'webhook'), 'refund_due',
  'a payment after expiry is marked for refund');
select is((select refund_due_centavos::text from public.charges where id = (select v from t where k = 'c3')::uuid), '480100',
  'both amounts are owed back');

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
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000002', $q$select public.pay_purchase_order('f0000000-0000-0000-0000-000000000004')$q$),
  'only the owner or an admin can pay purchase orders', 'sales staff cannot pay');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$insert into t select 'po', public.pay_purchase_order('f0000000-0000-0000-0000-000000000004')::text$q$),
  'ok', 'the buyer''s owner pays the purchase order online');
select is(public.record_charge_payment('evt_po', (select v from t where k = 'po')::uuid, 1000000, 'pay_po', 'webhook'), 'recorded',
  'the payment is recorded');
select is((select payment_status || ':' || (paid_online_at is not null) from public.purchase_orders where id = 'f0000000-0000-0000-0000-000000000004'),
  'paid:true', 'the purchase order is marked paid online');


-- ---------------------------------------------------------------- project milestones (no commission)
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
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000001', $q$select public.request_milestone_payment('9d000000-0000-0000-0000-000000000002', 1)$q$),
  'the customer has no VServe account linked to this project; send them the onboarding link first', 'online milestones need the customer''s account');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.request_milestone_payment('9d000000-0000-0000-0000-000000000001', 2)$q$),
  'contract not found', 'another company cannot ask');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000002', $q$insert into t select 'm2', public.request_milestone_payment('9d000000-0000-0000-0000-000000000001', 2)::text$q$),
  'ok', 'the installer asks for the delivery payment');
select is((select label || ':' || amount_centavos || ':' || status from public.project_milestones where id = (select v from t where k = 'm2')::uuid),
  'Delivery:18000000:requested', 'the amount comes from the accepted proposal');
select is(pg_temp.err_as('b1000000-0000-0000-0000-000000000002', $q$select public.request_milestone_payment('9d000000-0000-0000-0000-000000000001', 2)$q$),
  'payment for this milestone was already requested', 'once per milestone');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000002', format($q$select public.pay_milestone(%L)$q$, (select v from t where k = 'm2'))),
  'milestone not found', 'only the project''s customer pays');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$insert into t select 'mc', public.pay_milestone(%L)::text$q$, (select v from t where k = 'm2'))),
  'ok', 'the customer pays');
select is(public.record_charge_payment('evt_m', (select v from t where k = 'mc')::uuid, 18000000, 'pay_m', 'webhook'), 'recorded', 'paid');
select is((select status from public.project_milestones where id = (select v from t where k = 'm2')::uuid), 'paid',
  'the milestone is paid and held');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select string_agg(label || ':' || status, ',' order by pos) from public.project_payments('9d000000-0000-0000-0000-000000000001')$q$),
  'Contract:not_requested,Delivery:paid,Commissioning:not_requested', 'the customer sees the payment plan');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.project_payments('9d000000-0000-0000-0000-000000000001')$q$),
  '0', 'nobody else does');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000001', $q$select company_name || ':' || option_name from public.my_projects()$q$),
  'Buyer Solar:6 kWp', 'the customer''s projects');
select is(pg_temp.val_as('a2000000-0000-0000-0000-000000000001', $q$select string_agg(number || ':' || buyer_name, ',') from public.order_list(null, 'a2000000-0000-0000-0000-000000000000', null)$q$),
  (select number || ':Rosa Santos' from public.orders where seller_company_id = 'a2000000-0000-0000-0000-000000000000' and status = 'paid'),
  'a seller lists its orders with the buyer''s name, not expired checkouts');
select is(pg_temp.val_as('c0000000-0000-0000-0000-000000000002', $q$select count(*)::text from public.order_list(null, 'a2000000-0000-0000-0000-000000000000', null)$q$),
  '1', 'a buyer sees only their own orders (the expired one)');

select * from finish();
rollback;
