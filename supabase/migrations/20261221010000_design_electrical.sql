-- Prompt 12 part 1: inverters and batteries in the catalogue, electrical data on versions,
-- "Ready for quote" only when every warning is fixed or overridden with a written reason.

-- ---------------------------------------------------------------- catalogue specs
create or replace function public.valid_inverter_specs(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(s) = 'object' and not exists (
    select 1 from unnest(array['ac_kw', 'phases', 'ac_voltage_v', 'max_dc_v', 'mppt_count', 'mppt_low_v',
      'mppt_high_v', 'max_isc_per_mppt_a', 'strings_per_mppt']) k
    where jsonb_typeof(s -> k) is distinct from 'number'
  )
  and s ->> 'type' in ('grid_tied', 'hybrid')
  and (s ->> 'ac_kw')::numeric between 0.5 and 250
  and (s ->> 'phases')::numeric in (1, 3)
  and (s ->> 'ac_voltage_v')::numeric between 100 and 1000
  and (s ->> 'mppt_count')::numeric in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20)
  and (s ->> 'strings_per_mppt')::numeric in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10)
  and (s ->> 'mppt_low_v')::numeric > 0
  and (s ->> 'mppt_low_v')::numeric < (s ->> 'mppt_high_v')::numeric
  and (s ->> 'mppt_high_v')::numeric <= (s ->> 'max_dc_v')::numeric
  and (s ->> 'max_dc_v')::numeric <= 1500
  and (s ->> 'max_isc_per_mppt_a')::numeric > 0;
$$;

create or replace function public.valid_battery_specs(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(s) = 'object' and not exists (
    select 1 from unnest(array['usable_kwh', 'nominal_v', 'max_discharge_kw']) k
    where jsonb_typeof(s -> k) is distinct from 'number'
  )
  and (s ->> 'usable_kwh')::numeric between 0.5 and 1000
  and (s ->> 'nominal_v')::numeric between 12 and 1500
  and (s ->> 'max_discharge_kw')::numeric > 0;
$$;

alter table public.products drop constraint products_specs;
alter table public.products add constraint products_specs check (
  case category
    when 'panel' then public.valid_panel_specs(specs)
    when 'inverter' then public.valid_inverter_specs(specs)
    when 'battery' then public.valid_battery_specs(specs)
  end
);

-- ---------------------------------------------------------------- save with electrical data
-- p.inverters: [{product_id, specs}], p.battery: {product_id, specs} | null, p.strings, p.warnings,
-- p.overrides: [{key, reason, by, at}]. Warnings are worked out by the server action.
create or replace function public.save_design_version(p_design uuid, p jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v public.designs;
  v_panel uuid := nullif(p ->> 'panel_model_id', '')::uuid;
  v_next integer;
  v_inv jsonb := coalesce(p -> 'inverters', '[]');
  v_bat jsonb := nullif(p -> 'battery', 'null'::jsonb);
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
  if jsonb_typeof(v_inv) <> 'array' or jsonb_array_length(v_inv) > 10
    or jsonb_typeof(coalesce(p -> 'strings', '[]')) <> 'array'
    or jsonb_typeof(coalesce(p -> 'warnings', '[]')) <> 'array'
    or jsonb_typeof(coalesce(p -> 'overrides', '[]')) <> 'array'
    or octet_length(coalesce(p -> 'strings', '[]')::text) + octet_length(coalesce(p -> 'warnings', '[]')::text)
      + octet_length(coalesce(p -> 'overrides', '[]')::text) > 200000 then
    raise exception 'electrical data is not valid' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_inv) e
    where not exists (
      select 1 from public.products where id = nullif(e ->> 'product_id', '')::uuid and category = 'inverter'
        and (company_id is null or company_id = v.company_id))
  ) then
    raise exception 'inverter not in catalogue' using errcode = '23514';
  end if;
  if v_bat is not null and not exists (
    select 1 from public.products where id = nullif(v_bat ->> 'product_id', '')::uuid and category = 'battery'
      and (company_id is null or company_id = v.company_id)
  ) then
    raise exception 'battery not in catalogue' using errcode = '23514';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p -> 'overrides', '[]')) o
    where length(trim(coalesce(o ->> 'reason', ''))) < 10 or coalesce(o ->> 'key', '') = ''
  ) then
    raise exception 'each override needs a reason of at least 10 characters' using errcode = '23514';
  end if;
  v_next := v.current_version + 1;
  insert into public.design_versions (design_id, company_id, version, roof_planes, obstructions, panel_model_id, panels,
    inverters, strings, battery, warnings, overrides,
    settings, data_sources, energy, shading, panel_count, kwp)
  values (p_design, v.company_id, v_next,
    coalesce(p -> 'roof_planes', '[]'), coalesce(p -> 'obstructions', '[]'), v_panel, coalesce(p -> 'panels', '[]'),
    v_inv, coalesce(p -> 'strings', '[]'), v_bat, coalesce(p -> 'warnings', '[]'), coalesce(p -> 'overrides', '[]'),
    coalesce(p -> 'settings', '{}'), coalesce(p -> 'data_sources', '{}'),
    coalesce(p -> 'energy', '{}'), coalesce(p -> 'shading', '{}'),
    coalesce(jsonb_array_length(p -> 'panels'), 0),
    coalesce(jsonb_array_length(p -> 'panels'), 0) * coalesce((select (specs ->> 'watts')::numeric from public.products where id = v_panel), 0) / 1000);
  update public.designs set current_version = v_next, status = 'draft',
    draft = p - 'energy' - 'shading' - 'warnings' - 'inverters' - 'strings' - 'battery' - 'overrides', draft_saved_at = now()
  where id = p_design;
  return v_next;
end $$;
revoke execute on function public.save_design_version(uuid, jsonb) from public, anon;
grant execute on function public.save_design_version(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- ready for quote
-- The latest version must have an inverter, and every warning must have an override with a reason.
create or replace function public.mark_design_ready(p_design uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.designs;
  dv public.design_versions;
begin
  v := public.check_design_access(p_design);
  if v.status = 'signed_off' then
    raise exception 'design is signed off' using errcode = '55000';
  end if;
  select * into dv from public.design_versions where design_id = p_design and version = v.current_version;
  if dv.id is null or dv.panel_count = 0 or jsonb_array_length(dv.inverters) = 0 then
    raise exception 'save a version with panels and an inverter first' using errcode = '55000';
  end if;
  if exists (
    select 1 from jsonb_array_elements(dv.warnings) w
    where not exists (
      select 1 from jsonb_array_elements(dv.overrides) o
      where o ->> 'key' = w ->> 'key' and length(trim(coalesce(o ->> 'reason', ''))) >= 10)
  ) then
    raise exception 'fix or override every warning first' using errcode = '55000';
  end if;
  update public.designs set status = 'ready' where id = p_design;
end $$;
revoke execute on function public.mark_design_ready(uuid) from public, anon;
grant execute on function public.mark_design_ready(uuid) to authenticated;
