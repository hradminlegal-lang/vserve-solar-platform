-- Sample work for "Demo Rooftop Solar" (run supabase/demo/seed.sql first): leads, designs, quotes and
-- projects, made through the same functions the app calls. The first VServe admin becomes its owner, and
-- the customer of the finished project, to try both sides. Everything is made up. Runs once.
-- workspace.sql is built from workspace.template.sql by apps/web/src/lib/demo-workspace.test.ts.
do $demo$
declare
  me uuid := (select id from public.profiles where is_admin order by created_at limit 1);
  co uuid := (select id from public.companies where slug = 'demo-rooftop-solar');
  ids jsonb;
  v_member uuid; v_lic uuid; v_cust uuid; v_list uuid; v_camp uuid;
  v_design uuid; v_quote uuid; v_project uuid; v_token text; v_text text;
  l record; d record; r record;
  grid jsonb := {{VERSION_GRID}};
  hybrid jsonb := grid || {{VERSION_HYBRID}};
  draft jsonb := {{CONTENT_GRID}};
  draft2 jsonb := draft || jsonb_build_object('electrical', {{ELECTRICAL_HYBRID}});
  opts jsonb := {{OPTIONS}};
  snap jsonb := {{SNAPSHOT}};
  layout text := {{LAYOUT}};
  sld text := {{SLD}};
  v_snap jsonb;
