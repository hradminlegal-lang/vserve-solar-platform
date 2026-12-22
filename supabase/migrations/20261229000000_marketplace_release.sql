-- Prompt 17 part 3: shipments with serials, release to sellers, payouts, disputes, refunds, Odoo queue.
-- Owner's decisions (2026-12-22): money is released when the buyer confirms, or 7 days after the seller
-- records delivery (or the installer marks a project stage done) with no open dispute; buyer or seller can
-- cancel a paid order before it ships, with a full refund; after a partial refund the 5% commission is
-- taken on what the seller keeps; "Sold by VServe" orders become draft quotations in Odoo.
-- VServe's own sales need no payout (docs/paymongo-holds.md): VServe already holds that money.

insert into public.settings (key, value, description) values
  ('marketplace.dispute_days', '7', 'Days VServe has to decide a marketplace dispute.'),
  ('odoo.sync_url', 'null', 'Address of the odoo-sync Edge Function, called every 15 minutes.')
on conflict (key) do nothing;

create or replace function public.setting_int(p_key text, p_default integer) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::integer from public.settings where key = p_key), p_default);
$$;
revoke execute on function public.setting_int(text, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------- columns on the three kinds of sale
alter table public.orders add column release_at timestamptz;
alter table public.purchase_orders
  add column settlement text check (settlement in ('held', 'disputed', 'released', 'refunded')),
  add column supplier_delivered_at timestamptz,
  add column release_at timestamptz;
alter table public.project_milestones drop constraint project_milestones_status_check;
alter table public.project_milestones
  add constraint project_milestones_status_check
    check (status in ('requested', 'paid', 'confirmed', 'released', 'cancelled', 'disputed', 'refunded')),
  add column done_at timestamptz,
  add column release_at timestamptz;

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  tracking text check (length(tracking) <= 300),
  shipped_by uuid references public.profiles (id) on delete set null default auth.uid(),
  shipped_at timestamptz not null default now(),
  delivered_at timestamptz
);
create table public.shipment_serials (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  order_item_id uuid not null references public.order_items (id) on delete cascade,
  serial text not null check (length(serial) between 1 and 80),
  unique (order_item_id, serial)
);

-- ---------------------------------------------------------------- ledger: payouts, refunds, disputes
create table public.sale_payouts (
  id uuid primary key default gen_random_uuid(),
  charge_id uuid not null references public.charges (id) on delete restrict,
  order_id uuid unique references public.orders (id) on delete restrict,
  po_id uuid unique references public.purchase_orders (id) on delete restrict,
  milestone_id uuid unique references public.project_milestones (id) on delete restrict,
  company_id uuid not null references public.companies (id) on delete restrict,
  gross_centavos bigint not null check (gross_centavos > 0),
  commission_pct numeric(5, 2) not null check (commission_pct between 0 and 100),
  commission_centavos bigint not null check (commission_centavos >= 0),
  amount_centavos bigint not null check (amount_centavos > 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  reference text check (length(reference) <= 200),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  check (num_nonnulls(order_id, po_id, milestone_id) = 1),
  check (amount_centavos = gross_centavos - commission_centavos)
);
create index sale_payouts_company_idx on public.sale_payouts (company_id, created_at desc);
create table public.sale_refunds (
  id uuid primary key default gen_random_uuid(),
  charge_id uuid not null references public.charges (id) on delete restrict,
  order_id uuid references public.orders (id) on delete restrict,
  po_id uuid references public.purchase_orders (id) on delete restrict,
  milestone_id uuid references public.project_milestones (id) on delete restrict,
  provider_payment_id text not null,
  amount_centavos bigint not null check (amount_centavos > 0),
  reason text not null check (length(reason) between 3 and 300),
  -- processing without a provider id = the call to PayMongo was not answered; staff check before retrying.
  status text not null default 'pending' check (status in ('pending', 'processing', 'done', 'failed')),
  provider_refund_id text,
  error text check (length(error) <= 300),
  reference text check (length(reference) <= 200),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  done_at timestamptz,
  check (num_nonnulls(order_id, po_id, milestone_id) <= 1)
);
create index sale_refunds_open_idx on public.sale_refunds (created_at) where status <> 'done';
create table public.sale_disputes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders (id) on delete restrict,
  po_id uuid references public.purchase_orders (id) on delete restrict,
  milestone_id uuid references public.project_milestones (id) on delete restrict,
  seller_company_id uuid not null references public.companies (id) on delete restrict,
  opened_by uuid references public.profiles (id) on delete set null default auth.uid(),
  opened_role text not null check (opened_role in ('buyer', 'seller')),
  reason text not null check (length(reason) between 10 and 2000),
  photos text[] not null default '{}' check (cardinality(photos) <= 5),
  status text not null default 'open' check (status in ('open', 'resolved')),
  due_at timestamptz not null,
  refund_centavos bigint check (refund_centavos >= 0),
  resolution text check (length(resolution) <= 2000),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  check (num_nonnulls(order_id, po_id, milestone_id) = 1)
);
create unique index sale_disputes_order_open on public.sale_disputes (order_id) where status = 'open';
create unique index sale_disputes_po_open on public.sale_disputes (po_id) where status = 'open';
create unique index sale_disputes_milestone_open on public.sale_disputes (milestone_id) where status = 'open';

-- ---------------------------------------------------------------- one view of the three kinds of sale
-- Internal. state: none (unpaid, cancelled), held, disputed, released, refunded.
create or replace function public.sale_info(p_kind text, p_id uuid)
returns table (charge_id uuid, seller_id uuid, buyer_id uuid, buyer_company_id uuid, items bigint, total bigint,
  state text, label text, commission boolean, seller_link text, buyer_link text)
