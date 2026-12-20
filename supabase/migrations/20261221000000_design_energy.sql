-- Prompt 11: energy simulation and shading for the design studio.
-- PVWatts v8 first, PVGIS as fallback (docs/decisions.md, docs/energy-sources.md).

-- ---------------------------------------------------------------- company default
-- PVWatts' documented default system losses (soiling, wiring, mismatch, availability...).
alter table public.design_settings
  add column system_losses_pct numeric(4, 1) not null default 14.0 check (system_losses_pct between 0 and 50);

-- ---------------------------------------------------------------- API result cache
-- Weather-based results per kWp for a rounded location and orientation. Not company data:
-- one lookup serves every company. Only the simulate-energy Edge Function (service role) reads
-- and writes it, so there are no policies for signed-in users.
create table public.energy_cache (
  key text primary key check (length(key) <= 120),
  source text not null check (source in ('pvwatts', 'pvgis')),
  request jsonb not null,
  profile jsonb not null check (octet_length(profile::text) <= 200000),
  fetched_at timestamptz not null default now()
);
alter table public.energy_cache enable row level security;
revoke all on public.energy_cache from anon, authenticated;

-- ---------------------------------------------------------------- site for a design
-- Location and losses for the Edge Function, after the usual design access check.
create or replace function public.design_energy_site(p_design uuid)
returns table (lat double precision, lng double precision, losses_pct numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.designs;
begin
  v := public.check_design_access(p_design);
  if v.origin_lat is null or v.origin_lng is null then
    raise exception 'design has no location' using errcode = '55000';
  end if;
  return query
    select v.origin_lat, v.origin_lng,
      coalesce((select s.system_losses_pct from public.design_settings s where s.company_id = v.company_id), 14.0);
end $$;
revoke execute on function public.design_energy_site(uuid) from public, anon;
grant execute on function public.design_energy_site(uuid) to authenticated;

-- ---------------------------------------------------------------- save energy with the version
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
  if jsonb_typeof(coalesce(p -> 'energy', '{}')) <> 'object' or jsonb_typeof(coalesce(p -> 'shading', '{}')) <> 'object'
    or octet_length(coalesce(p -> 'energy', '{}')::text) + octet_length(coalesce(p -> 'shading', '{}')::text) > 300000 then
    raise exception 'energy must be a small object' using errcode = '22023';
  end if;
  v_next := v.current_version + 1;
  insert into public.design_versions (design_id, company_id, version, roof_planes, obstructions, panel_model_id, panels,
    settings, data_sources, energy, shading, panel_count, kwp)
  values (p_design, v.company_id, v_next,
    coalesce(p -> 'roof_planes', '[]'), coalesce(p -> 'obstructions', '[]'), v_panel, coalesce(p -> 'panels', '[]'),
    coalesce(p -> 'settings', '{}'), coalesce(p -> 'data_sources', '{}'),
    coalesce(p -> 'energy', '{}'), coalesce(p -> 'shading', '{}'),
    -- Worked out here, not taken from the caller.
    coalesce(jsonb_array_length(p -> 'panels'), 0),
    coalesce(jsonb_array_length(p -> 'panels'), 0) * coalesce((select (specs ->> 'watts')::numeric from public.products where id = v_panel), 0) / 1000);
  -- The draft keeps the layout only; energy lives on the version.
  update public.designs set current_version = v_next, status = 'draft', draft = p - 'energy' - 'shading', draft_saved_at = now()
  where id = p_design;
  return v_next;
end $$;
revoke execute on function public.save_design_version(uuid, jsonb) from public, anon;
grant execute on function public.save_design_version(uuid, jsonb) to authenticated;