begin
  if me is null or co is null then raise exception 'needs an admin and supabase/demo/seed.sql'; end if;
  if exists (select 1 from public.leads where company_id = co) then raise exception 'already added'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);

  -- Put the real product ids in.
  select jsonb_object_agg(x.k, p.id) into ids from (values ('a1', 'Panel 585 N-type'), ('a2', 'Grid-tied 5 kW'), ('a3', 'Hybrid 5 kW'), ('a4', 'LFP battery 5 kWh')) x(k, model)
    join public.products p on p.brand = 'Demo' and p.company_id is null and p.model = x.model;
  for r in select * from jsonb_each_text(ids) loop
    grid := replace(grid::text, '00000000-0000-4000-8000-0000000000' || r.key, r.value)::jsonb;
    hybrid := replace(hybrid::text, '00000000-0000-4000-8000-0000000000' || r.key, r.value)::jsonb;
    draft := replace(draft::text, '00000000-0000-4000-8000-0000000000' || r.key, r.value)::jsonb;
    draft2 := replace(draft2::text, '00000000-0000-4000-8000-0000000000' || r.key, r.value)::jsonb;
    opts := replace(opts::text, '00000000-0000-4000-8000-0000000000' || r.key, r.value)::jsonb;
  end loop;
  snap := replace(replace(snap::text, '__VALID__', (public.manila_today() + 14)::text), '__TODAY__', public.manila_today()::text)::jsonb;
  snap := jsonb_set(jsonb_set(snap, '{options,0,layoutSvg}', to_jsonb(layout)), '{options,1,layoutSvg}', to_jsonb(layout));

  -- The company.
  update public.companies set vat_registered = true, default_margin_pct = 20 where id = co;
  insert into public.company_members (company_id, profile_id, role) values (co, me, 'owner')
    on conflict (company_id, profile_id) do update set role = 'owner' returning id into v_member;
  insert into public.company_licences (company_id, full_name, licence_type, licence_no, expiry, member_id)
    values (co, 'Demo Engineer', 'PRC REE', 'DEMO-0000', public.manila_today() + 365, v_member) returning id into v_lic;
  insert into public.bom_rules (id, company_id, item, category, basis, qty_per, unit, round_up, sort)
    select (x.v ->> 'id')::uuid, co, x.v ->> 'item', x.v ->> 'category', x.v ->> 'basis', (x.v ->> 'qty')::numeric, x.v ->> 'unit', (x.v ->> 'round')::boolean, x.n
    from jsonb_array_elements({{RULES}}) with ordinality x(v, n);
  insert into public.price_lists (company_id) values (co) returning id into v_list;
  insert into public.price_list_items (company_id, price_list_id, match_key, item, unit, unit_cost_centavos)
    select co, v_list, case when v ->> 'matchKey' like 'product:%' then 'product:' || (ids ->> right(v ->> 'matchKey', 2)) else v ->> 'matchKey' end,
      v ->> 'item', v ->> 'unit', (v ->> 'unitCostCentavos')::bigint from jsonb_array_elements({{PRICES}}) v;
  insert into public.quote_settings (company_id, milestones, validity_days, field_defaults, contract_terms)
    values (co, snap -> 'options' -> 0 -> 'milestones', 14, snap -> 'fields', 'Sample terms for the demo company. Not a real contract.')
    on conflict (company_id) do update set field_defaults = excluded.field_defaults, contract_terms = excluded.contract_terms;
  update public.quote_settings set milestones = (select jsonb_agg(m - 'amountCentavos') from jsonb_array_elements(milestones) m) where company_id = co;
  insert into public.campaigns (company_id, name, channel, utm_campaign, starts_on, spend_centavos)
    values (co, 'Demo: summer bills', 'meta', 'demo-summer', public.manila_today() - 40, jsonb_build_object(to_char(public.manila_today(), 'YYYY-MM'), 1200000)) returning id into v_camp;

  -- The admin is the homeowner of the finished project.
  select id into v_cust from public.customer_profiles where owner_id = me order by updated_at desc limit 1;
  if v_cust is null then insert into public.customer_profiles (owner_id) values (me) returning id into v_cust; end if;

  -- Leads, oldest first. No phone numbers; example.com addresses reach nobody.
  for l in select * from (values
    ('Ana Reyes', 'referral', 'new', 45, 'Manila', 700, 'save', true),
    ('Ben Cruz', 'meta_ads', 'new', 30, 'Manila', 700, 'save', false),
    ('Carla Santos', 'landing_page', 'new', 12, 'Manila', 700, 'both', true),
    ('Dino Garcia', 'website_embed', 'design', 9, 'Manila', 700, 'save', true),
    ('Ella Mendoza', 'meta_ads', 'site_survey', 7, 'Cabuyao', 520, 'both', true),
    ('Felix Ramos', 'walk_in', 'qualified', 5, 'Biñan', 430, 'save', true),
    ('Grace Lim', 'landing_page', 'contacted', 3, 'San Pedro', 610, 'backup', false),
    ('Hugo Navarro', 'meta_ads', 'new', 1, 'Cabuyao', 380, 'save', false),
    ('Iris Flores', 'landing_page', 'new', 0, 'Biñan', 900, 'both', true),
    ('Jun Castro', 'google_ads', 'lost', 20, 'San Pedro', 250, 'save', false)
  ) x(name, source, stage, days, city, kwh, goal, loan) loop
    insert into public.leads (company_id, customer_profile_id, full_name, email, preferred_channel, address, location, barangay, city, property_type, occupancy, roof_type,
      roof_age_years, roof_suitable, utility, monthly_kwh, monthly_bill_centavos, daytime_share_pct, goal, budget_centavos, financing_interest, timeline_months, consent_at,
      source, campaign_id, stage, lost_reason, assigned_to, created_by, created_at, stage_changed_at)
    values (co, case when l.name = 'Ana Reyes' then v_cust end, l.name || ' (Demo)', lower(split_part(l.name, ' ', 1)) || '@example.com', 'email', 'Sample address',
      (case when l.city = 'Manila' then 'SRID=4326;POINT(120.98 14.6)' else 'SRID=4326;POINT(121.12 14.27)' end)::extensions.geography, null, l.city, 'house', 'owner', 'metal',
      6, true, 'Meralco', l.kwh, round(l.kwh * 15.06) * 100, 45, l.goal, 45000000, l.loan, 3, now() - make_interval(days => l.days),
      l.source::public.lead_source, case when l.source = 'meta_ads' then v_camp end, l.stage::public.lead_stage, case when l.stage = 'lost' then 'price'::public.lost_reason end,
      me, me, now() - make_interval(days => l.days), now() - make_interval(days => l.days / 2));
  end loop;
  insert into public.tasks (company_id, lead_id, title, due_at, assigned_to, created_by)
    select co, id, case stage when 'new' then 'Call back within 24 hours' when 'site_survey' then 'Do the site survey' else 'Send the next step' end,
      now() + interval '1 day', me, me from public.leads where company_id = co and stage in ('new', 'contacted', 'qualified', 'site_survey') and created_at > now() - interval '10 days';

  -- Designs, quotes and proposals: Ana (finished), Ben (being installed), Carla (deciding, two options), Dino (draft).
  for l in select id, full_name, split_part(full_name, ' ', 1) first from public.leads where company_id = co and city = 'Manila' order by created_at loop
    v_quote := gen_random_uuid();
    for d in select * from (values (1, 'Grid-tied', grid, draft), (2, 'With battery', hybrid, draft2)) x(pos, name, version, content) where pos = 1 or l.first = 'Carla' loop
      v_design := public.create_design(l.id, d.name);
      update public.designs set draft = d.content where id = v_design;
      if l.first = 'Dino' then continue; end if;
      perform public.save_design_version(v_design, d.version);
      perform public.mark_design_ready(v_design);
      perform public.sign_off_design(v_design, v_lic);
      if d.pos = 1 then
        insert into public.quotes (id, company_id, lead_id, valid_until, margin_pct, vat, milestones, fields, notes)
          values (v_quote, co, l.id, public.manila_today() + 14, 20, true, (select milestones from public.quote_settings where company_id = co), snap -> 'fields', snap ->> 'notes');
      end if;
      insert into public.quote_options (quote_id, company_id, position, name, design_id, design_version, system_type, lines, kwp, cost_centavos, price_ex_vat_centavos,
        vat_centavos, total_centavos, battery_centavos, per_kwp_centavos, flag, missing_costs)
      select v_quote, co, d.pos, d.name, v_design, 1, o ->> 'system_type', o -> 'lines', (o ->> 'kwp')::numeric, (o ->> 'costCentavos')::bigint, (o ->> 'priceExVatCentavos')::bigint,
        (o ->> 'vatCentavos')::bigint, (o ->> 'totalCentavos')::bigint, (o ->> 'batteryCentavos')::bigint, (o ->> 'perKwpCentavos')::bigint, o ->> 'flag', 0
      from (select opts -> (d.pos - 1) o) z;
    end loop;
    if l.first = 'Dino' then continue; end if;
    v_snap := jsonb_set(snap, '{customer,name}', to_jsonb(l.full_name));
    if l.first <> 'Carla' then
      v_snap := jsonb_set(jsonb_set(v_snap, '{options}', jsonb_build_array(snap -> 'options' -> 0)), '{equipment}', jsonb_build_array(snap -> 'equipment' -> 0, snap -> 'equipment' -> 1));
    end if;
    v_token := public.send_quote(v_quote, v_snap, null);
    if l.first = 'Carla' then
      insert into public.lead_events (company_id, lead_id, kind, body, actor_id)
        values (co, l.id, 'note', 'Open the proposal as the customer: https://vserve-solar-platform.vercel.app/p/' || v_token, me);
      continue;
    end if;
    perform public.accept_proposal(v_token, null, 1, l.full_name, true, null, 'Demo data');
    update public.contracts set status = 'signed' where lead_id = l.id;
    select id into v_project from public.projects where lead_id = l.id;
    -- Photos are left out, so the checklist is ticked here and not through the app.
    update public.project_checklist set done_at = now(), done_by = me where project_id = v_project and (l.first = 'Ana' or pos <= 4);
    perform public.advance_lead(l.id, 'installation', 'Installation started');
    perform public.add_project_serials(v_project, 'Demo Panel 585 N-type', (select array_agg('DEMO-' || upper(l.first) || '-P' || lpad(n::text, 2, '0')) from generate_series(1, 10) n));
    perform public.add_project_serials(v_project, 'Demo Grid-tied 5 kW', array['DEMO-' || upper(l.first) || '-INV1']);
    update public.project_permits set status = 'filed', owner = 'company', filed_on = public.manila_today() - 3 where project_id = v_project and key = 'electrical_permit';
    if l.first <> 'Ana' then continue; end if;
    update public.project_permits set status = 'done', owner = 'company', filed_on = public.manila_today() - 20, done_on = public.manila_today() - 5
      where project_id = v_project and key in ('electrical_permit', 'cfei');
    perform public.commission_project(v_project, jsonb_build_object('tested_on', public.manila_today(), 'strings', '[{"label": "String 1", "voc_v": 508, "isc_a": 13.9}]'::jsonb,
      'insulation_mohm', 200, 'earth_ohm', 4, 'ac_voltage_v', 231, 'ac_power_kw', 4.1, 'polarity_ok', true, 'grid_loss', 'passed', 'notes', 'Sample test values.'), v_lic);
    perform public.handover_project(v_project, 1, jsonb_build_object('companyName', 'Demo Rooftop Solar', 'issuedOn', public.manila_today(), 'systemLabel', 'Grid-tied',
      'kwp', opts -> 0 -> 'kwp', 'designVersion', 1, 'signedBy', 'Demo Engineer, PRC No. DEMO-0000', 'layoutSvg', layout, 'sldSvg', sld,
      'strings', '["Inverter 1, MPPT 1: 1 × 10 panels"]'::jsonb, 'equipment', (select jsonb_agg(e - 'detail' - 'datasheetUrl') from jsonb_array_elements(v_snap -> 'equipment') e),
      'warranties', '[{"label": "Panels, product", "value": "12 years"}, {"label": "Panels, performance", "value": "25 years"}, {"label": "Inverter", "value": "5 years"}, {"label": "Workmanship", "value": "2 years"}]'::jsonb,
      'monitoring', 'Sample: open the inverter app and sign in with the email you gave us.', 'maintenance', 'Sample: rinse the panels twice a year and check the breakers once a year.',
      'serviceContact', 'Demo Rooftop Solar'));
  end loop;
  update public.tasks set done_at = now() where company_id = co and title like 'Proposal accepted:%';
  -- Nothing here should email anyone when email is switched on later.
  delete from public.notifications where created_at = now() and (company_id = co or profile_id = me);
end $demo$;
select stage, count(*) from public.leads where company_id = (select id from public.companies where slug = 'demo-rooftop-solar') group by 1 order by 1;