language sql stable security definer set search_path = '' as $$
  select o.charge_id, o.seller_company_id, o.buyer_id, null::uuid, o.items_centavos, o.total_centavos,
    case when o.status in ('paid', 'shipped', 'delivered') then 'held'
      when o.status in ('disputed', 'released', 'refunded') then o.status else 'none' end,
    'Order ' || o.number, true, '/w/' || c.slug || '/store/orders/' || o.id, '/me/orders/' || o.id
  from public.orders o join public.companies c on c.id = o.seller_company_id
  where p_kind = 'order' and o.id = p_id
  union all
  select p.charge_id, p.supplier_company_id, null, p.buyer_company_id, p.items_centavos, p.total_centavos,
    coalesce(p.settlement, 'none'), 'Purchase order ' || p.number, true,
    '/w/' || s.slug || '/parts/po/' || p.id, '/w/' || b.slug || '/parts/po/' || p.id
  from public.purchase_orders p join public.companies s on s.id = p.supplier_company_id
  join public.companies b on b.id = p.buyer_company_id
  where p_kind = 'po' and p.id = p_id
  union all
  select m.charge_id, m.company_id, public.contract_customer(m.contract_id), null, m.amount_centavos, m.amount_centavos,
    case when m.status in ('paid', 'confirmed') then 'held'
      when m.status in ('disputed', 'released', 'refunded') then m.status else 'none' end,
    m.label || ' payment', false,
    '/w/' || c.slug || '/leads/' || (select lead_id from public.contracts where id = m.contract_id), '/me/projects'
  from public.project_milestones m join public.companies c on c.id = m.company_id
  where p_kind = 'milestone' and m.id = p_id;
$$;
revoke execute on function public.sale_info(text, uuid) from public, anon, authenticated;

