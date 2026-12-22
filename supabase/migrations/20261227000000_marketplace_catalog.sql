-- Prompt 17 part 1: equipment marketplace catalogue and listings.
-- Specs: docs/marketplace.md (product catalogue, seller rules), docs/trust.md (VServe as seller).
-- Owner's decisions (2026-12-22): sellers must be Verified level or higher; VServe takes 5% commission
-- (charged at release, part 2); payments are held by VServe and paid out to sellers (docs/paymongo-holds.md).

insert into public.settings (key, value, description) values
  ('marketplace.commission_pct', '5', 'VServe commission on marketplace sales, % of the item total, deducted at release.'),
  ('marketplace.release_days', '7', 'Days after delivery with no dispute before a seller''s payment is released.'),
  ('marketplace.seller_min_level', '"verified"', 'Lowest verification level that may sell in the marketplace.'),
  ('marketplace.vserve_company_id', 'null', 'The company whose listings are VServe''s own ("Sold by VServe", synced with Odoo).')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- catalogue categories
-- Panels, inverters and batteries keep their complete electrical specs (the design studio uses the
-- same records). Mounting, cables, protection, kits and accessories carry free-form specs.
alter table public.products drop constraint products_category_check;
alter table public.products add constraint products_category_check
  check (category in ('panel', 'inverter', 'battery', 'mounting', 'cable', 'protection', 'kit', 'accessory'));
alter table public.products drop constraint products_specs;
alter table public.products add constraint products_specs check (
  case category
    when 'panel' then public.valid_panel_specs(specs)
    when 'inverter' then public.valid_inverter_specs(specs)
    when 'battery' then public.valid_battery_specs(specs)
    else jsonb_typeof(specs) = 'object'
  end
);
alter table public.products add column certifications text[] not null default '{}'
  check (cardinality(certifications) <= 20);

-- ---------------------------------------------------------------- sellers
create or replace function public.market_seller_ok(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.companies c
    where c.id = p_company
      and public.level_rank(c.verification_level) >= public.level_rank(coalesce(
        (select (value #>> '{}')::public.verification_level from public.settings where key = 'marketplace.seller_min_level'),
        'verified'))
  );
$$;
revoke execute on function public.market_seller_ok(uuid) from public;
grant execute on function public.market_seller_ok(uuid) to anon, authenticated;

create or replace function public.is_vserve_company(p_company uuid) returns boolean
language sql stable set search_path = '' as $$
  select p_company is not null and p_company = (
    select case when jsonb_typeof(value) = 'string' then (value #>> '{}')::uuid end
    from public.settings where key = 'marketplace.vserve_company_id');
$$;

-- ---------------------------------------------------------------- listings
create table public.listings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  price_centavos bigint not null check (price_centavos > 0 and price_centavos <= 100000000000),
  -- B2B quantity prices: [{"min_qty": 10, "price_centavos": 950000}, ...], ascending quantity, falling price.
  b2b_tiers jsonb not null default '[]' check (jsonb_typeof(b2b_tiers) = 'array'),
  stock integer not null default 0 check (stock between 0 and 1000000),
  lead_time_days integer not null check (lead_time_days between 0 and 180),
  warranty_years numeric(4, 1) check (warranty_years is null or warranty_years between 0 and 40),
  ships_from text not null check (length(ships_from) between 2 and 120),
  returns_policy text not null check (length(returns_policy) between 20 and 2000),
  active boolean not null default true,
  odoo_ref text check (length(odoo_ref) <= 120),
  stock_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, product_id)
);
create index listings_product_idx on public.listings (product_id) where active;
create trigger listings_touch before update on public.listings for each row execute function public.touch_updated_at();
alter table public.listings enable row level security;
create policy listings_public on public.listings for select to anon, authenticated
  using (active and public.market_seller_ok(company_id));
create policy listings_member on public.listings for select to authenticated
  using (public.is_member(company_id) or public.is_admin());
revoke all on public.listings from anon, authenticated;
grant select on public.listings to anon, authenticated;

-- A product is public once a seller lists it.
create policy products_listed on public.products for select to anon, authenticated
  using (exists (select 1 from public.listings l where l.product_id = products.id and l.active
    and public.market_seller_ok(l.company_id)));
grant select on public.products to anon;

create or replace function public.valid_b2b_tiers(t jsonb, p_price bigint) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(t) = 'array' and jsonb_array_length(t) <= 5 and not exists (
    select 1 from (
      select e, lag(e) over (order by ord) as prev
      from jsonb_array_elements(t) with ordinality as x(e, ord)
    ) s
    where jsonb_typeof(e -> 'min_qty') <> 'number' or jsonb_typeof(e -> 'price_centavos') <> 'number'
      or (e ->> 'min_qty')::numeric <> trunc((e ->> 'min_qty')::numeric)
      or (e ->> 'price_centavos')::numeric <> trunc((e ->> 'price_centavos')::numeric)
      or (e ->> 'min_qty')::integer < 2
      or (e ->> 'price_centavos')::bigint <= 0 or (e ->> 'price_centavos')::bigint >= p_price
      or (prev is not null and ((e ->> 'min_qty')::integer <= (prev ->> 'min_qty')::integer
        or (e ->> 'price_centavos')::bigint >= (prev ->> 'price_centavos')::bigint))
  );
$$;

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
      ships_from, returns_policy, active)
    values (p_company, v_product, v_price, v_tiers, coalesce((p ->> 'stock')::integer, 0), (p ->> 'lead_time_days')::integer,
      (p ->> 'warranty_years')::numeric, trim(p ->> 'ships_from'), trim(p ->> 'returns_policy'),
      coalesce((p ->> 'active')::boolean, true))
    returning id into v_id;
  else
    update public.listings set price_centavos = v_price, b2b_tiers = v_tiers,
      stock = coalesce((p ->> 'stock')::integer, stock), lead_time_days = (p ->> 'lead_time_days')::integer,
      warranty_years = (p ->> 'warranty_years')::numeric, ships_from = trim(p ->> 'ships_from'),
      returns_policy = trim(p ->> 'returns_policy'), active = coalesce((p ->> 'active')::boolean, active)
    where id = p_id and company_id = p_company and product_id = v_product
    returning id into v_id;
    if v_id is null then raise exception 'listing not found' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end $$;
