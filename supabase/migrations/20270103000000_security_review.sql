-- Security review 2026-12-23. Signed-in people could change more columns than any screen uses.
-- Each grant below lists only what the app writes; everything else goes through functions.

-- New tables and views are closed until a migration opens them (this caused the companies_public hole).
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- Only the customer, through the onboarding link or a proposal request, decides whose lead this is and
-- what they consent to. It decides who pays, who owns the system record and who earns a referral.
revoke insert (customer_profile_id, financing_share_consent), update (customer_profile_id, consent_at, financing_share_consent)
  on public.leads from authenticated;

-- An accepted contract cannot be pointed at another proposal, lead or company.
revoke update on public.contracts from authenticated;
grant update (signed_file_id, status) on public.contracts to authenticated;

-- A quote stays with its lead and version group; sending and accepting are functions.
revoke insert, update on public.quotes from authenticated;
grant insert (id, company_id, lead_id, valid_until, margin_pct, vat, milestones, fields, assumptions, notes) on public.quotes to authenticated;
grant update (valid_until, margin_pct, vat, milestones, fields, assumptions, notes) on public.quotes to authenticated;

-- Members join by invite only: an admin changes roles and licences, never who the member is.
revoke update on public.company_members from authenticated;
grant update (role, prc_licence_no, licence_type, licence_expiry) on public.company_members to authenticated;

-- Notices go to this address, so it must be the one the person signed in with.
revoke update (email) on public.profiles from authenticated;

-- A file row may only point inside the company's own folder.
drop policy files_insert on public.files;
create policy files_insert on public.files for insert to authenticated
  with check (public.can_edit_leads(company_id) and uploaded_by = auth.uid() and path like company_id || '/%'
    and (lead_id is null or exists (select 1 from public.leads l where l.id = files.lead_id and l.company_id = files.company_id)));