-- The caller's side of a sale: 'buyer', 'seller' or null. Roles that may act, not just look.
create or replace function public.sale_side(p_kind text, p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then null
    when s.buyer_id = auth.uid() then 'buyer'
    when s.buyer_company_id is not null
      and public.has_role(s.buyer_company_id, array['owner', 'admin', 'engineer']::public.member_role[]) then 'buyer'
    when public.has_role(s.seller_id, array['owner', 'admin', 'sales']::public.member_role[]) then 'seller'
  end from public.sale_info(p_kind, p_id) s;
$$;
revoke execute on function public.sale_side(text, uuid) from public, anon, authenticated;

create or replace function public.can_see_sale(p_order uuid, p_po uuid, p_milestone uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or exists (
    select 1 from public.sale_info(
      case when p_order is not null then 'order' when p_po is not null then 'po' else 'milestone' end,
      coalesce(p_order, p_po, p_milestone)) s
    where s.buyer_id = auth.uid() or public.is_member(s.seller_id)
      or (s.buyer_company_id is not null and public.is_member(s.buyer_company_id)));
$$;
revoke execute on function public.can_see_sale(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_see_sale(uuid, uuid, uuid) to authenticated;

alter table public.shipments enable row level security;
alter table public.shipment_serials enable row level security;
alter table public.sale_payouts enable row level security;
alter table public.sale_refunds enable row level security;
alter table public.sale_disputes enable row level security;
create policy shipments_select on public.shipments for select to authenticated
  using (public.can_see_sale(order_id, null, null));
create policy shipment_serials_select on public.shipment_serials for select to authenticated
  using (exists (select 1 from public.shipments s where s.id = shipment_id and public.can_see_sale(s.order_id, null, null)));
-- Payouts show the commission: the seller's side and VServe only, never the buyer.
create policy sale_payouts_select on public.sale_payouts for select to authenticated
  using (public.is_member(company_id) or public.is_admin());
create policy sale_refunds_select on public.sale_refunds for select to authenticated
  using (public.is_admin()
    or (num_nonnulls(order_id, po_id, milestone_id) = 1 and public.can_see_sale(order_id, po_id, milestone_id))
    or exists (select 1 from public.charges c where c.id = charge_id and c.payer_id = auth.uid()));
create policy sale_disputes_select on public.sale_disputes for select to authenticated
  using (public.can_see_sale(order_id, po_id, milestone_id));
revoke all on public.shipments, public.shipment_serials, public.sale_payouts, public.sale_refunds, public.sale_disputes
  from anon, authenticated;
grant select on public.shipments, public.shipment_serials, public.sale_payouts, public.sale_refunds, public.sale_disputes
  to authenticated;

create or replace function public.notify_sale(p_kind text, p_id uuid, p_to text, p_event text, p_subject text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s record;
begin
  select * into s from public.sale_info(p_kind, p_id);
  if p_to = 'seller' then
    perform public.notify_company(s.seller_id, array['owner', 'admin', 'sales']::public.member_role[], p_event, p_subject, p_body, s.seller_link);
  elsif s.buyer_company_id is not null then
    perform public.notify_company(s.buyer_company_id, array['owner', 'admin', 'engineer']::public.member_role[], p_event, p_subject, p_body, s.buyer_link);
  elsif s.buyer_id is not null then
    perform public.notify_profile(s.buyer_id, p_event, p_subject, p_body, s.buyer_link);
  end if;
end $$;
revoke execute on function public.notify_sale(text, uuid, text, text, text, text) from public, anon, authenticated;

create or replace function public.peso_text(p_centavos bigint) returns text
language sql immutable set search_path = '' as $$
  select to_char(p_centavos / 100.0, 'FM₱999,999,999,990.00');
$$;

create or replace function public.lock_sale(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'order' then perform 1 from public.orders where id = p_id for update;
  elsif p_kind = 'po' then perform 1 from public.purchase_orders where id = p_id for update;
  elsif p_kind = 'milestone' then perform 1 from public.project_milestones where id = p_id for update;
  else raise exception 'sale not found' using errcode = 'P0002';
  end if;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
end $$;
revoke execute on function public.lock_sale(text, uuid) from public, anon, authenticated;

create or replace function public.set_sale_state(p_kind text, p_id uuid, p_state text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'order' then update public.orders set status = p_state, release_at = null where id = p_id;
  elsif p_kind = 'po' then update public.purchase_orders set settlement = p_state, release_at = null where id = p_id;
  else update public.project_milestones set status = p_state, release_at = null where id = p_id;
  end if;
end $$;
revoke execute on function public.set_sale_state(text, uuid, text) from public, anon, authenticated;

-- The only way money leaves "held": refund part or all, pay the seller the rest less commission.
-- Commission is on the item total (not the delivery fee), after any refund. VServe's own sales: no payout.
create or replace function public.settle_sale(p_kind text, p_id uuid, p_refund bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_payment text;
  v_keep bigint;
  v_pct numeric := 0;
  v_commission bigint;
begin
  perform public.lock_sale(p_kind, p_id);
  select * into s from public.sale_info(p_kind, p_id);
  if s.state not in ('held', 'disputed') then raise exception 'nothing is held for this sale' using errcode = '55000'; end if;
  if p_refund is null or p_refund < 0 or p_refund > s.total then
    raise exception 'the refund must be between 0 and the amount paid' using errcode = '23514';
  end if;
  select provider_payment_id into v_payment from public.charges where id = s.charge_id and status = 'paid';
  if v_payment is null then raise exception 'nothing is held for this sale' using errcode = '55000'; end if;
  v_keep := s.total - p_refund;
  if p_refund > 0 then
    insert into public.sale_refunds (charge_id, order_id, po_id, milestone_id, provider_payment_id, amount_centavos, reason)
    values (s.charge_id, case when p_kind = 'order' then p_id end, case when p_kind = 'po' then p_id end,
      case when p_kind = 'milestone' then p_id end, v_payment, p_refund, left(p_reason, 300));
  end if;
  if v_keep > 0 and not coalesce(public.is_vserve_company(s.seller_id), false) then
    if s.commission then
      select (value #>> '{}')::numeric into strict v_pct from public.settings where key = 'marketplace.commission_pct';
    end if;
    v_commission := round(greatest(s.items - p_refund, 0) * v_pct / 100);
    if v_keep > v_commission then
      insert into public.sale_payouts (charge_id, order_id, po_id, milestone_id, company_id, gross_centavos, commission_pct,
        commission_centavos, amount_centavos)
      values (s.charge_id, case when p_kind = 'order' then p_id end, case when p_kind = 'po' then p_id end,
        case when p_kind = 'milestone' then p_id end, s.seller_id, v_keep, v_pct, v_commission, v_keep - v_commission);
    end if;
  end if;
  perform public.set_sale_state(p_kind, p_id, case when v_keep = 0 then 'refunded' else 'released' end);
  if v_keep > 0 then
    perform public.notify_sale(p_kind, p_id, 'seller', 'sale_released', s.label || ': payment released',
      case when public.is_vserve_company(s.seller_id) then 'This sale is complete.'
        else 'VServe will send you ' || public.peso_text(v_keep - v_commission)
          || case when v_commission > 0 then ' (' || public.peso_text(v_keep) || ' less ' || public.peso_text(v_commission) || ' commission).' else '.' end end);
  end if;
  if p_refund > 0 then
    perform public.notify_sale(p_kind, p_id, 'buyer', 'sale_refund', s.label || ': refund of ' || public.peso_text(p_refund),
      'We are sending it back the way you paid. Your bank or e-wallet decides how long it takes to show. If you paid by QR Ph, you get a second email with a link to claim it within 3 days.');
  end if;
end $$;
revoke execute on function public.settle_sale(text, uuid, bigint, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- shop orders
create or replace function public.ship_order(p_order uuid, p_tracking text, p_serials jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  i record;
  v_list text[];
  v_shipment uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or not public.is_member(o.seller_company_id) then raise exception 'order not found' using errcode = 'P0002'; end if;
  if not public.has_role(o.seller_company_id, array['owner', 'admin', 'sales']::public.member_role[]) then
    raise exception 'only the owner, an admin or sales can ship orders' using errcode = '42501';
  end if;
  if o.status <> 'paid' then raise exception 'this order cannot be shipped now' using errcode = '55000'; end if;
  insert into public.shipments (order_id, tracking) values (o.id, nullif(trim(coalesce(p_tracking, '')), '')) returning id into v_shipment;
  for i in select * from public.order_items where order_id = o.id and category in ('panel', 'inverter', 'battery') loop
    select coalesce(array_agg(distinct trim(x)) filter (where trim(x) <> ''), '{}') into v_list
    from jsonb_array_elements_text(coalesce(p_serials -> i.id::text, '[]')) x;
    if cardinality(v_list) <> i.qty then
      raise exception 'enter % serial numbers for % %', i.qty, i.brand, i.model using errcode = '23514';
    end if;
    insert into public.shipment_serials (shipment_id, order_item_id, serial) select v_shipment, i.id, s from unnest(v_list) s;
  end loop;
  update public.orders set status = 'shipped' where id = o.id;
  perform public.notify_sale('order', o.id, 'buyer', 'order_shipped',
    'Order ' || o.number || case when o.fulfilment = 'pickup' then ' is ready for pickup' else ' is on its way' end,
    public.company_display_name(o.seller_company_id)
      || case when o.fulfilment = 'pickup' then ' has your order ready.' else ' shipped your order.' end
      || coalesce(' Note: ' || nullif(trim(p_tracking), ''), '') || ' When you have it, check the items and confirm.');
end $$;
revoke execute on function public.ship_order(uuid, text, jsonb) from public, anon;
grant execute on function public.ship_order(uuid, text, jsonb) to authenticated;

create or replace function public.mark_order_delivered(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  v_release timestamptz := now() + make_interval(days => public.setting_int('marketplace.release_days', 7));
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or not public.is_member(o.seller_company_id) then raise exception 'order not found' using errcode = 'P0002'; end if;
  if not public.has_role(o.seller_company_id, array['owner', 'admin', 'sales']::public.member_role[]) then
    raise exception 'only the owner, an admin or sales can ship orders' using errcode = '42501';
  end if;
  if o.status <> 'shipped' then raise exception 'ship the order first' using errcode = '55000'; end if;
  update public.orders set status = 'delivered', release_at = v_release where id = o.id;
  update public.shipments set delivered_at = now() where order_id = o.id;
  perform public.notify_sale('order', o.id, 'buyer', 'order_delivered', 'Did order ' || o.number || ' arrive?',
    'The seller says you have it. Confirm it, or report a problem before '
      || to_char(v_release at time zone 'Asia/Manila', 'FMMonth DD, YYYY') || '. After that, VServe pays the seller.');
end $$;
revoke execute on function public.mark_order_delivered(uuid) from public, anon;
grant execute on function public.mark_order_delivered(uuid) to authenticated;

create or replace function public.confirm_order_received(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.buyer_id is distinct from auth.uid() then raise exception 'order not found' using errcode = 'P0002'; end if;
  if o.status not in ('shipped', 'delivered') then raise exception 'this order cannot be confirmed now' using errcode = '55000'; end if;
  update public.shipments set delivered_at = coalesce(delivered_at, now()) where order_id = o.id;
  perform public.settle_sale('order', o.id, 0, 'confirmed by the buyer');
end $$;
revoke execute on function public.confirm_order_received(uuid) from public, anon;
grant execute on function public.confirm_order_received(uuid) to authenticated;

-- Buyer or seller, before shipping: full refund, and the stock goes back on sale.
create or replace function public.cancel_order(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  v_side text;
begin
  select * into o from public.orders where id = p_order for update;
  v_side := public.sale_side('order', p_order);
  if o.id is null or v_side is null then raise exception 'order not found' using errcode = 'P0002'; end if;
  if o.status <> 'paid' then raise exception 'only paid orders that have not shipped can be cancelled' using errcode = '55000'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'write a reason' using errcode = '23514'; end if;
  perform public.settle_sale('order', o.id, o.total_centavos, 'Cancelled by the ' || v_side || ': ' || trim(p_reason));
  update public.orders set status = 'cancelled' where id = o.id;
  update public.listings l set stock = l.stock + x.qty
  from (select listing_id, sum(qty)::integer qty from public.order_items where order_id = o.id and listing_id is not null group by listing_id) x
  where l.id = x.listing_id;
  perform public.notify_sale('order', o.id, case v_side when 'buyer' then 'seller' else 'buyer' end, 'order_cancelled',
    'Order ' || o.number || ' was cancelled', 'Cancelled by the ' || v_side || '. Reason: ' || left(trim(p_reason), 300));
end $$;
revoke execute on function public.cancel_order(uuid, text) from public, anon;
grant execute on function public.cancel_order(uuid, text) to authenticated;

-- ---------------------------------------------------------------- parts purchase orders
-- The supplier records delivery; without an answer from the buyer the money is released after 7 days.
create or replace function public.mark_po_delivered(p_po uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.purchase_orders;
  v_release timestamptz := now() + make_interval(days => public.setting_int('marketplace.release_days', 7));
begin
  select * into o from public.purchase_orders where id = p_po for update;
  if o.id is null or public.sale_side('po', p_po) is distinct from 'seller' then raise exception 'order not found' using errcode = 'P0002'; end if;
  if o.settlement is distinct from 'held' or o.status <> 'dispatched' or o.supplier_delivered_at is not null then
    raise exception 'delivery cannot be recorded now' using errcode = '55000';
  end if;
  update public.purchase_orders set supplier_delivered_at = now(), release_at = v_release where id = o.id;
  perform public.notify_sale('po', o.id, 'buyer', 'po_supplier_delivered', 'Did ' || o.number || ' arrive?',
    'The supplier says it was delivered. Confirm it with the serial numbers, or report a problem before '
      || to_char(v_release at time zone 'Asia/Manila', 'FMMonth DD, YYYY') || '. After that, VServe pays the supplier.');
end $$;
revoke execute on function public.mark_po_delivered(uuid) from public, anon;
grant execute on function public.mark_po_delivered(uuid) to authenticated;

-- Buyer confirmed delivery (confirm_po_delivery) and the money is held: release, in either order.
create or replace function public.po_release_on_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.settle_sale('po', new.id, 0, 'delivery confirmed by the buyer');
  return null;
end $$;
revoke execute on function public.po_release_on_delivery() from public, anon, authenticated;
create trigger purchase_orders_release after update of status, settlement on public.purchase_orders
  for each row when (new.status = 'delivered' and new.settlement = 'held'
    and (old.status is distinct from new.status or old.settlement is distinct from new.settlement))
  execute function public.po_release_on_delivery();

-- An online payment cannot be overwritten by an offline note, or recorded twice.
create or replace function public.mark_po_paid(p_po uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.purchase_orders;
begin
  select * into o from public.purchase_orders where id = p_po for update;
  if o.id is null or not public.is_member(o.buyer_company_id) then raise exception 'order not found' using errcode = 'P0002'; end if;
  if not public.has_role(o.buyer_company_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can record payments' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'write the payment reference' using errcode = '23514'; end if;
  if o.payment_status <> 'offline' then raise exception 'this order is already paid' using errcode = '55000'; end if;
  update public.purchase_orders set payment_status = 'paid', payment_note = trim(p_note) where id = o.id;
end $$;

-- ---------------------------------------------------------------- project milestones
create or replace function public.mark_milestone_done(p_milestone uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.project_milestones;
  v_release timestamptz := now() + make_interval(days => public.setting_int('marketplace.release_days', 7));
begin
  select * into m from public.project_milestones where id = p_milestone for update;
  if m.id is null or public.sale_side('milestone', p_milestone) is distinct from 'seller' then
    raise exception 'milestone not found' using errcode = 'P0002';
  end if;
  if m.status <> 'paid' or m.done_at is not null then raise exception 'this stage cannot be marked done now' using errcode = '55000'; end if;
  update public.project_milestones set done_at = now(), release_at = v_release where id = m.id;
  perform public.notify_sale('milestone', m.id, 'buyer', 'milestone_done', 'Is this stage done: ' || m.label || '?',
    public.company_display_name(m.company_id) || ' says it is done. Confirm it, or report a problem before '
      || to_char(v_release at time zone 'Asia/Manila', 'FMMonth DD, YYYY') || '. After that, VServe pays the installer.');
end $$;
revoke execute on function public.mark_milestone_done(uuid) from public, anon;
grant execute on function public.mark_milestone_done(uuid) to authenticated;

create or replace function public.confirm_milestone(p_milestone uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.project_milestones;
begin
  select * into m from public.project_milestones where id = p_milestone for update;
  if m.id is null or public.sale_side('milestone', p_milestone) is distinct from 'buyer' then
    raise exception 'milestone not found' using errcode = 'P0002';
  end if;
  if m.status <> 'paid' then raise exception 'this stage cannot be confirmed now' using errcode = '55000'; end if;
  update public.project_milestones set confirmed_at = now() where id = m.id;
  perform public.settle_sale('milestone', m.id, 0, 'confirmed by the customer');
end $$;
revoke execute on function public.confirm_milestone(uuid) from public, anon;
grant execute on function public.confirm_milestone(uuid) to authenticated;

-- ---------------------------------------------------------------- disputes
create or replace function public.open_sale_dispute(p_kind text, p_id uuid, p_reason text, p_photos text[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_side text;
  v_id uuid;
  v_photos text[] := coalesce(p_photos, '{}');
begin
  v_side := public.sale_side(p_kind, p_id);
  if v_side is null then raise exception 'sale not found' using errcode = 'P0002'; end if;
  perform public.lock_sale(p_kind, p_id);
  select * into s from public.sale_info(p_kind, p_id);
  if s.state = 'disputed' then raise exception 'a problem is already reported' using errcode = '55000'; end if;
  if s.state <> 'held' then raise exception 'the payment is no longer held, so contact VServe' using errcode = '55000'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 10 and 2000 then
    raise exception 'describe the problem in 10 to 2,000 characters' using errcode = '23514';
  end if;
  if cardinality(v_photos) > 5 then raise exception 'add up to 5 photos' using errcode = '23514'; end if;
  if exists (select 1 from unnest(v_photos) f where f is null or f not like p_kind || '/' || p_id || '/%') then
    raise exception 'photo not found' using errcode = '23514';
  end if;
  insert into public.sale_disputes (order_id, po_id, milestone_id, seller_company_id, opened_role, reason, photos, due_at)
  values (case when p_kind = 'order' then p_id end, case when p_kind = 'po' then p_id end, case when p_kind = 'milestone' then p_id end,
    s.seller_id, v_side, trim(p_reason), v_photos, now() + make_interval(days => public.setting_int('marketplace.dispute_days', 7)))
  returning id into v_id;
  perform public.set_sale_state(p_kind, p_id, 'disputed');
  perform public.notify_sale(p_kind, p_id, case v_side when 'buyer' then 'seller' else 'buyer' end, 'dispute_opened',
    s.label || ': a problem was reported', 'VServe holds the payment and decides within '
      || public.setting_int('marketplace.dispute_days', 7) || ' days. What was reported: ' || left(trim(p_reason), 500));
  return v_id;
end $$;
revoke execute on function public.open_sale_dispute(text, uuid, text, text[]) from public, anon;
grant execute on function public.open_sale_dispute(text, uuid, text, text[]) to authenticated;

create or replace function public.resolve_sale_dispute(p_dispute uuid, p_refund bigint, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d public.sale_disputes;
  v_kind text;
  v_sale uuid;
  v_label text;
  v_body text;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  select * into d from public.sale_disputes where id = p_dispute for update;
  if d.id is null then raise exception 'dispute not found' using errcode = 'P0002'; end if;
  if d.status <> 'open' then raise exception 'this dispute is already decided' using errcode = '55000'; end if;
  if length(trim(coalesce(p_note, ''))) not between 10 and 2000 then
    raise exception 'write what was decided and why (10 to 2,000 characters)' using errcode = '23514';
  end if;
  v_kind := case when d.order_id is not null then 'order' when d.po_id is not null then 'po' else 'milestone' end;
  v_sale := coalesce(d.order_id, d.po_id, d.milestone_id);
  select label into v_label from public.sale_info(v_kind, v_sale);
  perform public.settle_sale(v_kind, v_sale, p_refund, 'Dispute decided by VServe');
  update public.sale_disputes set status = 'resolved', refund_centavos = p_refund, resolution = trim(p_note),
    resolved_by = auth.uid(), resolved_at = now() where id = d.id;
  perform public.log_audit('dispute.resolve', 'sale_disputes', d.id::text,
    jsonb_build_object('kind', v_kind, 'sale', v_sale, 'refund_centavos', p_refund, 'note', trim(p_note)));
  v_body := 'Refund to the buyer: ' || public.peso_text(p_refund) || '. ' || left(trim(p_note), 1000);
  perform public.notify_sale(v_kind, v_sale, 'buyer', 'dispute_resolved', v_label || ': VServe decided', v_body);
  perform public.notify_sale(v_kind, v_sale, 'seller', 'dispute_resolved', v_label || ': VServe decided', v_body);
end $$;
revoke execute on function public.resolve_sale_dispute(uuid, bigint, text) from public, anon;
grant execute on function public.resolve_sale_dispute(uuid, bigint, text) to authenticated;

-- While a dispute on the project is open, the customer's review waits for VServe (docs/trust.md).
create or replace function public.review_hold_on_dispute() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.sale_disputes d join public.project_milestones m on m.id = d.milestone_id
    join public.contracts k on k.id = m.contract_id join public.request_invites i on i.lead_id = k.lead_id
    where d.status = 'open' and i.id = new.invite_id) then
    new.status := 'pending';
    new.flags := array_append(new.flags, 'open_dispute');
  end if;
  return new;
end $$;
revoke execute on function public.review_hold_on_dispute() from public, anon, authenticated;
create trigger reviews_hold_on_dispute before insert on public.reviews for each row execute function public.review_hold_on_dispute();

-- Photos: {kind}/{sale id}/{file}. Only the two sides of a held sale add them; both sides and VServe see them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('dispute-photos', 'dispute-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create or replace function public.can_use_dispute_photo(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
  v_id uuid;
begin
  if cardinality(parts) <> 3 or parts[1] not in ('order', 'po', 'milestone') or parts[2] !~ '^[0-9a-f-]{36}$' then return false; end if;
  v_id := parts[2]::uuid;
  if p_write then
    return public.sale_side(parts[1], v_id) is not null and exists (select 1 from public.sale_info(parts[1], v_id) where state = 'held');
  end if;
  return public.can_see_sale(case when parts[1] = 'order' then v_id end, case when parts[1] = 'po' then v_id end,
    case when parts[1] = 'milestone' then v_id end);
end $$;
revoke execute on function public.can_use_dispute_photo(text, boolean) from public, anon;
grant execute on function public.can_use_dispute_photo(text, boolean) to authenticated;
create policy dispute_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'dispute-photos' and public.can_use_dispute_photo(name, false));
create policy dispute_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'dispute-photos' and public.can_use_dispute_photo(name, true));

-- ---------------------------------------------------------------- automatic release
create or replace function public.sales_release_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select 'order' kind, id from public.orders where status = 'delivered' and release_at <= now()
    union all select 'po', id from public.purchase_orders where settlement = 'held' and release_at <= now()
    union all select 'milestone', id from public.project_milestones where status = 'paid' and release_at <= now()
  loop
    -- One bad row must not stop the others.
    begin
      perform public.settle_sale(r.kind, r.id, 0, 'released after the waiting period');
      n := n + 1;
    exception when others then
      raise warning 'sales_release_tick: % % not released (%)', r.kind, r.id, sqlstate;
    end;
  end loop;
  return n;
end $$;
revoke execute on function public.sales_release_tick() from public, anon, authenticated;

-- ---------------------------------------------------------------- payments that could not be applied
-- Same as part 2, plus: a purchase order already settled another way (or cancelled) is not marked paid
-- twice; purchase orders become "held"; money to return gets a refund row for the exact payment.
create or replace function public.record_charge_payment(p_event text, p_charge uuid, p_amount bigint, p_payment text,
  p_source text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c public.charges;
  v_outcome text;
  v_payable boolean;
  o record;
begin
  if p_source not in ('webhook', 'reconcile') then raise exception 'bad source' using errcode = '22023'; end if;
  if p_source = 'webhook' then
    insert into public.payment_events (event_id) values (p_event) on conflict do nothing;
    if not found then return 'duplicate'; end if;
  end if;
  select * into c from public.charges where id = p_charge for update;
  if exists (select 1 from public.charge_payments where provider_payment_id = p_payment) then return 'duplicate'; end if;
  if c.id is null then return 'unknown_charge'; end if;
  v_payable := c.status = 'pending' and p_amount = c.amount_centavos;
  if v_payable and c.kind = 'po' then
    perform 1 from public.purchase_orders where charge_id = c.id and payment_status = 'offline' and status <> 'cancelled' for update;
    v_payable := found;
  end if;
  if v_payable then
    update public.charges set status = 'paid', paid_at = now(), provider_payment_id = p_payment where id = c.id;
    if c.kind = 'order' then
      update public.orders set status = 'paid', paid_at = now() where charge_id = c.id and status = 'pending_payment';
      for o in select * from public.orders where charge_id = c.id loop
        perform public.notify_company(o.seller_company_id, array['owner', 'admin', 'sales']::public.member_role[], 'order_paid',
          'New paid order ' || o.number, 'A buyer paid for order ' || o.number || '. Ship it within your stated lead time and add the serial numbers.',
          '/w/' || (select slug from public.companies where id = o.seller_company_id) || '/store/orders/' || o.id);
      end loop;
    elsif c.kind = 'po' then
      perform public.notify_company(po.supplier_company_id, array['owner', 'admin', 'sales']::public.member_role[], 'po_paid',
        'Purchase order ' || po.number || ' is paid', 'VServe holds the payment and releases it after delivery is confirmed.', null)
      from public.purchase_orders po where po.charge_id = c.id;
      update public.purchase_orders set payment_status = 'paid', paid_online_at = now(), settlement = 'held',
        payment_note = 'Paid online through VServe' where charge_id = c.id;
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
    if p_amount > 0 then
      insert into public.sale_refunds (charge_id, provider_payment_id, amount_centavos, reason)
      values (c.id, p_payment, p_amount, case v_outcome when 'amount_mismatch' then 'Paid a different amount' else 'Paid twice or too late' end);
    end if;
  end if;
  insert into public.charge_payments (provider_payment_id, charge_id, event_id, amount_centavos, source, outcome)
  values (p_payment, c.id, p_event, p_amount, p_source, v_outcome);
  return v_outcome;
end $$;

-- ---------------------------------------------------------------- sending refunds (Edge Function, service role)
create or replace function public.claim_refunds() returns table (id uuid, payment_id text, amount_centavos bigint, reason text)
language sql security definer set search_path = '' as $$
  update public.sale_refunds r set status = 'processing', claimed_at = now(), error = null
  where r.id in (select x.id from public.sale_refunds x where x.status = 'pending' order by x.created_at limit 20 for update skip locked)
  returning r.id, r.provider_payment_id, r.amount_centavos, r.reason;
$$;
create or replace function public.refunds_in_progress() returns table (id uuid, provider_refund_id text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.provider_refund_id from public.sale_refunds r
  where r.status = 'processing' and r.provider_refund_id is not null order by r.created_at limit 50;
$$;
-- p_claim_link: QR Ph refunds are a transfer link the payer opens within 3 days. It is emailed to the
-- payer and not stored on the refund, because the seller can read refund rows.
create or replace function public.finish_refund(p_id uuid, p_status text, p_provider_id text, p_error text,
  p_claim_link text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.sale_refunds;
begin
  if p_status not in ('processing', 'done', 'failed') then raise exception 'bad status' using errcode = '22023'; end if;
  update public.sale_refunds set status = p_status, provider_refund_id = coalesce(p_provider_id, provider_refund_id),
    error = left(p_error, 300), done_at = case when p_status = 'done' then now() end
  where id = p_id and status = 'processing' returning * into r;
  if r.id is not null and p_claim_link is not null then
    perform public.notify_profile((select payer_id from public.charges where id = r.charge_id), 'refund_claim',
      'Claim your refund of ' || public.peso_text(r.amount_centavos),
      'You paid by QR Ph, so PayMongo sends your refund through this link. Open it within 3 days: ' || p_claim_link, '/me/orders');
  end if;
end $$;
revoke execute on function public.claim_refunds() from public, anon, authenticated;
revoke execute on function public.refunds_in_progress() from public, anon, authenticated;
revoke execute on function public.finish_refund(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_refunds() to service_role;
grant execute on function public.refunds_in_progress() to service_role;
grant execute on function public.finish_refund(uuid, text, text, text, text) to service_role;

-- ---------------------------------------------------------------- Odoo: VServe's own listings only
alter table public.listings add column odoo_sku text check (length(odoo_sku) between 1 and 80);
create or replace function public.set_listing_odoo_sku(p_listing uuid, p_sku text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
begin
  select company_id into v_company from public.listings where id = p_listing;
  if v_company is null or not public.is_member(v_company) then raise exception 'listing not found' using errcode = 'P0002'; end if;
  if not public.has_role(v_company, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can manage listings' using errcode = '42501';
  end if;
  if not coalesce(public.is_vserve_company(v_company), false) then
    raise exception 'only VServe''s own listings sync with Odoo' using errcode = '42501';
  end if;
  update public.listings set odoo_sku = nullif(trim(coalesce(p_sku, '')), '') where id = p_listing;
end $$;
revoke execute on function public.set_listing_odoo_sku(uuid, text) from public, anon;
grant execute on function public.set_listing_odoo_sku(uuid, text) to authenticated;

create table public.odoo_jobs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  kind text not null check (kind in ('order', 'cancel')),
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  attempts integer not null default 0,
  next_at timestamptz not null default now(),
  odoo_id bigint,
  last_error text check (length(last_error) <= 300),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  unique (order_id, kind)
);
create index odoo_jobs_due_idx on public.odoo_jobs (next_at) where status = 'pending';
alter table public.odoo_jobs enable row level security;
create policy odoo_jobs_select on public.odoo_jobs for select to authenticated using (public.is_admin());
revoke all on public.odoo_jobs from anon, authenticated;
grant select on public.odoo_jobs to authenticated;

create or replace function public.queue_odoo_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.is_vserve_company(new.seller_company_id), false) then
    insert into public.odoo_jobs (order_id, kind) values (new.id, case when new.status = 'paid' then 'order' else 'cancel' end)
    on conflict (order_id, kind) do nothing;
  end if;
  return null;
end $$;
revoke execute on function public.queue_odoo_order() from public, anon, authenticated;
create trigger orders_queue_odoo after update of status on public.orders
  for each row when (old.status is distinct from new.status and new.status in ('paid', 'cancelled', 'refunded'))
  execute function public.queue_odoo_order();

-- Claims due jobs (10-minute lease) with what Odoo needs. A cancellation waits for its order job.
create or replace function public.claim_odoo_jobs(p_limit integer) returns table (id uuid, kind text, payload jsonb)
language sql security definer set search_path = '' as $$
  with due as (
    select j.id from public.odoo_jobs j
    where j.status = 'pending' and j.next_at <= now()
      and (j.kind = 'order' or not exists (
        select 1 from public.odoo_jobs k where k.order_id = j.order_id and k.kind = 'order' and k.status = 'pending'))
    order by j.created_at limit least(greatest(p_limit, 1), 50) for update skip locked
  ), claimed as (
    update public.odoo_jobs j set attempts = j.attempts + 1, next_at = now() + interval '10 minutes'
    from due where j.id = due.id returning j.id, j.kind, j.order_id
  )
  select c.id, c.kind, jsonb_build_object('number', o.number, 'status', o.status, 'fulfilment', o.fulfilment,
    'buyerId', o.buyer_id, 'buyerName', coalesce(p.full_name, 'Customer'), 'email', p.email, 'phone', o.contact_phone,
    'address', o.delivery_address, 'note', o.buyer_note, 'deliveryFeeCentavos', o.delivery_fee_centavos, 'totalCentavos', o.total_centavos,
    'items', (select jsonb_agg(jsonb_build_object('sku', l.odoo_sku, 'name', i.brand || ' ' || i.model, 'qty', i.qty,
        'unitPriceCentavos', i.unit_price_centavos) order by i.brand, i.model)
      from public.order_items i left join public.listings l on l.id = i.listing_id where i.order_id = o.id))
  from claimed c join public.orders o on o.id = c.order_id left join public.profiles p on p.id = o.buyer_id;
$$;
-- Retries after 5, 10, 20 ... minutes (at most 12 hours apart); after 8 tries staff take over.
create or replace function public.finish_odoo_job(p_id uuid, p_ok boolean, p_odoo_id bigint, p_error text) returns void
language sql security definer set search_path = '' as $$
  update public.odoo_jobs set
    status = case when p_ok then 'done' when attempts >= 8 then 'failed' else 'pending' end,
    odoo_id = coalesce(p_odoo_id, odoo_id), last_error = case when p_ok then null else left(p_error, 300) end,
    done_at = case when p_ok then now() end,
    next_at = now() + least(interval '5 minutes' * power(2, greatest(attempts - 1, 0)), interval '12 hours')
  where id = p_id and status = 'pending';
$$;
create or replace function public.odoo_stock_skus() returns setof text
language sql stable security definer set search_path = '' as $$
  select distinct odoo_sku from public.listings where odoo_sku is not null and public.is_vserve_company(company_id);
$$;
-- Draft quotations do not reserve stock in Odoo, so units in open platform orders are taken off here.
create or replace function public.apply_odoo_stock(p_stock jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  update public.listings l set stock = x.stock from (
    select l2.id, least(greatest(floor((p_stock ->> l2.odoo_sku)::numeric) - coalesce((
      select sum(i.qty) from public.order_items i join public.orders o on o.id = i.order_id
      where i.listing_id = l2.id and o.status in ('pending_payment', 'paid')), 0), 0), 1000000)::integer stock
    from public.listings l2 where l2.odoo_sku is not null and p_stock ? l2.odoo_sku and public.is_vserve_company(l2.company_id)
  ) x where l.id = x.id and l.stock is distinct from x.stock;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.claim_odoo_jobs(integer) from public, anon, authenticated;
revoke execute on function public.finish_odoo_job(uuid, boolean, bigint, text) from public, anon, authenticated;
revoke execute on function public.odoo_stock_skus() from public, anon, authenticated;
revoke execute on function public.apply_odoo_stock(jsonb) from public, anon, authenticated;
grant execute on function public.claim_odoo_jobs(integer) to service_role;
grant execute on function public.finish_odoo_job(uuid, boolean, bigint, text) to service_role;
grant execute on function public.odoo_stock_skus() to service_role;
grant execute on function public.apply_odoo_stock(jsonb) to service_role;

-- ---------------------------------------------------------------- reads
-- Where one sale stands, for its buyer, its seller or VServe. The payout is left out for the buyer.
create or replace function public.sale_status(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s record;
  v_order uuid := case when p_kind = 'order' then p_id end;
  v_po uuid := case when p_kind = 'po' then p_id end;
  v_ms uuid := case when p_kind = 'milestone' then p_id end;
begin
  if not public.can_see_sale(v_order, v_po, v_ms) then return null; end if;
  select * into s from public.sale_info(p_kind, p_id);
  return jsonb_build_object(
    'state', s.state, 'side', public.sale_side(p_kind, p_id),
    'releaseAt', coalesce((select release_at from public.orders where id = v_order),
      (select release_at from public.purchase_orders where id = v_po), (select release_at from public.project_milestones where id = v_ms)),
    'doneAt', coalesce((select delivered_at from public.shipments where order_id = v_order),
      (select supplier_delivered_at from public.purchase_orders where id = v_po), (select done_at from public.project_milestones where id = v_ms)),
    'shippedAt', (select shipped_at from public.shipments where order_id = v_order),
    'tracking', (select tracking from public.shipments where order_id = v_order),
    'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.brand || ' ' || i.model, 'qty', i.qty,
        'needsSerials', i.category in ('panel', 'inverter', 'battery'),
        'serials', (select coalesce(jsonb_agg(z.serial order by z.serial), '[]') from public.shipment_serials z where z.order_item_id = i.id))
        order by i.brand, i.model) from public.order_items i where i.order_id = v_order),
    'dispute', (select jsonb_build_object('id', d.id, 'openedRole', d.opened_role, 'reason', d.reason, 'photos', d.photos,
        'status', d.status, 'dueAt', d.due_at, 'resolution', d.resolution, 'refundCentavos', d.refund_centavos)
      from public.sale_disputes d where d.order_id = v_order or d.po_id = v_po or d.milestone_id = v_ms order by d.created_at desc limit 1),
    'refund', (select jsonb_build_object('amountCentavos', sum(r.amount_centavos), 'done', bool_and(r.status = 'done'))
      from public.sale_refunds r where r.order_id = v_order or r.po_id = v_po or r.milestone_id = v_ms having count(*) > 0),
    'payout', case when public.is_member(s.seller_id) or public.is_admin() then
      (select jsonb_build_object('grossCentavos', y.gross_centavos, 'commissionCentavos', y.commission_centavos,
        'amountCentavos', y.amount_centavos, 'status', y.status, 'reference', y.reference)
      from public.sale_payouts y where y.order_id = v_order or y.po_id = v_po or y.milestone_id = v_ms) end);
end $$;
revoke execute on function public.sale_status(text, uuid) from public, anon;
grant execute on function public.sale_status(text, uuid) to authenticated;

-- ---------------------------------------------------------------- VServe staff queue
create or replace function public.admin_sales_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'disputes', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'label', s.label, 'sellerName', public.company_display_name(s.seller_id),
        'openedRole', d.opened_role, 'reason', d.reason, 'photos', d.photos, 'dueAt', d.due_at, 'totalCentavos', s.total,
        'upheld12m', (select count(*) from public.sale_disputes u where u.seller_company_id = d.seller_company_id
          and u.opened_role = 'buyer' and u.refund_centavos > 0 and u.resolved_at > now() - interval '12 months')) order by d.due_at), '[]')
      from public.sale_disputes d
      cross join lateral public.sale_info(case when d.order_id is not null then 'order' when d.po_id is not null then 'po' else 'milestone' end,
        coalesce(d.order_id, d.po_id, d.milestone_id)) s
      where d.status = 'open'),
    'payouts', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'label', s.label, 'sellerName', public.company_display_name(y.company_id),
        'grossCentavos', y.gross_centavos, 'commissionCentavos', y.commission_centavos, 'amountCentavos', y.amount_centavos,
        'createdAt', y.created_at) order by y.created_at), '[]')
      from public.sale_payouts y
      cross join lateral public.sale_info(case when y.order_id is not null then 'order' when y.po_id is not null then 'po' else 'milestone' end,
        coalesce(y.order_id, y.po_id, y.milestone_id)) s
      where y.status = 'pending'),
    'refunds', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'label', coalesce(
          (select 'Order ' || number from public.orders where id = r.order_id),
          (select 'Purchase order ' || number from public.purchase_orders where id = r.po_id),
          (select label || ' payment' from public.project_milestones where id = r.milestone_id), c.description),
        'paymentId', r.provider_payment_id, 'amountCentavos', r.amount_centavos, 'reason', r.reason, 'status', r.status,
        'providerRefundId', r.provider_refund_id, 'error', r.error, 'createdAt', r.created_at) order by r.created_at), '[]')
      from public.sale_refunds r join public.charges c on c.id = r.charge_id where r.status <> 'done'),
    'odoo', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'label', o.number, 'kind', j.kind, 'status', j.status,
        'attempts', j.attempts, 'error', j.last_error) order by j.created_at), '[]')
      from public.odoo_jobs j join public.orders o on o.id = j.order_id where j.status <> 'done'));
end $$;
revoke execute on function public.admin_sales_queue() from public, anon;
grant execute on function public.admin_sales_queue() to authenticated;

create or replace function public.admin_mark_payout_paid(p_payout uuid, p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  y public.sale_payouts;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reference, ''))) not between 3 and 200 then raise exception 'write the transfer reference' using errcode = '23514'; end if;
  update public.sale_payouts set status = 'paid', paid_at = now(), reference = trim(p_reference)
  where id = p_payout and status = 'pending' returning * into y;
  if y.id is null then raise exception 'this payout is already sent' using errcode = '55000'; end if;
  perform public.log_audit('payout.paid', 'sale_payouts', y.id::text, jsonb_build_object('amount_centavos', y.amount_centavos, 'reference', y.reference));
  perform public.notify_company(y.company_id, array['owner', 'admin']::public.member_role[], 'payout_sent',
    'VServe sent you ' || public.peso_text(y.amount_centavos), 'Transfer reference: ' || y.reference, null);
end $$;
-- Refunds staff made themselves (PayMongo dashboard or bank transfer), or that must be tried again.
create or replace function public.admin_mark_refund_done(p_refund uuid, p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reference, ''))) not between 3 and 200 then raise exception 'write the refund reference' using errcode = '23514'; end if;
  update public.sale_refunds set status = 'done', done_at = now(), reference = trim(p_reference), error = null
  where id = p_refund and status <> 'done';
  if not found then raise exception 'this refund is already done' using errcode = '55000'; end if;
  perform public.log_audit('refund.done_by_hand', 'sale_refunds', p_refund::text, jsonb_build_object('reference', trim(p_reference)));
end $$;
create or replace function public.admin_retry_refund(p_refund uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  update public.sale_refunds set status = 'pending', error = null, provider_refund_id = null, claimed_at = null where id = p_refund and status = 'failed';
  if not found then raise exception 'only failed refunds can be tried again' using errcode = '55000'; end if;
  perform public.log_audit('refund.retry', 'sale_refunds', p_refund::text);
end $$;
create or replace function public.admin_retry_odoo(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  update public.odoo_jobs set status = 'pending', attempts = 0, next_at = now() where id = p_job and status <> 'done';
  if not found then raise exception 'this order is already in Odoo' using errcode = '55000'; end if;
  perform public.log_audit('odoo.retry', 'odoo_jobs', p_job::text);
end $$;
revoke execute on function public.admin_mark_payout_paid(uuid, text) from public, anon;
revoke execute on function public.admin_mark_refund_done(uuid, text) from public, anon;
revoke execute on function public.admin_retry_refund(uuid) from public, anon;
revoke execute on function public.admin_retry_odoo(uuid) from public, anon;
grant execute on function public.admin_mark_payout_paid(uuid, text) to authenticated;
grant execute on function public.admin_mark_refund_done(uuid, text) to authenticated;
grant execute on function public.admin_retry_refund(uuid) to authenticated;
grant execute on function public.admin_retry_odoo(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $s$select cron.schedule('sales-release-tick', '*/15 * * * *', 'select public.sales_release_tick()')$s$;
    if exists (select 1 from pg_available_extensions where name = 'pg_net') then
      create extension if not exists pg_net;
      execute $s$select cron.schedule('odoo-sync', '*/15 * * * *', $c$
        select net.http_post(
          url := (select value #>> '{}' from public.settings where key = 'odoo.sync_url'),
          headers := jsonb_build_object('content-type', 'application/json', 'x-cron-key',
            (select decrypted_secret from vault.decrypted_secrets where name = 'notify_cron_key')),
          body := '{}'::jsonb)
        where (select value #>> '{}' from public.settings where key = 'odoo.sync_url') is not null
          and exists (select 1 from vault.decrypted_secrets where name = 'notify_cron_key')
      $c$)$s$;
    end if;
  end if;
end $$;
