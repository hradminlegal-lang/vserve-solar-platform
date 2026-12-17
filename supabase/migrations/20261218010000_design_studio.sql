-- Prompt 10: design studio part 1 (roof model and panel layout). docs/design-studio.md, data-model.md.
-- Who designs: owner, admin, sales and engineer (installers and viewers read).

create or replace function public.can_design(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_role(p_company, array['owner', 'admin', 'sales', 'engineer']::public.member_role[]);
$$;
revoke execute on function public.can_design(uuid) from public, anon;
grant execute on function public.can_design(uuid) to authenticated;

-- ---------------------------------------------------------------- equipment catalogue
-- Platform items (company_id null, added by VServe admins) and a company's private items.
-- A panel needs complete datasheet specs before it can be used in a design.
create or replace function public.valid_panel_specs(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(s) = 'object' and not exists (
    select 1 from unnest(array['watts', 'width_m', 'height_m', 'voc_v', 'isc_a', 'vmp_v', 'imp_a',
      'temp_coeff_pmax_pct', 'temp_coeff_voc_pct', 'max_system_voltage_v', 'max_series_fuse_a']) k
    where jsonb_typeof(s -> k) <> 'number' or s -> k is null
  )
  and (s ->> 'watts')::numeric between 50 and 1000
  and (s ->> 'width_m')::numeric between 0.3 and 2
  and (s ->> 'height_m')::numeric between 0.5 and 3
  and (s ->> 'voc_v')::numeric > (s ->> 'vmp_v')::numeric
  and (s ->> 'isc_a')::numeric > (s ->> 'imp_a')::numeric
  and (s ->> 'temp_coeff_voc_pct')::numeric < 0
  and (s ->> 'temp_coeff_pmax_pct')::numeric < 0;
$$;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies (id) on delete cascade,
  category text not null check (category in ('panel', 'inverter', 'battery')),
  brand text not null check (length(brand) between 1 and 80),
  model text not null check (length(model) between 1 and 120),
  specs jsonb not null default '{}',
  datasheet_url text check (datasheet_url is null or datasheet_url ~ '^https://'),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_specs check (category <> 'panel' or public.valid_panel_specs(specs))
);
create unique index products_model_idx on public.products (coalesce(company_id, '00000000-0000-0000-0000-000000000000'), category, lower(brand), lower(model));
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();
alter table public.products enable row level security;
create policy products_select on public.products for select to authenticated
  using (company_id is null or public.is_member(company_id));
create policy products_platform_write on public.products for all to authenticated
  using (company_id is null and public.is_admin()) with check (company_id is null and public.is_admin());
create policy products_company_write on public.products for all to authenticated
  using (company_id is not null and public.can_design(company_id))
  with check (company_id is not null and public.can_design(company_id));
revoke all on public.products from anon, authenticated;
grant select, insert, update, delete on public.products to authenticated;

-- ---------------------------------------------------------------- company design defaults
create table public.design_settings (
  company_id uuid primary key references public.companies (id) on delete cascade,
  edge_setback_m numeric(4, 2) not null default 0.40 check (edge_setback_m between 0 and 3),
  ridge_setback_m numeric(4, 2) not null default 0.60 check (ridge_setback_m between 0 and 3),
  panel_gap_m numeric(4, 3) not null default 0.020 check (panel_gap_m between 0 and 0.5),
  updated_at timestamptz not null default now()
);
create trigger design_settings_touch before update on public.design_settings for each row execute function public.touch_updated_at();
alter table public.design_settings enable row level security;
create policy design_settings_select on public.design_settings for select to authenticated using (public.is_member(company_id));
create policy design_settings_write on public.design_settings for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.design_settings from anon, authenticated;
grant select, insert, update on public.design_settings to authenticated;

-- ---------------------------------------------------------------- designs
create table public.designs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  status text not null default 'draft' check (status in ('draft', 'ready', 'signed_off')),
  current_version integer not null default 0,
  -- Project origin for local metres; null until the map gives one.
  origin_lat double precision check (origin_lat between 4 and 22),
  origin_lng double precision check (origin_lng between 116 and 127),
  -- Autosaved work since the last version.
  draft jsonb not null default '{}' check (jsonb_typeof(draft) = 'object' and octet_length(draft::text) <= 1000000),
  draft_saved_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index designs_company_status_idx on public.designs (company_id, status);
create index designs_lead_idx on public.designs (lead_id);
create trigger designs_touch before update on public.designs for each row execute function public.touch_updated_at();
alter table public.designs enable row level security;
create policy designs_select on public.designs for select to authenticated using (public.is_member(company_id));
revoke all on public.designs from anon, authenticated;
grant select on public.designs to authenticated;

create table public.design_versions (
  id uuid primary key default gen_random_uuid(),
  design_id uuid not null references public.designs (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  version integer not null,
  roof_planes jsonb not null default '[]',
  obstructions jsonb not null default '[]',
  panel_model_id uuid references public.products (id),
  panels jsonb not null default '[]',
  inverters jsonb not null default '[]',
  strings jsonb not null default '[]',
  battery jsonb,
  energy jsonb not null default '{}',
  shading jsonb not null default '{}',
  bom jsonb not null default '[]',
  warnings jsonb not null default '[]',
  overrides jsonb not null default '[]',
  data_sources jsonb not null default '{}',
  settings jsonb not null default '{}',
  panel_count integer not null default 0,
  kwp numeric(8, 3) not null default 0,
  signed_off_by uuid references public.profiles (id),
  signed_off_at timestamptz,
  prc_no text,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (design_id, version),
  check (octet_length(roof_planes::text) + octet_length(obstructions::text) + octet_length(panels::text) <= 1000000)
);
alter table public.design_versions enable row level security;
create policy design_versions_select on public.design_versions for select to authenticated using (public.is_member(company_id));
revoke all on public.design_versions from anon, authenticated;
grant select on public.design_versions to authenticated;

create table public.design_assets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  design_version_id uuid not null references public.design_versions (id) on delete cascade,
  kind text not null check (kind in ('layout_png', 'sld_svg', 'report_pdf')),
  path text not null check (path like company_id || '/designs/%'),
  created_at timestamptz not null default now()
);
alter table public.design_assets enable row level security;
create policy design_assets_select on public.design_assets for select to authenticated using (public.is_member(company_id));
revoke all on public.design_assets from anon, authenticated;
grant select on public.design_assets to authenticated;

-- ---------------------------------------------------------------- functions
create or replace function public.create_design(p_lead uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_lead public.leads;
  v_id uuid;
begin
  select * into v_lead from public.leads where id = p_lead;
  if v_lead.id is null or not public.is_member(v_lead.company_id) then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  if not public.can_design(v_lead.company_id) then
    raise exception 'only owner, admin, sales or engineer can design' using errcode = '42501';
  end if;
  insert into public.designs (company_id, lead_id, name, origin_lat, origin_lng)
  values (v_lead.company_id, p_lead, left(coalesce(nullif(trim(p_name), ''), 'Design'), 120),
    extensions.st_y(v_lead.location::extensions.geometry), extensions.st_x(v_lead.location::extensions.geometry))
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.create_design(uuid, text) from public, anon;
grant execute on function public.create_design(uuid, text) to authenticated;

create or replace function public.check_design_access(p_design uuid) returns public.designs
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.designs;
begin
  select * into v from public.designs where id = p_design;
  if v.id is null or not public.is_member(v.company_id) then
    raise exception 'design not found' using errcode = 'P0002';
  end if;
  if not public.can_design(v.company_id) then
    raise exception 'only owner, admin, sales or engineer can design' using errcode = '42501';
  end if;
  return v;
end $$;
revoke execute on function public.check_design_access(uuid) from public, anon, authenticated;

-- Autosave: keeps the work in progress on the design. Cheap and frequent.
create or replace function public.autosave_design(p_design uuid, p_draft jsonb) returns timestamptz
language plpgsql security definer set search_path = '' as $$
begin
  perform public.check_design_access(p_design);
  update public.designs set draft = p_draft, draft_saved_at = now() where id = p_design;
  return now();
end $$;
revoke execute on function public.autosave_design(uuid, jsonb) from public, anon;
grant execute on function public.autosave_design(uuid, jsonb) to authenticated;

-- Save: a new version from the given content. The panel model must be a product the company may use.
-- Saving after a sign-off starts a new draft (the signed-off version stays as it was).
create or replace function public.save_design_version(p_design uuid, p jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v public.designs;
  v_panel uuid := nullif(p ->> 'panel_model_id', '')::uuid;
  v_next integer;
begin
  v := public.check_design_access(p_design);
  if v_panel is not null and not exists (
    select 1 from public.products where id = v_panel and category = 'panel'
      and (company_id is null or company_id = v.company_id)
  ) then
    raise exception 'panel not in catalogue' using errcode = '23514';
  end if;
  v_next := v.current_version + 1;
  insert into public.design_versions (design_id, company_id, version, roof_planes, obstructions, panel_model_id, panels,
    settings, data_sources, panel_count, kwp)
  values (p_design, v.company_id, v_next,
    coalesce(p -> 'roof_planes', '[]'), coalesce(p -> 'obstructions', '[]'), v_panel, coalesce(p -> 'panels', '[]'),
    coalesce(p -> 'settings', '{}'), coalesce(p -> 'data_sources', '{}'),
    -- Worked out here, not taken from the caller.
    coalesce(jsonb_array_length(p -> 'panels'), 0),
    coalesce(jsonb_array_length(p -> 'panels'), 0) * coalesce((select (specs ->> 'watts')::numeric from public.products where id = v_panel), 0) / 1000);
  update public.designs set current_version = v_next, status = 'draft', draft = p, draft_saved_at = now() where id = p_design;
  return v_next;
end $$;
revoke execute on function public.save_design_version(uuid, jsonb) from public, anon;
grant execute on function public.save_design_version(uuid, jsonb) to authenticated;
