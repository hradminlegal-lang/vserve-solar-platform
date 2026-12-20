-- Prompt 12 part 2: parts list (BOM). Each company keeps its own rules (owner's decision,
-- 2026-12-21): no platform defaults. The parts list is worked out by the server action and saved
-- with the version.

create table public.bom_rules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  item text not null check (length(item) between 1 and 120),
  category text not null check (category in ('mounting', 'cable', 'protection', 'earthing', 'labour', 'other')),
  basis text not null check (basis in ('per_panel', 'per_kwp', 'per_string', 'per_mppt', 'per_inverter', 'per_battery',
    'per_design', 'per_dc_metre', 'per_ac_metre')),
  qty_per numeric(10, 3) not null check (qty_per > 0 and qty_per <= 10000),
  roof_type text check (roof_type in ('metal', 'tile', 'concrete', 'asphalt', 'other')),
  unit text not null check (length(unit) between 1 and 20),
  round_up boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bom_rules_company_idx on public.bom_rules (company_id, sort);
create trigger bom_rules_touch before update on public.bom_rules for each row execute function public.touch_updated_at();
alter table public.bom_rules enable row level security;
create policy bom_rules_select on public.bom_rules for select to authenticated using (public.is_member(company_id));
create policy bom_rules_write on public.bom_rules for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.bom_rules from anon, authenticated;
grant select, insert, update, delete on public.bom_rules to authenticated;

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
  if jsonb_typeof(coalesce(p -> 'bom', '[]')) <> 'array' or jsonb_array_length(coalesce(p -> 'bom', '[]')) > 300
    or octet_length(coalesce(p -> 'bom', '[]')::text) > 200000 then
    raise exception 'parts list is not valid' using errcode = '22023';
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
    inverters, strings, battery, warnings, overrides, bom,
    settings, data_sources, energy, shading, panel_count, kwp)
  values (p_design, v.company_id, v_next,
    coalesce(p -> 'roof_planes', '[]'), coalesce(p -> 'obstructions', '[]'), v_panel, coalesce(p -> 'panels', '[]'),
    v_inv, coalesce(p -> 'strings', '[]'), v_bat, coalesce(p -> 'warnings', '[]'), coalesce(p -> 'overrides', '[]'),
    coalesce(p -> 'bom', '[]'),
    coalesce(p -> 'settings', '{}'), coalesce(p -> 'data_sources', '{}'),
    coalesce(p -> 'energy', '{}'), coalesce(p -> 'shading', '{}'),
    coalesce(jsonb_array_length(p -> 'panels'), 0),
    coalesce(jsonb_array_length(p -> 'panels'), 0) * coalesce((select (specs ->> 'watts')::numeric from public.products where id = v_panel), 0) / 1000);
  update public.designs set current_version = v_next, status = 'draft',
    draft = p - 'energy' - 'shading' - 'warnings' - 'inverters' - 'strings' - 'battery' - 'overrides' - 'bom', draft_saved_at = now()
  where id = p_design;
  return v_next;
end $$;
revoke execute on function public.save_design_version(uuid, jsonb) from public, anon;
grant execute on function public.save_design_version(uuid, jsonb) to authenticated;

