-- Prompt 17 part 2: cart and checkout, one payment rail for shop orders, parts purchase orders and
-- project milestones, verified-webhook payments with a 15-minute reconciliation.
-- Owner's decisions (2026-12-22): each listing has a flat delivery fee (pickup free where the seller
-- allows it); VServe's 5% commission applies to shop orders and parts orders paid online, not to project
-- milestones; VServe holds payments and releases them to sellers (part 3, docs/paymongo-holds.md).

insert into public.settings (key, value, description) values
  ('marketplace.payment_minutes', '60', 'Minutes a buyer has to pay before an unpaid checkout expires and stock is returned.'),
  ('payments.reconcile_url', 'null', 'Address of the reconcile-payments Edge Function, called every 15 minutes.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- delivery on listings
alter table public.listings
  add column delivery_fee_centavos bigint not null default 0 check (delivery_fee_centavos between 0 and 10000000),
  add column pickup_ok boolean not null default false;

create or replace function public.save_listing(p_company uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_price bigint := (p ->> 'price_centavos')::bigint;
  v_tiers jsonb := coalesce(p -> 'b2b_tiers', '[]');
  v_product uuid := (p ->> 'product_id')::uuid;
begin
  if not public.has_role(p_company, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can manage listings' using errcode = '42501';
  end if;
  if not public.market_seller_ok(p_company) then
    raise exception 'only Verified companies can sell in the marketplace' using errcode = '42501';
  end if;
  if not exists (select 1 from public.products where id = v_product and (company_id is null or company_id = p_company)) then
    raise exception 'product not found' using errcode = 'P0002';
  end if;
  if v_price is null or v_price <= 0 then raise exception 'enter a price' using errcode = '23514'; end if;
  if not public.valid_b2b_tiers(v_tiers, v_price) then
    raise exception 'quantity prices must start at 2 or more, go up in quantity and down in price, and stay below the unit price'
      using errcode = '23514';
  end if;
  if p_id is null then
    insert into public.listings (company_id, product_id, price_centavos, b2b_tiers, stock, lead_time_days, warranty_years,
      ships_from, returns_policy, active, delivery_fee_centavos, pickup_ok)
    values (p_company, v_product, v_price, v_tiers, coalesce((p ->> 'stock')::integer, 0), (p ->> 'lead_time_days')::integer,
      (p ->> 'warranty_years')::numeric, trim(p ->> 'ships_from'), trim(p ->> 'returns_policy'),
      coalesce((p ->> 'active')::boolean, true), coalesce((p ->> 'delivery_fee_centavos')::bigint, 0),
      coalesce((p ->> 'pickup_ok')::boolean, false))
    returning id into v_id;
  else
    update public.listings set price_centavos = v_price, b2b_tiers = v_tiers,
      stock = coalesce((p ->> 'stock')::integer, stock), lead_time_days = (p ->> 'lead_time_days')::integer,
      warranty_years = (p ->> 'warranty_years')::numeric, ships_from = trim(p ->> 'ships_from'),
      returns_policy = trim(p ->> 'returns_policy'), active = coalesce((p ->> 'active')::boolean, active),
      delivery_fee_centavos = coalesce((p ->> 'delivery_fee_centavos')::bigint, delivery_fee_centavos),
      pickup_ok = coalesce((p ->> 'pickup_ok')::boolean, pickup_ok)
    where id = p_id and company_id = p_company and product_id = v_product
    returning id into v_id;
    if v_id is null then raise exception 'listing not found' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end $$;

drop function public.market_search(text, text, uuid);
create function public.market_search(p_category text, p_q text, p_listing uuid)
returns table (listing_id uuid, product_id uuid, category text, brand text, model text, specs jsonb, datasheet_url text,
  certifications text[], price_centavos bigint, b2b_tiers jsonb, stock integer, lead_time_days integer,
  warranty_years numeric, ships_from text, returns_policy text, seller_id uuid, seller_name text, seller_slug text,
  seller_level text, seller_rating numeric, seller_reviews integer, sold_by_vserve boolean, updated_at timestamptz,
  delivery_fee_centavos bigint, pickup_ok boolean)
language sql stable security definer set search_path = '' as $$
  select l.id, p.id, p.category, p.brand, p.model, p.specs, p.datasheet_url, p.certifications, l.price_centavos,
    l.b2b_tiers, l.stock, l.lead_time_days, l.warranty_years, l.ships_from, l.returns_policy, c.id,
    public.company_display_name(c.id), c.slug, c.verification_level::text, c.rating_avg, c.rating_count,
    public.is_vserve_company(c.id), l.updated_at, l.delivery_fee_centavos, l.pickup_ok
  from public.listings l
  join public.products p on p.id = l.product_id
  join public.companies c on c.id = l.company_id
  where l.active and public.market_seller_ok(l.company_id)
    and (p_listing is null or l.id = p_listing)
    and (p_category is null or p.category = p_category)
    and (p_q is null or length(trim(p_q)) = 0
      or (p.brand || ' ' || p.model) ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%')
  limit 500;
$$;
revoke execute on function public.market_search(text, text, uuid) from public;
grant execute on function public.market_search(text, text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- cart
create table public.cart_items (
  owner_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  qty integer not null check (qty between 1 and 10000),
  added_at timestamptz not null default now(),
  primary key (owner_id, listing_id)
);
alter table public.cart_items enable row level security;
create policy cart_items_own on public.cart_items for select to authenticated using (owner_id = auth.uid());
revoke all on public.cart_items from anon, authenticated;
grant select on public.cart_items to authenticated;

create or replace function public.cart_set(p_listing uuid, p_qty integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if coalesce(p_qty, 0) <= 0 then
    delete from public.cart_items where owner_id = auth.uid() and listing_id = p_listing;
    return;
  end if;
  if p_qty > 10000 then raise exception 'quantity too large' using errcode = '23514'; end if;
  if not exists (select 1 from public.listings where id = p_listing and active and public.market_seller_ok(company_id)) then
    raise exception 'this item is not for sale' using errcode = 'P0002';
  end if;
  insert into public.cart_items (owner_id, listing_id, qty) values (auth.uid(), p_listing, p_qty)
  on conflict (owner_id, listing_id) do update set qty = excluded.qty;
end $$;
revoke execute on function public.cart_set(uuid, integer) from public, anon;
grant execute on function public.cart_set(uuid, integer) to authenticated;

-- Unit price for a quantity: business buyers (buying for a company) get the quantity price.
create or replace function public.listing_unit_price(l public.listings, p_qty integer, p_business boolean) returns bigint
language sql immutable set search_path = '' as $$
  select coalesce(
    (select (t ->> 'price_centavos')::bigint from jsonb_array_elements(l.b2b_tiers) t
     where p_business and (t ->> 'min_qty')::integer <= p_qty
     order by (t ->> 'min_qty')::integer desc limit 1),
    l.price_centavos);
$$;

-- ---------------------------------------------------------------- charges (one payment, any purpose)
create table public.charges (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('order', 'po', 'milestone')),
  payer_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  amount_centavos bigint not null check (amount_centavos > 0),
  description text not null check (length(description) between 2 and 200),
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired', 'cancelled')),
  expires_at timestamptz not null,
  session_id text,
  provider_payment_id text,
  paid_at timestamptz,
  refund_due_centavos bigint not null default 0 check (refund_due_centavos >= 0),
  created_at timestamptz not null default now()
);
create index charges_pending_idx on public.charges (created_at) where status = 'pending';
-- Every PayMongo payment counted once, whether it arrived by webhook or by reconciliation.
create table public.charge_payments (
  provider_payment_id text primary key,
  charge_id uuid not null references public.charges (id) on delete cascade,
  event_id text not null,
  amount_centavos bigint not null,
  source text not null check (source in ('webhook', 'reconcile')),
  outcome text not null,
  received_at timestamptz not null default now()
);
alter table public.charges enable row level security;
alter table public.charge_payments enable row level security;
create policy charges_select on public.charges for select to authenticated using (payer_id = auth.uid() or public.is_admin());
create policy charge_payments_select on public.charge_payments for select to authenticated using (public.is_admin());
revoke all on public.charges, public.charge_payments from anon, authenticated;
grant select on public.charges, public.charge_payments to authenticated;

create or replace function public.payment_minutes() returns integer
language sql stable set search_path = '' as $$
  select coalesce((select (value #>> '{}')::integer from public.settings where key = 'marketplace.payment_minutes'), 60);
$$;

create or replace function public.set_charge_session(p_charge uuid, p_session text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.charges set session_id = p_session
  where id = p_charge and payer_id = auth.uid() and status = 'pending' and expires_at > now();
  if not found then raise exception 'not payable' using errcode = '55000'; end if;
end $$;
revoke execute on function public.set_charge_session(uuid, text) from public, anon;
grant execute on function public.set_charge_session(uuid, text) to authenticated;

-- ---------------------------------------------------------------- orders
create sequence public.order_number_seq;
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default ('VS-' || lpad(nextval('public.order_number_seq')::text, 6, '0')),
  charge_id uuid not null references public.charges (id) on delete restrict,
  buyer_id uuid not null references public.profiles (id) on delete cascade,
  buyer_company_id uuid references public.companies (id) on delete set null,
  seller_company_id uuid not null references public.companies (id) on delete restrict,
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'paid', 'shipped', 'delivered', 'released', 'expired', 'cancelled', 'refunded', 'disputed')),
  fulfilment text not null check (fulfilment in ('delivery', 'pickup')),
  delivery_address text check (length(delivery_address) <= 500),
  contact_phone text not null check (contact_phone ~ '^\+639[0-9]{9}$'),
  buyer_note text check (length(buyer_note) <= 500),
  items_centavos bigint not null check (items_centavos > 0),
  delivery_fee_centavos bigint not null check (delivery_fee_centavos >= 0),
  total_centavos bigint not null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (total_centavos = items_centavos + delivery_fee_centavos),
  check (fulfilment = 'pickup' or length(trim(coalesce(delivery_address, ''))) >= 10)
);
create index orders_buyer_idx on public.orders (buyer_id, created_at desc);
create index orders_seller_idx on public.orders (seller_company_id, created_at desc);
create index orders_charge_idx on public.orders (charge_id);
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  listing_id uuid references public.listings (id) on delete set null,
  product_id uuid not null references public.products (id) on delete restrict,
  category text not null,
  brand text not null,
  model text not null,
  qty integer not null check (qty > 0),
  unit_price_centavos bigint not null check (unit_price_centavos > 0),
  line_centavos bigint not null,
  check (line_centavos = qty * unit_price_centavos)
);
create index order_items_order_idx on public.order_items (order_id);
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
create policy orders_select on public.orders for select to authenticated
  using (buyer_id = auth.uid() or public.is_member(seller_company_id) or public.is_admin());
create policy order_items_select on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id
    and (o.buyer_id = auth.uid() or public.is_member(o.seller_company_id) or public.is_admin())));
revoke all on public.orders, public.order_items from anon, authenticated;
grant select on public.orders, public.order_items to authenticated;

-- Turns the cart into one order per seller under one charge. Prices, delivery fees and stock are
-- checked here; stock is held until the charge is paid or expires.
create or replace function public.checkout_cart(p_fulfilment text, p_address text, p_phone text, p_note text,
  p_company uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_charge uuid;
  v_total bigint := 0;
  v_count integer := 0;
  s record;
  i record;
  v_order uuid;
  v_items bigint;
  v_fee bigint;
  v_business boolean := p_company is not null;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if (select privacy_consent_at from public.profiles where id = auth.uid()) is null then
    raise exception 'agree to the privacy notice first' using errcode = '42501';
  end if;
  if p_fulfilment not in ('delivery', 'pickup') then raise exception 'choose delivery or pickup' using errcode = '23514'; end if;
  if p_fulfilment = 'delivery' and length(trim(coalesce(p_address, ''))) < 10 then
    raise exception 'enter the delivery address' using errcode = '23514';
  end if;
  if coalesce(p_phone, '') !~ '^\+639[0-9]{9}$' then raise exception 'enter a mobile number' using errcode = '23514'; end if;
  if v_business and not public.is_member(p_company) then raise exception 'company not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.cart_items where owner_id = auth.uid()) then
    raise exception 'your cart is empty' using errcode = '23514';
  end if;
  -- Lock the listings in the cart.
  perform 1 from public.listings l join public.cart_items c on c.listing_id = l.id
  where c.owner_id = auth.uid() for update of l;
  for i in select c.qty, l.* from public.cart_items c join public.listings l on l.id = c.listing_id where c.owner_id = auth.uid() loop
    if not i.active or not public.market_seller_ok(i.company_id) then
      raise exception 'an item in your cart is no longer for sale' using errcode = '55000';
    end if;
    if i.qty > i.stock then raise exception 'not enough stock for an item in your cart' using errcode = '55000'; end if;
    if p_fulfilment = 'pickup' and not i.pickup_ok then
      raise exception 'a seller in your cart does not offer pickup' using errcode = '23514';
    end if;
    if v_business and public.is_member(i.company_id) then
      raise exception 'you cannot buy from your own company' using errcode = '23514';
    end if;
  end loop;
  insert into public.charges (kind, amount_centavos, description, expires_at)
  values ('order', 1, 'Equipment order', now() + make_interval(mins => public.payment_minutes()))
  returning id into v_charge;
  for s in select distinct l.company_id from public.cart_items c join public.listings l on l.id = c.listing_id
    where c.owner_id = auth.uid() order by l.company_id loop
    v_items := 0;
    insert into public.orders (charge_id, buyer_id, buyer_company_id, seller_company_id, fulfilment, delivery_address,
      contact_phone, buyer_note, items_centavos, delivery_fee_centavos, total_centavos)
    values (v_charge, auth.uid(), p_company, s.company_id, p_fulfilment,
      case when p_fulfilment = 'delivery' then trim(p_address) end, p_phone, nullif(left(trim(coalesce(p_note, '')), 500), ''),
      1, 0, 1)
    returning id into v_order;
    for i in select c.qty, l.*, p.category, p.brand, p.model from public.cart_items c
      join public.listings l on l.id = c.listing_id join public.products p on p.id = l.product_id
      where c.owner_id = auth.uid() and l.company_id = s.company_id loop
      insert into public.order_items (order_id, listing_id, product_id, category, brand, model, qty, unit_price_centavos, line_centavos)
      select v_order, i.id, i.product_id, i.category, i.brand, i.model, i.qty, u, u * i.qty
      from (select public.listing_unit_price(l, i.qty, v_business) u from public.listings l where l.id = i.id) x;
      update public.listings set stock = stock - i.qty where id = i.id;
    end loop;
    select sum(line_centavos) into v_items from public.order_items where order_id = v_order;
    v_fee := case when p_fulfilment = 'pickup' then 0 else
      (select max(l.delivery_fee_centavos) from public.cart_items c join public.listings l on l.id = c.listing_id
       where c.owner_id = auth.uid() and l.company_id = s.company_id) end;
    update public.orders set items_centavos = v_items, delivery_fee_centavos = v_fee, total_centavos = v_items + v_fee
    where id = v_order;
    v_total := v_total + v_items + v_fee;
    v_count := v_count + 1;
  end loop;
  update public.charges set amount_centavos = v_total,
    description = case when v_count = 1 then 'Equipment order' else 'Equipment order from ' || v_count || ' sellers' end
  where id = v_charge;
  delete from public.cart_items where owner_id = auth.uid();
  return v_charge;
end $$;
revoke execute on function public.checkout_cart(text, text, text, text, uuid) from public, anon;
grant execute on function public.checkout_cart(text, text, text, text, uuid) to authenticated;

-- ---------------------------------------------------------------- parts purchase orders, paid online
alter table public.purchase_orders add column charge_id uuid references public.charges (id) on delete set null;
alter table public.purchase_orders add column paid_online_at timestamptz;

create or replace function public.pay_purchase_order(p_po uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  po public.purchase_orders;
  v_charge uuid;
begin
  select * into po from public.purchase_orders where id = p_po for update;
  if po.id is null or not public.is_member(po.buyer_company_id) then raise exception 'purchase order not found' using errcode = 'P0002'; end if;
  if not public.has_role(po.buyer_company_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can pay purchase orders' using errcode = '42501';
  end if;
  if po.status = 'cancelled' or po.payment_status <> 'offline' then raise exception 'not payable' using errcode = '55000'; end if;
  if po.charge_id is not null and exists (select 1 from public.charges where id = po.charge_id and status = 'pending' and expires_at > now()) then
    return po.charge_id;
  end if;
  insert into public.charges (kind, amount_centavos, description, expires_at)
  values ('po', po.total_centavos, 'Purchase order ' || po.number, now() + make_interval(mins => public.payment_minutes()))
  returning id into v_charge;
  update public.purchase_orders set charge_id = v_charge where id = po.id;
  return v_charge;
end $$;
revoke execute on function public.pay_purchase_order(uuid) from public, anon;
grant execute on function public.pay_purchase_order(uuid) to authenticated;

-- ---------------------------------------------------------------- project milestones
create table public.project_milestones (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.contracts (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  position integer not null check (position between 1 and 8),
  label text not null,
  pct numeric(5, 2) not null,
  amount_centavos bigint not null check (amount_centavos > 0),
  status text not null default 'requested' check (status in ('requested', 'paid', 'confirmed', 'released', 'cancelled')),
  charge_id uuid references public.charges (id) on delete set null,
  requested_at timestamptz not null default now(),
  paid_at timestamptz,
  confirmed_at timestamptz,
  unique (contract_id, position)
);
alter table public.project_milestones enable row level security;

-- The customer of a contract: the signed-in owner of the lead's customer profile, or of the proposal request.
create or replace function public.contract_customer(p_contract uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select cp.owner_id from public.contracts k join public.leads l on l.id = k.lead_id
     join public.customer_profiles cp on cp.id = l.customer_profile_id where k.id = p_contract),
    (select r.owner_id from public.contracts k join public.request_invites i on i.lead_id = k.lead_id
     join public.proposal_requests r on r.id = i.request_id where k.id = p_contract limit 1));
$$;
revoke execute on function public.contract_customer(uuid) from public, anon, authenticated;

create policy project_milestones_select on public.project_milestones for select to authenticated
  using (public.is_member(company_id) or public.is_admin() or public.contract_customer(contract_id) = auth.uid());
revoke all on public.project_milestones from anon, authenticated;
grant select on public.project_milestones to authenticated;

create or replace function public.request_milestone_payment(p_contract uuid, p_position integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  k public.contracts;
  m jsonb;
  v_id uuid;
  v_customer uuid;
begin
  select * into k from public.contracts where id = p_contract;
  if k.id is null or not public.is_member(k.company_id) then raise exception 'contract not found' using errcode = 'P0002'; end if;
  if not public.has_role(k.company_id, array['owner', 'admin', 'sales']::public.member_role[]) then
    raise exception 'only the owner, an admin or sales can ask for payment' using errcode = '42501';
  end if;
  v_customer := public.contract_customer(k.id);
  if v_customer is null then
    raise exception 'the customer has no VServe account linked to this project; send them the onboarding link first' using errcode = '55000';
  end if;
  select ms into m
  from public.proposals pr join public.acceptances a on a.proposal_id = pr.id,
    jsonb_array_elements(pr.snapshot -> 'options') o, jsonb_array_elements(o -> 'milestones') with ordinality as x(ms, pos)
  where pr.id = k.proposal_id and (o ->> 'position')::integer = a.option_position and x.pos = p_position;
  if m is null then raise exception 'milestone not found' using errcode = 'P0002'; end if;
  insert into public.project_milestones (contract_id, company_id, position, label, pct, amount_centavos)
  values (k.id, k.company_id, p_position, m ->> 'label', (m ->> 'pct')::numeric, (m ->> 'amountCentavos')::bigint)
  on conflict (contract_id, position) do nothing
  returning id into v_id;
  if v_id is null then raise exception 'payment for this milestone was already requested' using errcode = '55000'; end if;
  perform public.notify_profile(v_customer, 'milestone_requested',
    public.company_display_name(k.company_id) || ' asks for the ' || (m ->> 'label') || ' payment',
    'You can pay ' || to_char((m ->> 'amountCentavos')::bigint / 100.0, 'FM₱999,999,990.00') ||
    ' online. VServe holds it and pays the company when you confirm this stage is done.', '/me/projects');
  return v_id;
end $$;
revoke execute on function public.request_milestone_payment(uuid, integer) from public, anon;
grant execute on function public.request_milestone_payment(uuid, integer) to authenticated;

create or replace function public.pay_milestone(p_milestone uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ms public.project_milestones;
  v_charge uuid;
begin
  select * into ms from public.project_milestones where id = p_milestone for update;
  if ms.id is null or public.contract_customer(ms.contract_id) is distinct from auth.uid() then
    raise exception 'milestone not found' using errcode = 'P0002';
  end if;
  if ms.status <> 'requested' then raise exception 'not payable' using errcode = '55000'; end if;
  if ms.charge_id is not null and exists (select 1 from public.charges where id = ms.charge_id and status = 'pending' and expires_at > now()) then
    return ms.charge_id;
  end if;
  insert into public.charges (kind, amount_centavos, description, expires_at)
  values ('milestone', ms.amount_centavos, left(ms.label || ' payment, ' || public.company_display_name(ms.company_id), 200),
    now() + make_interval(mins => public.payment_minutes()))
  returning id into v_charge;
  update public.project_milestones set charge_id = v_charge where id = ms.id;
  return v_charge;
end $$;
revoke execute on function public.pay_milestone(uuid) from public, anon;
grant execute on function public.pay_milestone(uuid) to authenticated;

-- ---------------------------------------------------------------- recording payments
-- Called by the paymongo-webhook (verified signature) and reconcile-payments Edge Functions with the
-- service role. Each PayMongo payment is counted once, by payment id; event ids are stored too.
create or replace function public.record_charge_payment(p_event text, p_charge uuid, p_amount bigint, p_payment text,
  p_source text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c public.charges;
  v_outcome text;
  o record;
begin
  if p_source not in ('webhook', 'reconcile') then raise exception 'bad source' using errcode = '22023'; end if;
  if p_source = 'webhook' then
    insert into public.payment_events (event_id) values (p_event) on conflict do nothing;
    if not found then return 'duplicate'; end if;
  end if;
  if exists (select 1 from public.charge_payments where provider_payment_id = p_payment) then return 'duplicate'; end if;
  select * into c from public.charges where id = p_charge for update;
  if c.id is null then return 'unknown_charge'; end if;
  if c.status = 'pending' and p_amount = c.amount_centavos then
    update public.charges set status = 'paid', paid_at = now(), provider_payment_id = p_payment where id = c.id;
    if c.kind = 'order' then
      update public.orders set status = 'paid', paid_at = now() where charge_id = c.id and status = 'pending_payment';
      for o in select * from public.orders where charge_id = c.id loop
        perform public.notify_company(o.seller_company_id, array['owner', 'admin', 'sales']::public.member_role[], 'order_paid',
          'New paid order ' || o.number, 'A buyer paid for order ' || o.number || '. Ship it within your stated lead time and add the serial numbers.',
          '/w/' || (select slug from public.companies where id = o.seller_company_id) || '/store/orders/' || o.id);
      end loop;
    elsif c.kind = 'po' then
      update public.purchase_orders set payment_status = 'paid', paid_online_at = now(),
        payment_note = 'Paid online through VServe' where charge_id = c.id;
      perform public.notify_company(po.supplier_company_id, array['owner', 'admin', 'sales']::public.member_role[], 'po_paid',
        'Purchase order ' || po.number || ' is paid', 'VServe holds the payment and releases it after delivery is confirmed.', null)
      from public.purchase_orders po where po.charge_id = c.id;
    elsif c.kind = 'milestone' then
      update public.project_milestones set status = 'paid', paid_at = now() where charge_id = c.id and status = 'requested';
      perform public.notify_company(ms.company_id, array['owner', 'admin', 'sales']::public.member_role[], 'milestone_paid',
        'The customer paid the ' || ms.label || ' milestone', 'VServe holds it until the customer confirms this stage is done.', null)
      from public.project_milestones ms where ms.charge_id = c.id;
    end if;
    v_outcome := 'recorded';
  else
    -- Paid twice, paid after the window closed, or a different amount: the money goes back.
    update public.charges set refund_due_centavos = refund_due_centavos + p_amount where id = c.id;
    v_outcome := case when p_amount <> c.amount_centavos then 'amount_mismatch' else 'refund_due' end;
  end if;
  insert into public.charge_payments (provider_payment_id, charge_id, event_id, amount_centavos, source, outcome)
  values (p_payment, c.id, p_event, p_amount, p_source, v_outcome);
  return v_outcome;
end $$;
revoke execute on function public.record_charge_payment(text, uuid, bigint, text, text) from public, anon, authenticated;
grant execute on function public.record_charge_payment(text, uuid, bigint, text, text) to service_role;

-- Charges with a checkout session that the webhook may have missed: still pending after 15 minutes,
-- or expired in the last day (a late payment then becomes a refund).
create or replace function public.unsettled_charges() returns table (id uuid, session_id text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.session_id from public.charges c
  where c.session_id is not null
    and ((c.status = 'pending' and c.created_at < now() - interval '15 minutes')
      or (c.status = 'expired' and c.expires_at > now() - interval '1 day'))
  order by c.created_at limit 200;
$$;
revoke execute on function public.unsettled_charges() from public, anon, authenticated;
grant execute on function public.unsettled_charges() to service_role;

-- Unpaid checkouts expire: orders close and their stock goes back on sale.
create or replace function public.charges_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  n integer := 0;
begin
  for c in select * from public.charges where status = 'pending' and expires_at < now() for update loop
    update public.charges set status = 'expired' where id = c.id;
    if c.kind = 'order' then
      update public.listings l set stock = stock + x.qty
      from (select oi.listing_id, sum(oi.qty) qty from public.order_items oi join public.orders o on o.id = oi.order_id
            where o.charge_id = c.id and o.status = 'pending_payment' and oi.listing_id is not null group by oi.listing_id) x
      where l.id = x.listing_id;
      update public.orders set status = 'expired' where charge_id = c.id and status = 'pending_payment';
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.charges_tick() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $s$select cron.schedule('charges-tick', '*/5 * * * *', 'select public.charges_tick()')$s$;
    if exists (select 1 from pg_available_extensions where name = 'pg_net') then
      create extension if not exists pg_net;
      execute $s$select cron.schedule('reconcile-payments', '*/15 * * * *', $c$
        select net.http_post(
          url := (select value #>> '{}' from public.settings where key = 'payments.reconcile_url'),
          headers := jsonb_build_object('content-type', 'application/json', 'x-cron-key',
            (select decrypted_secret from vault.decrypted_secrets where name = 'notify_cron_key')),
          body := '{}'::jsonb)
        where (select value #>> '{}' from public.settings where key = 'payments.reconcile_url') is not null
          and exists (select 1 from vault.decrypted_secrets where name = 'notify_cron_key')
      $c$)$s$;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------- reads for the pages
-- Orders the caller may see (as buyer, seller member or admin), filtered by charge, seller or one order.
create or replace function public.order_list(p_charge uuid, p_seller uuid, p_order uuid)
returns table (id uuid, number text, charge_id uuid, status text, fulfilment text, delivery_address text,
  contact_phone text, buyer_note text, items_centavos bigint, delivery_fee_centavos bigint, total_centavos bigint,
  seller_id uuid, seller_name text, seller_slug text, buyer_id uuid, buyer_name text, buyer_company text,
  created_at timestamptz, paid_at timestamptz, items jsonb)
language sql stable security definer set search_path = '' as $$
  select o.id, o.number, o.charge_id, o.status, o.fulfilment, o.delivery_address, o.contact_phone, o.buyer_note,
    o.items_centavos, o.delivery_fee_centavos, o.total_centavos, o.seller_company_id,
    public.company_display_name(o.seller_company_id), (select slug from public.companies where id = o.seller_company_id),
    o.buyer_id, (select full_name from public.profiles where id = o.buyer_id),
    case when o.buyer_company_id is not null then public.company_display_name(o.buyer_company_id) end,
    o.created_at, o.paid_at,
    (select coalesce(jsonb_agg(jsonb_build_object('brand', i.brand, 'model', i.model, 'category', i.category, 'qty', i.qty,
      'unit_price_centavos', i.unit_price_centavos, 'line_centavos', i.line_centavos) order by i.brand, i.model), '[]')
     from public.order_items i where i.order_id = o.id)
  from public.orders o
  where (o.buyer_id = auth.uid() or public.is_member(o.seller_company_id) or public.is_admin())
    and (p_charge is null or o.charge_id = p_charge)
    and (p_seller is null or o.seller_company_id = p_seller)
    and (p_order is null or o.id = p_order)
    and (p_charge is not null or p_order is not null or o.status <> 'expired' or o.buyer_id = auth.uid())
  order by o.created_at desc
  limit 300;
$$;
revoke execute on function public.order_list(uuid, uuid, uuid) from public, anon;
grant execute on function public.order_list(uuid, uuid, uuid) to authenticated;

-- A contract's payment plan (from the accepted proposal) with each milestone's status.
create or replace function public.project_payments(p_contract uuid)
returns table (pos integer, label text, pct numeric, amount_centavos bigint, milestone_id uuid, status text,
  charge_id uuid, paid_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.pos::integer, x.ms ->> 'label', (x.ms ->> 'pct')::numeric, (x.ms ->> 'amountCentavos')::bigint,
    m.id, coalesce(m.status, 'not_requested'), m.charge_id, m.paid_at
  from public.contracts k
  join public.proposals pr on pr.id = k.proposal_id
  join public.acceptances a on a.proposal_id = pr.id
  cross join lateral jsonb_array_elements(pr.snapshot -> 'options') o
  cross join lateral jsonb_array_elements(o -> 'milestones') with ordinality as x(ms, pos)
  left join public.project_milestones m on m.contract_id = k.id and m.position = x.pos
  where k.id = p_contract and (o ->> 'position')::integer = a.option_position
    and (public.is_member(k.company_id) or public.contract_customer(k.id) = auth.uid() or public.is_admin())
  order by x.pos;
$$;
revoke execute on function public.project_payments(uuid) from public, anon;
grant execute on function public.project_payments(uuid) to authenticated;

-- The signed-in customer's projects (contracts from accepted proposals).
create or replace function public.my_projects()
returns table (contract_id uuid, company_name text, option_name text, accepted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select k.id, public.company_display_name(k.company_id), a.option_name, a.accepted_at
  from public.contracts k join public.acceptances a on a.id = k.acceptance_id
  where public.contract_customer(k.id) = auth.uid()
  order by a.accepted_at desc;
$$;
revoke execute on function public.my_projects() from public, anon;
grant execute on function public.my_projects() to authenticated;