revoke execute on function public.save_listing(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_listing(uuid, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- search
-- The public shop reads listings through this function. It returns the seller's identity for display
-- ("Sold by VServe", the seller page); ranking happens in apps/web/src/lib/market/rank.ts, which never
-- receives seller identity (docs/trust.md, tested).
create or replace function public.market_search(p_category text, p_q text, p_listing uuid)
returns table (listing_id uuid, product_id uuid, category text, brand text, model text, specs jsonb, datasheet_url text,
  certifications text[], price_centavos bigint, b2b_tiers jsonb, stock integer, lead_time_days integer,
  warranty_years numeric, ships_from text, returns_policy text, seller_id uuid, seller_name text, seller_slug text,
  seller_level text, seller_rating numeric, seller_reviews integer, sold_by_vserve boolean, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, p.id, p.category, p.brand, p.model, p.specs, p.datasheet_url, p.certifications, l.price_centavos,
    l.b2b_tiers, l.stock, l.lead_time_days, l.warranty_years, l.ships_from, l.returns_policy, c.id,
    public.company_display_name(c.id), c.slug, c.verification_level::text, c.rating_avg, c.rating_count,
    public.is_vserve_company(c.id), l.updated_at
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

-- VServe admins name the company whose listings are VServe's own (blank slug clears it).
create or replace function public.admin_set_vserve_company(p_slug text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if length(trim(coalesce(p_slug, ''))) > 0 then
    select id into v_id from public.companies where slug = lower(trim(p_slug));
    if v_id is null then raise exception 'company not found' using errcode = 'P0002'; end if;
  end if;
  update public.settings set value = coalesce(to_jsonb(v_id::text), 'null'::jsonb)
  where key = 'marketplace.vserve_company_id';
  perform public.log_audit('vserve_company_set', 'settings', 'marketplace.vserve_company_id',
    jsonb_build_object('company_id', v_id));
  return v_id;
end $$;
revoke execute on function public.admin_set_vserve_company(text) from public, anon;
grant execute on function public.admin_set_vserve_company(text) to authenticated;
