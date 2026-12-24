-- Three sample accounts that can sign in: a customer with three offers, a technician with jobs, and the
-- owner of Demo Rooftop Solar. Run seed.sql, workspace.sql and services.sql first. Safe to run again.
-- Sign-in codes go by email, so give the first part and the domain of one inbox that VServe owns. The three
-- addresses are name+customer@…, name+technician@… and name+company@…. Never commit the real inbox.
-- The other sample people stay banned. No notice address is saved, so nothing else is emailed.
begin;
select set_config('demo.inbox', 'PUT-THE-NAME-HERE', true), set_config('demo.domain', 'example.com', true);

do $demo$
declare
  c_cust constant uuid := 'de000000-0000-4000-8000-000000000001';
  c_tech constant uuid := 'de000000-0000-4000-8000-000000000002';
  c_owner constant uuid := 'de000000-0000-4000-8000-000000000005';
  c_request constant uuid := 'de000000-0000-4000-a000-000000000001';
  v_kwh constant numeric[] := array[680, 640, 700, 760, 790, 740, 700, 690, 680, 690, 670, 660];
  v_rooftop uuid := (select id from public.companies where slug = 'demo-rooftop-solar');
  v_base jsonb;
  v_cust uuid; v_lead uuid; v_quote uuid; v_snap jsonb; v_until date := public.manila_today() + 120;
  x record;