CREATE OR REPLACE FUNCTION public.send_quote(p_quote uuid, p_snapshot jsonb, p_pin text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  q public.quotes;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_id uuid := gen_random_uuid();
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or not public.is_member(q.company_id) then
    raise exception 'quote not found' using errcode = 'P0002';
  end if;
  if not public.can_edit_leads(q.company_id) then
    raise exception 'only owner, admin or sales can send quotes' using errcode = '42501';
  end if;
  if q.status <> 'draft' then
    raise exception 'quote already sent' using errcode = '55000';
  end if;
  if q.valid_until < (now() at time zone 'Asia/Manila')::date or q.valid_until > (now() at time zone 'Asia/Manila')::date + 30 then
    raise exception 'valid until must be within 30 days' using errcode = '23514';
  end if;
  if p_pin is not null and p_pin !~ '^[0-9]{4,6}$' then
    raise exception 'PIN must be 4 to 6 digits' using errcode = '23514';
  end if;
  if not exists (select 1 from public.quote_options where quote_id = p_quote) then
    raise exception 'add an option first' using errcode = '23514';
  end if;
  if jsonb_typeof(p_snapshot) <> 'object' then
    raise exception 'bad snapshot' using errcode = '22023';
  end if;
  -- The customer accepts and pays what the snapshot says, so it must match the quote's own prices.
  if (select count(*) from public.quote_options where quote_id = q.id) <> jsonb_array_length(coalesce(p_snapshot -> 'options', '[]'))
    or exists (select 1 from public.quote_options o where o.quote_id = q.id and not exists (
      select 1 from jsonb_array_elements(p_snapshot -> 'options') s
      where (s ->> 'position')::integer = o.position and (s ->> 'totalCentavos')::bigint = o.total_centavos))
    or exists (select 1 from jsonb_array_elements(p_snapshot -> 'options') s
      where jsonb_array_length(coalesce(s -> 'milestones', '[]')) > 0 and (s ->> 'totalCentavos')::bigint <>
        (select sum((m ->> 'amountCentavos')::bigint) from jsonb_array_elements(s -> 'milestones') m)) then
    raise exception 'the proposal does not match the quote' using errcode = '23514';
  end if;
  -- Earlier versions of this quote stop being acceptable.
  update public.proposals set status = 'withdrawn'
  where status = 'sent' and quote_id in (select id from public.quotes where group_id = q.group_id and id <> q.id);
  update public.quotes set status = 'superseded' where group_id = q.group_id and id <> q.id and status = 'sent';
  insert into public.proposals (id, company_id, quote_id, lead_id, token_hash, pin_hash, snapshot, snapshot_hash, expires_at)
  values (v_id, q.company_id, q.id, q.lead_id, encode(extensions.digest(v_token, 'sha256'), 'hex'),
    case when p_pin is null then null else encode(extensions.digest(v_id::text || ':' || p_pin, 'sha256'), 'hex') end,
    p_snapshot, encode(extensions.digest(p_snapshot::text, 'sha256'), 'hex'),
    ((q.valid_until + 1)::timestamp at time zone 'Asia/Manila'));
  update public.quotes set status = 'sent', sent_at = now() where id = q.id;
  perform public.advance_lead(q.lead_id, 'proposal_sent', 'Proposal sent');
  insert into public.lead_events (company_id, lead_id, kind, body, data)
  values (q.company_id, q.lead_id, 'note', 'Proposal sent (quote version ' || q.version || ')', jsonb_build_object('quote_id', q.id));
  return v_token;
end $function$;

CREATE OR REPLACE FUNCTION public.submit_public_lead(p_slug text, p_source lead_source, p_ip_hash text, p jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_company uuid;
  v_phone text := nullif(p ->> 'phone_e164', '');
  v_existing uuid;
begin
  if p_source not in ('landing_page', 'website_embed') then
    raise exception 'source not allowed' using errcode = '22023';
  end if;
  if p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'bad request' using errcode = '22023';
  end if;
  select c.id into v_company from public.companies c
  where c.slug = p_slug
    and case p_source
      when 'landing_page' then exists (select 1 from public.landing_pages l where l.company_id = c.id and l.published)
      else exists (select 1 from public.widget_settings w where w.company_id = c.id and w.enabled)
    end;
  if v_company is null then
    raise exception 'company not found' using errcode = 'P0002';
  end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then
    raise exception 'consent required' using errcode = '22023';
  end if;
  if (select count(*) from public.public_submissions where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too many submissions' using errcode = '54000';
  end if;
  -- The address hash comes from our web server, but anyone can call this function with a made-up one.
  if (select count(*) from public.public_submissions where company_id = v_company and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'too many submissions' using errcode = '54000';
  end if;
  insert into public.public_submissions (ip_hash, company_id) values (p_ip_hash, v_company);

  if v_phone is not null then
    select id into v_existing from public.leads
    where company_id = v_company and phone_e164 = v_phone and created_at > now() - interval '24 hours'
    order by created_at desc limit 1;
  end if;
  if v_existing is not null then
    insert into public.lead_events (company_id, lead_id, kind, body)
    values (v_company, v_existing, 'note', 'Sent the form again from ' || case p_source when 'landing_page' then 'the landing page' else 'the website widget' end || '.');
    return 'duplicate';
  end if;

  insert into public.leads (company_id, full_name, phone_e164, email, city, monthly_bill_centavos, source, utm, consent_at, stage)
  values (
    v_company,
    p ->> 'full_name',
    v_phone,
    nullif(p ->> 'email', ''),
    nullif(p ->> 'city', ''),
    nullif(p ->> 'monthly_bill_centavos', '')::bigint,
    p_source,
    coalesce(p -> 'utm', '{}'::jsonb),
    now(),
    'new'
  );
  return 'created';
end $function$;

-- A wrong PIN raised an error here, which also undid the count of wrong tries, so guesses had no limit.
-- Now it returns null and the try is counted, as when viewing the proposal.
create or replace function public.accept_proposal(p_token text, p_pin text, p_option integer, p_name text, p_terms boolean, p_ip text, p_user_agent text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals := public.proposal_by_token(p_token);
begin
  if p.id is null then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if not public.proposal_pin_ok(p, p_pin) then return null; end if;
  return public.accept_proposal_core(p.id, p_option, p_name, p_terms, p_ip, p_user_agent);
end $$;

-- The same PayMongo payment reported by two events is one payment, not "paid twice" (shop charges already do this).
create or replace function public.record_payment(p_event text, p_booking uuid, p_amount bigint, p_payment text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  b public.service_bookings;
begin
  insert into public.payment_events (event_id) values (p_event) on conflict do nothing;
  if not found then return 'duplicate'; end if;
  select * into b from public.service_bookings where id = p_booking for update;
  if b.id is null then return 'unknown_booking'; end if;
  if nullif(p_payment, '') is not null and exists (select 1 from public.payments where provider_payment_id = p_payment) then return 'duplicate'; end if;
  insert into public.payments (booking_id, event_id, provider_payment_id, amount_centavos)
  values (b.id, p_event, p_payment, p_amount);
  if b.status = 'pending_payment' and p_amount = b.price_centavos then
    update public.service_bookings set status = 'broadcasted', paid_at = now(), broadcast_at = now() where id = b.id;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (b.id, b.status, 'broadcasted', 'payment', 'Paid; sent to technicians within 20 km');
    return 'recorded';
  end if;
  -- Paid twice, paid after the window closed, or a different amount: money goes back.
  insert into public.refunds (booking_id, amount_centavos, reason)
  values (b.id, p_amount, case when p_amount <> coalesce(b.price_centavos, -1) then 'amount does not match the booking'
    when b.status = 'payment_expired' then 'paid after the payment window closed' else 'paid twice' end);
  return case when p_amount <> coalesce(b.price_centavos, -1) then 'amount_mismatch' else 'refund_due' end;
end $$;