begin
  if v_rooftop is null or not exists (select 1 from public.technicians where profile_id = c_tech) then
    raise exception 'run seed.sql, workspace.sql and services.sql first';
  end if;

  -- The people. Marco is new; the other two are already in services.sql.
  insert into auth.users (id, email, created_at) values (c_owner, 'demo-marco@example.com', now()) on conflict (id) do nothing;
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
    execute $q$update auth.users set instance_id = '00000000-0000-0000-0000-000000000000', aud = 'authenticated', role = 'authenticated',
      confirmation_token = '', recovery_token = '', email_change_token_new = '', email_change = '', raw_app_meta_data = '{"provider": "email", "providers": ["email"]}',
      raw_user_meta_data = '{}' where id = $1 and instance_id is null$q$ using c_owner;
  end if;
  for x in select * from (values (c_cust, 'customer'), (c_tech, 'technician'), (c_owner, 'company')) v(id, tag) loop
    update auth.users set email = current_setting('demo.inbox') || '+' || x.tag || '@' || current_setting('demo.domain') where id = x.id;
    if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
      execute 'update auth.users set banned_until = null, email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where id = $1' using x.id;
      execute $q$insert into auth.identities (id, provider_id, user_id, provider, identity_data, created_at, updated_at)
        select gen_random_uuid(), u.id::text, u.id, 'email', jsonb_build_object('sub', u.id, 'email', u.email, 'email_verified', true, 'phone_verified', false), now(), now()
        from auth.users u where u.id = $1 and not exists (select 1 from auth.identities i where i.user_id = u.id)$q$ using x.id;
      execute $q$update auth.identities i set identity_data = i.identity_data || jsonb_build_object('email', u.email) from auth.users u where u.id = i.user_id and u.id = $1$q$ using x.id;
    end if;
  end loop;
  update public.profiles set email = null, full_name = 'Marco (Demo)' where id = c_owner;

  -- Company: Marco owns Demo Rooftop Solar too, with its leads, quotes and projects.
  insert into public.company_members (company_id, profile_id, role) values (v_rooftop, c_owner, 'owner') on conflict (company_id, profile_id) do nothing;

  -- Technician: one job tomorrow, and one person who picked Tony and waits (asked in the future, so it does not time out).
  insert into public.service_bookings (customer_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone, notes,
    price_version, price_centavos, tech_centavos, broadcast_at, technician_id, accepted_at, checklist, created_at)
  select c_cust, 'cleaning', 'accepted', 5.0, 'Sample address', 'Santa Rosa', 'SRID=4326;POINT(121.11 14.31)', public.manila_today() + 1, 'morning', '+639000000000',
    'Sample booking: Tony, dusty panels, easy roof', s.version, s.price_centavos, s.tech_centavos, now() - interval '2 days', t.id, now() - interval '1 day', '{}', now() - interval '2 days'
  from public.technicians t cross join lateral (select * from public.service_prices p where p.service = 'cleaning' and p.max_kwp >= 5 order by p.version desc, p.max_kwp limit 1) s
  where t.profile_id = c_tech and not exists (select 1 from public.service_bookings b where b.notes = 'Sample booking: Tony, dusty panels, easy roof');
  insert into public.service_bookings (customer_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone, notes, requested_technician_id, requested_at)
  select c_cust, 'inspection', 'requested', 5.0, 'Sample address', 'Santa Rosa', 'SRID=4326;POINT(121.11 14.31)', public.manila_today() + 14, 'afternoon', '+639000000000',
    'Sample booking: Tony, please check my panels after the storm. Say yes and give your price.', t.id, now() + interval '13 days'
  from public.technicians t where t.profile_id = c_tech and not exists (select 1 from public.service_bookings b where b.notes like 'Sample booking: Tony, please check%');

  -- Customer: a solar profile and one request that three sample companies answered.
  if exists (select 1 from public.proposal_requests where id = c_request) then return; end if;
  select p.snapshot into v_base from public.proposals p join public.leads l on l.id = p.lead_id
    where p.company_id = v_rooftop and jsonb_array_length(p.snapshot -> 'options') = 2 and l.full_name = 'Carla Santos (Demo)' order by p.created_at limit 1;
  if v_base is null then raise exception 'no sample proposal to copy: run workspace.sql first'; end if;
  insert into public.customer_profiles (owner_id, address, location, barangay, city, province, property_type, roof_type, utility, monthly_kwh, daytime_share_pct, goals, budget_centavos, financing_interest)
    values (c_cust, 'Sample address', 'SRID=4326;POINT(121.11 14.31)', null, 'Santa Rosa', 'Laguna', 'house', 'metal', 'Meralco', v_kwh, 45, '{"goal": "save", "timeline_months": 3}', 35000000, true)
    returning id into v_cust;
  insert into public.proposal_requests (id, owner_id, customer_profile_id, location, city, card, notes, created_at)
    values (c_request, c_cust, v_cust, 'SRID=4326;POINT(121.11 14.31)', 'Santa Rosa', jsonb_build_object('city', 'Santa Rosa', 'province', 'Laguna', 'property_type', 'house', 'roof_type', 'metal',
      'utility', 'Meralco', 'avg_monthly_kwh', 700, 'daytime_share_pct', 45, 'goal', 'save', 'timeline_months', 3, 'budget_centavos', 35000000, 'financing_interest', true), 'Sample request. Not a real customer.', now() - interval '4 days');

  -- A fair offer, a complete but dearer one, and a cheap one that promises too much and leaves things out.
  for x in select * from (values
    (1, 'demo-bright-homes', 32500000::bigint, 1.00, '{"panelWarrantyYears": 15, "panelPerformanceWarranty": "30 years", "inverterWarrantyYears": 10, "workmanshipWarrantyYears": 5}'::jsonb),
    (2, 'demo-rooftop-solar', 29796200, 1.00, '{}'),
    (3, 'demo-visayas-solar', 20500000, 1.45, '{"protection": "", "labourDays": null, "permitsIncluded": "", "permitsFiledBy": "", "panelPerformanceWarranty": "", "inverterWarrantyYears": null, "workmanshipWarrantyYears": null}')
  ) v(slot, slug, total, claim, fields) loop
    insert into public.leads (company_id, customer_profile_id, full_name, email, preferred_channel, address, location, city, province, property_type, roof_type, utility, monthly_kwh, monthly_bill_centavos,
      daytime_share_pct, goal, budget_centavos, financing_interest, timeline_months, consent_at, source, stage, created_at, stage_changed_at)
    select c.id, v_cust, 'Customer (Demo)', 'customer@example.com', 'email', 'Sample address', 'SRID=4326;POINT(121.11 14.31)', 'Santa Rosa', 'Laguna', 'house', 'metal', 'Meralco', 700, round(700 * 15.06) * 100,
      45, 'save', 35000000, true, 3, now() - interval '4 days', 'marketplace', 'proposal_sent', now() - interval '3 days', now() - interval '1 day'
    from public.companies c where c.slug = x.slug returning id into v_lead;
    -- Only the first package of Carla's sample proposal, with this company's name, price and promises.
    select jsonb_build_object('company', v_base -> 'company' || jsonb_build_object('name', c.legal_name, 'slug', c.slug, 'level', c.verification_level),
        'customer', jsonb_build_object('name', 'Demo Customer', 'place', 'Santa Rosa'), 'validUntil', v_until, 'issuedOn', public.manila_today() - 1,
        'fields', v_base -> 'fields' || jsonb_build_object('permitsFiledBy', c.legal_name) || x.fields,
        'equipment', (select jsonb_agg(e) from jsonb_array_elements(v_base -> 'equipment') e where e ->> 'name' in ('Demo Panel 585 N-type', 'Demo Grid-tied 5 kW')),
        'options', jsonb_build_array((o - 'energy' - 'savings') || jsonb_build_object('totalCentavos', x.total,
          'milestones', (select jsonb_agg(m || jsonb_build_object('amountCentavos', x.total * (m ->> 'pct')::int / 100)) from jsonb_array_elements(o -> 'milestones') m),
          'energy', o -> 'energy' || jsonb_build_object('annualKwh', round((o #>> '{energy,annualKwh}')::numeric * x.claim),
            'monthlyKwh', (select jsonb_agg(round(k::numeric * x.claim) order by n) from jsonb_array_elements_text(o #> '{energy,monthlyKwh}') with ordinality y(k, n)),
            'coveragePct', round((o #>> '{energy,annualKwh}')::numeric * x.claim / 84, 1)),
          -- The savings were worked out for Rooftop's price. For the others the page says they are still to come.
          'savings', case when x.slug = 'demo-rooftop-solar' then o -> 'savings' end)))
      into v_snap from public.companies c cross join lateral (select v_base #> '{options,0}' o) z where c.slug = x.slug;
    v_snap := v_base || v_snap;
    insert into public.quotes (company_id, lead_id, status, valid_until, margin_pct, vat, milestones, fields, notes, created_by, sent_at)
      select l.company_id, l.id, 'sent', v_until, 20, true, (select jsonb_agg(m - 'amountCentavos') from jsonb_array_elements(v_snap #> '{options,0,milestones}') m), v_snap -> 'fields', v_snap ->> 'notes', null, now() - interval '1 day'
      from public.leads l where l.id = v_lead returning id into v_quote;
    insert into public.quote_options (quote_id, company_id, position, name, system_type, kwp, price_ex_vat_centavos, vat_centavos, total_centavos, per_kwp_centavos, flag)
      select v_quote, l.company_id, 1, 'Grid-tied', 'grid_tied', 5.85, round(x.total / 1.12), x.total - round(x.total / 1.12), x.total, round(x.total / 5.85), case when x.slot = 3 then 'below_range' else 'in_range' end
      from public.leads l where l.id = v_lead;
    insert into public.proposals (company_id, quote_id, lead_id, token_hash, snapshot, snapshot_hash, expires_at, created_by)
      select l.company_id, v_quote, l.id, encode(extensions.digest(gen_random_uuid()::text || gen_random_uuid()::text, 'sha256'), 'hex'), v_snap, encode(extensions.digest(v_snap::text, 'sha256'), 'hex'), v_until::timestamptz, null
      from public.leads l where l.id = v_lead;
    insert into public.request_invites (request_id, company_id, slot, status, rank, offered_at, expires_at, responded_at, lead_id)
      select c_request, l.company_id, x.slot, 'accepted', x.slot, now() - interval '4 days', now() - interval '3 days', now() - interval '3 days', l.id from public.leads l where l.id = v_lead;
    insert into public.profile_shares (customer_profile_id, company_id, scope) select v_cust, l.company_id, 'full' from public.leads l where l.id = v_lead on conflict do nothing;
  end loop;
  delete from public.notifications where created_at = now() and company_id in (select id from public.companies where slug like 'demo-%');
end $demo$;
commit;
