-- VServe Solar update: see and pick a technician. Paste all of it into the Supabase SQL editor and tap Run.
-- It deletes no data.
begin;
-- See and pick a technician (owner, 2026-12-24). Homeowners and solar companies choose a person; the
-- technician says yes (and gives a price when there is no fixed one) before anyone pays.
--   requested -> (technician) pending_payment -> (paid) accepted -> ... as before
--   requested -> (no, or no answer in 24 hours) pick_again -> someone else, everyone nearby, or close.
-- Cleaning keeps VServe's prices. Work priced by the technician, and every job a company hires, carries
-- service.fee_pct (5%), taken from what the technician gets, like shop sales.

insert into public.settings (key, value, description) values
  ('service.fee_pct', '5', 'VServe fee, %, on work priced by the technician and on every job hired by a company. Taken from the technician''s share.'),
  ('service.request_hours', '24', 'Hours a picked technician has to answer.'),
  ('service.pay_hours', '24', 'Hours to pay after a picked technician says yes.')
on conflict (key) do nothing;
create or replace function public.service_setting(p_key text) returns numeric
language sql stable security definer set search_path = '' as $$ select (value #>> '{}')::numeric from public.settings where key = p_key $$;
revoke execute on function public.service_setting(text) from public, anon, authenticated;

alter table public.technicians
  add column listed boolean not null default false,
  add column bio text check (length(bio) <= 500),
  add column work text[] not null default '{}' check (work <@ array['cleaning', 'inspection', 'diagnostics', 'repair', 'crew']),
  add column day_rate_centavos bigint check (day_rate_centavos between 10000 and 10000000);

alter table public.service_bookings
  add column company_id uuid references public.companies (id) on delete cascade,
  add column requested_technician_id uuid references public.technicians (id) on delete set null,
  add column requested_at timestamptz,
  add column work_days integer not null default 1 check (work_days between 1 and 60);
create index service_bookings_requested_idx on public.service_bookings (requested_technician_id) where requested_technician_id is not null;
create index service_bookings_company_idx on public.service_bookings (company_id) where company_id is not null;
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.service_bookings'::regclass and contype = 'c'
    and (pg_get_constraintdef(oid) ~ 'quote_requested' or pg_get_constraintdef(oid) ~ 'diagnostics') loop
    execute format('alter table public.service_bookings drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.service_bookings
  add constraint service_bookings_service_check check (service in ('cleaning', 'inspection', 'diagnostics', 'repair', 'crew')),
  add constraint service_bookings_status_check check (status in ('quote_requested', 'requested', 'pick_again', 'pending_payment', 'payment_expired',
    'broadcasted', 'no_technician', 'accepted', 'en_route', 'in_progress', 'awaiting_approval', 'completed', 'cancelled', 'disputed')),
  -- 'cancelled' was missing: a request could not be cancelled before it had a price.
  add constraint service_bookings_price_check check (status in ('quote_requested', 'requested', 'pick_again', 'cancelled')
    or (price_centavos is not null and tech_centavos is not null)),
  add constraint service_bookings_company_work check (company_id is not null or service not in ('repair', 'crew'));

-- Who is the customer of a booking: the person who booked, or the hiring company's owner and admins.
create or replace function public.books_as_customer(b public.service_bookings) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when b.company_id is null then b.customer_id = auth.uid()
    else public.has_role(b.company_id, array['owner', 'admin']::public.member_role[]) end;
$$;
revoke execute on function public.books_as_customer(public.service_bookings) from public, anon;
grant execute on function public.books_as_customer(public.service_bookings) to authenticated;
drop policy service_bookings_select on public.service_bookings;
create policy service_bookings_select on public.service_bookings for select to authenticated
  using (public.books_as_customer(service_bookings) or public.is_admin()
    or (technician_id is not null and public.acts_for_technician(technician_id)));

create or replace function public.notify_technician(p_tech uuid, p_kind text, p_subject text, p_body text, p_link text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.technicians;
begin
  select * into t from public.technicians where id = p_tech;
  if t.profile_id is not null then perform public.notify_profile(t.profile_id, p_kind, p_subject, p_body, p_link);
  elsif t.company_id is not null then
    perform public.notify_company(t.company_id, array['owner', 'admin', 'installer']::public.member_role[], p_kind, p_subject, p_body, p_link);
  end if;
end $$;
create or replace function public.notify_booker(p_booking uuid, p_kind text, p_subject text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.service_bookings;
begin
  select * into b from public.service_bookings where id = p_booking;
  if b.company_id is null then perform public.notify_profile(b.customer_id, p_kind, p_subject, p_body, '/me/bookings/' || b.id);
  else perform public.notify_company(b.company_id, array['owner', 'admin']::public.member_role[], p_kind, p_subject, p_body, '/me/bookings/' || b.id);
  end if;
end $$;
revoke execute on function public.notify_technician(uuid, text, text, text, text), public.notify_booker(uuid, text, text, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_see_booking(p_booking uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.service_bookings b where b.id = p_booking and (
    public.books_as_customer(b) or public.is_admin()
    or (b.technician_id is not null and public.acts_for_technician(b.technician_id))));
$function$;
CREATE OR REPLACE FUNCTION public.transition_booking(p_booking uuid, p_to text, p_note text DEFAULT NULL::text, p_dispute_kind text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  b public.service_bookings;
  t public.technicians;
  v_role text;
  v_refund bigint := null;
begin
  select * into b from public.service_bookings where id = p_booking for update;
  if b.id is null then raise exception 'booking not found' using errcode = 'P0002'; end if;

  if p_to = 'accepted' then
    t := public.my_technician();
    if t.id is null or t.status <> 'approved' then raise exception 'only approved technicians can accept jobs' using errcode = '42501'; end if;
    if t.licence_expiry is null or t.licence_expiry < (now() at time zone 'Asia/Manila')::date then
      raise exception 'your licence has expired' using errcode = '42501';
    end if;
    if b.status <> 'broadcasted' then raise exception 'this job was taken or is no longer open' using errcode = '55000'; end if;
    if b.customer_id = auth.uid() or public.books_as_customer(b) or t.company_id = b.company_id then raise exception 'you cannot take your own booking' using errcode = '42501'; end if;
    if not extensions.st_dwithin(b.location, t.base_location, b.radius_km * 1000) then
      raise exception 'this job is outside your area' using errcode = '42501';
    end if;
    update public.service_bookings set status = 'accepted', technician_id = t.id, accepted_at = now() where id = b.id;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (b.id, b.status, 'accepted', 'technician', t.display_name);
    return 'accepted';
  end if;

  v_role := case
    when public.books_as_customer(b) then 'customer'
    when b.technician_id is not null and public.acts_for_technician(b.technician_id) then 'technician'
    when public.is_admin() then 'admin'
    else null end;
  if v_role is null then raise exception 'booking not found' using errcode = 'P0002'; end if;

  if v_role = 'customer' and b.status in ('pending_payment', 'quote_requested', 'requested', 'pick_again') and p_to = 'cancelled' then
    null;
  elsif v_role = 'customer' and b.status = 'broadcasted' and p_to = 'cancelled' then
    v_refund := b.price_centavos; -- full refund before a technician accepts
  elsif v_role = 'customer' and b.status in ('accepted', 'en_route') and p_to = 'disputed' and p_dispute_kind = 'cancel_after_accept' then
    null; -- after acceptance an admin decides the refund
  elsif v_role = 'customer' and b.status = 'awaiting_approval' and p_to = 'completed' then
    null;
  elsif v_role = 'customer' and b.status in ('accepted', 'en_route', 'in_progress', 'awaiting_approval') and p_to = 'disputed'
    and p_dispute_kind in ('no_show', 'issue') then
    null;
  elsif v_role = 'technician' and b.status = 'accepted' and p_to = 'en_route' then
    null;
  elsif v_role = 'technician' and b.status = 'en_route' and p_to = 'in_progress' then
    if (select count(*) from public.booking_photos where booking_id = b.id and kind = 'before') < 2 then
      raise exception 'take at least 2 before photos' using errcode = '23514';
    end if;
  elsif v_role = 'technician' and b.status = 'in_progress' and p_to = 'awaiting_approval' then
    if (select count(*) from public.booking_photos where booking_id = b.id and kind = 'after') < 2 then
      raise exception 'take at least 2 after photos' using errcode = '23514';
    end if;
    if not coalesce((b.checklist ->> 'complete')::boolean, false) then
      raise exception 'finish the checklist' using errcode = '23514';
    end if;
  elsif v_role = 'technician' and b.status in ('accepted', 'en_route', 'in_progress') and p_to = 'disputed'
    and p_dispute_kind in ('unable_to_perform', 'unsafe_roof', 'system_bigger') then
    null;
  else
    raise exception 'that change is not allowed now' using errcode = '55000';
  end if;

  update public.service_bookings set status = p_to,
    awaiting_since = case when p_to = 'awaiting_approval' then now() else awaiting_since end,
    completed_at = case when p_to = 'completed' then now() else completed_at end
  where id = b.id;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
  values (b.id, b.status, p_to, v_role, left(p_note, 1000));
  if p_to = 'disputed' then
    insert into public.booking_disputes (booking_id, opened_by_role, kind, body)
    values (b.id, v_role, p_dispute_kind, left(p_note, 1000));
  end if;
  if p_to = 'completed' then
    insert into public.payouts (booking_id, technician_id, amount_centavos) values (b.id, b.technician_id, b.tech_centavos);
  end if;
  if v_refund is not null and b.paid_at is not null then
    insert into public.refunds (booking_id, amount_centavos, reason) values (b.id, v_refund, 'cancelled before a technician accepted');
  end if;
  return p_to;
end $function$;
CREATE OR REPLACE FUNCTION public.reschedule_booking(p_booking uuid, p_date date, p_window text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  b public.service_bookings;
begin
  select * into b from public.service_bookings where id = p_booking for update;
  if b.id is null or not (public.books_as_customer(b) or (b.technician_id is not null and public.acts_for_technician(b.technician_id))) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status not in ('broadcasted', 'accepted') then raise exception 'too late to reschedule' using errcode = '55000'; end if;
  if b.reschedules >= 1 then raise exception 'one free reschedule only; contact VServe' using errcode = '55000'; end if;
  if p_date < (now() at time zone 'Asia/Manila')::date + 1 or p_date > (now() at time zone 'Asia/Manila')::date + 60
    or p_window not in ('morning', 'afternoon') then
    raise exception 'choose a date from tomorrow to 60 days ahead' using errcode = '23514';
  end if;
  update public.service_bookings set visit_date = p_date, visit_window = p_window, reschedules = reschedules + 1 where id = b.id;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
  values (b.id, b.status, b.status, case when public.books_as_customer(b) then 'customer' else 'technician' end,
    'Rescheduled to ' || p_date || ' ' || p_window);
end $function$;
CREATE OR REPLACE FUNCTION public.can_read_service_file(p_name text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  parts text[] := string_to_array(p_name, '/');
  b public.service_bookings;
begin
  if public.is_admin() then return true; end if;
  if parts[1] = 'technicians' then
    return parts[2] = auth.uid()::text
      or (parts[2] ~ '^[0-9a-f-]{36}$' and public.has_role(parts[2]::uuid, array['owner', 'admin']::public.member_role[]));
  end if;
  if parts[1] = 'uploads' then
    if parts[2] = auth.uid()::text then return true; end if;
    select * into b from public.service_bookings where roof_photo_path = p_name limit 1;
    if b.id is null then return false; end if;
    if b.technician_id is not null and public.acts_for_technician(b.technician_id) then return true; end if;
    if b.requested_technician_id is not null and b.status in ('requested', 'pending_payment') and public.acts_for_technician(b.requested_technician_id) then return true; end if;
    if public.books_as_customer(b) then return true; end if;
    return b.status = 'broadcasted' and exists (select 1 from public.open_jobs() j where j.id = b.id);
  end if;
  if parts[1] = 'bookings' then
    select * into b from public.service_bookings where id::text = parts[2];
    if b.id is null then return false; end if;
    if public.books_as_customer(b) then return true; end if;
    if b.technician_id is not null and public.acts_for_technician(b.technician_id) then return true; end if;
    return false;
  end if;
  return false;
end $function$;
CREATE OR REPLACE FUNCTION public.open_jobs()
 RETURNS TABLE(id uuid, service text, barangay text, city text, declared_kwp numeric, visit_date date, visit_window text, roof_photo_path text, payout_centavos bigint, distance_km numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t public.technicians := public.my_technician();
begin
  if t.id is null or t.status <> 'approved' then return; end if;
  return query
    select b.id, b.service, b.barangay, b.city, b.declared_kwp, b.visit_date, b.visit_window, b.roof_photo_path,
      b.tech_centavos, round((extensions.st_distance(b.location, t.base_location) / 1000)::numeric, 1)
    from public.service_bookings b
    where b.status = 'broadcasted' and b.customer_id <> auth.uid() and not public.books_as_customer(b) and (t.company_id is null or b.company_id is distinct from t.company_id)
      and extensions.st_dwithin(b.location, t.base_location, b.radius_km * 1000)
    order by b.visit_date, b.broadcast_at;
end $function$;
CREATE OR REPLACE FUNCTION public.link_ticket_booking(p_ticket uuid, p_booking uuid, p_share boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t public.service_tickets;
begin
  select * into t from public.service_tickets where id = p_ticket for update;
  perform public.own_record(t.record_id);
  if t.status <> 'open' or t.routed_to = 'technicians' then raise exception 'this request is already with someone' using errcode = '55000'; end if;
  if not exists (select 1 from public.service_bookings where id = p_booking and customer_id = auth.uid()
    and status in ('quote_requested', 'pending_payment', 'requested')) then raise exception 'booking not found' using errcode = 'P0002'; end if;
  update public.service_tickets set routed_to = 'technicians', company_id = null, booking_id = p_booking, share_with_technician = coalesce(p_share, false), respond_by = null where id = t.id;
  insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'owner', 'routed', 'Sent to verified technicians');
end $function$;
CREATE OR REPLACE FUNCTION public.record_payment(p_event text, p_booking uuid, p_amount bigint, p_payment text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if b.status = 'pending_payment' and p_amount = b.price_centavos and b.requested_technician_id is not null then
    -- The picked technician already said yes, so the job is theirs, unless VServe suspended them meanwhile.
    if exists (select 1 from public.technicians where id = b.requested_technician_id and status = 'approved') then
      update public.service_bookings set status = 'accepted', technician_id = b.requested_technician_id, accepted_at = now(), paid_at = now() where id = b.id;
      insert into public.booking_history (booking_id, from_status, to_status, actor_role, note) values (b.id, b.status, 'accepted', 'payment', 'Paid');
      perform public.notify_technician(b.requested_technician_id, 'job_paid', 'Your job is paid and confirmed',
        'The customer paid. See the address and phone number in your job.', '/technicians/jobs/' || b.id);
      return 'recorded';
    end if;
    insert into public.refunds (booking_id, amount_centavos, reason) values (b.id, p_amount, 'the technician is no longer available');
    update public.service_bookings set status = 'pick_again', requested_technician_id = null, requested_at = null, payment_due_at = null where id = b.id;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note) values (b.id, b.status, 'pick_again', 'system', 'The technician is no longer available; full refund');
    return 'refund_due';
  end if;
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
end $function$;
CREATE OR REPLACE FUNCTION public.set_checkout_session(p_booking uuid, p_session text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.service_bookings set checkout_session_id = p_session
  where id = p_booking and public.books_as_customer(service_bookings) and status = 'pending_payment';
  if not found then raise exception 'booking not payable' using errcode = '55000'; end if;
end $function$;
CREATE OR REPLACE FUNCTION public.bookings_tick()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
begin
  for r in select * from public.service_bookings where status = 'pending_payment' and payment_due_at < now() for update loop
    update public.service_bookings set status = 'payment_expired' where id = r.id;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (r.id, r.status, 'payment_expired', 'system', 'Not paid in time');
    n := n + 1;
  end loop;
  for r in select x.*, t.display_name from public.service_bookings x left join public.technicians t on t.id = x.requested_technician_id
    where x.status = 'requested' and x.requested_at < now() - make_interval(hours => public.service_setting('service.request_hours')::integer) for update of x loop
    update public.service_bookings set status = 'pick_again', requested_technician_id = null, requested_at = null where id = r.id;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (r.id, r.status, 'pick_again', 'system', coalesce(r.display_name, 'The technician') || ' did not answer in time');
    perform public.notify_booker(r.id, 'request_unanswered', 'Your technician did not answer', 'You have not paid anything. Pick someone else or close the request.');
    n := n + 1;
  end loop;
  for r in select * from public.service_bookings where status in ('requested', 'pick_again') and visit_date < public.manila_today() for update loop
    update public.service_bookings set status = 'cancelled' where id = r.id;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note) values (r.id, r.status, 'cancelled', 'system', 'The visit date passed');
    n := n + 1;
  end loop;
  update public.service_bookings set radius_km = 40
  where status = 'broadcasted' and radius_km = 20 and broadcast_at < now() - interval '12 hours';
  for r in select * from public.service_bookings where status = 'broadcasted' and broadcast_at < now() - interval '24 hours' for update loop
    update public.service_bookings set status = 'no_technician' where id = r.id;
    insert into public.refunds (booking_id, amount_centavos, reason) values (r.id, r.price_centavos, 'no technician within 24 hours');
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (r.id, r.status, 'no_technician', 'system', 'No technician accepted within 24 hours; full refund');
    n := n + 1;
  end loop;
  for r in select * from public.service_bookings where status = 'awaiting_approval' and awaiting_since < now() - interval '48 hours' for update loop
    update public.service_bookings set status = 'completed', completed_at = now() where id = r.id;
    insert into public.payouts (booking_id, technician_id, amount_centavos) values (r.id, r.technician_id, r.tech_centavos)
    on conflict (booking_id) do nothing;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (r.id, r.status, 'completed', 'system', 'Approved automatically after 48 hours');
    n := n + 1;
  end loop;
  update public.technicians set status = 'suspended', status_reason = 'licence expired'
  where status = 'approved' and licence_expiry < (now() at time zone 'Asia/Manila')::date;
  return n;
end $function$;

-- ---------------------------------------------------------------- the technician's public profile
-- Off until the technician turns it on. No review needed, so contact details are kept out here.
create or replace function public.save_technician_listing(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.technicians := public.my_technician();
  v_bio text := nullif(trim(coalesce(p ->> 'bio', '')), '');
  v_work text[] := array(select jsonb_array_elements_text(coalesce(p -> 'work', '[]')));
begin
  if t.id is null then raise exception 'apply as a technician first' using errcode = 'P0002'; end if;
  if t.kind = 'company' and not public.has_role(t.company_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the company owner or an admin can change this' using errcode = '42501';
  end if;
  if coalesce((p ->> 'listed')::boolean, false) and cardinality(v_work) = 0 then raise exception 'choose the work you do' using errcode = '23514'; end if;
  if v_bio ~ '([0-9][ ().+-]?){7,}' or v_bio ~* '(https?:|www\.|@)' then
    raise exception 'leave phone numbers, emails and links out' using errcode = '23514';
  end if;
  update public.technicians set listed = coalesce((p ->> 'listed')::boolean, false), bio = v_bio, work = v_work,
    day_rate_centavos = nullif(p ->> 'day_rate_centavos', '')::bigint where id = t.id;
end $$;

-- Everyone may read this. Never the phone, licence number, documents or exact place. Distance is given only
-- for the caller's own booking, from a point rounded to about 5 km.
-- Order (published on the page): nearest first when the place is known, then finished jobs, then name.
create or replace function public.technician_directory(p_service text default null, p_city text default null, p_booking uuid default null, p_id uuid default null)
returns table (id uuid, kind text, display_name text, base_city text, licence_type text, bio text, work text[], day_rate_centavos bigint,
  jobs_done integer, company_slug text, distance_km integer)
language sql stable security definer set search_path = '' as $$
  with b as (select x.location from public.service_bookings x where x.id = p_booking and public.books_as_customer(x)),
  l as (
    select t.*, (select count(*)::integer from public.service_bookings s where s.technician_id = t.id and s.status = 'completed') done,
      (select round(extensions.st_distance(b.location, extensions.st_snaptogrid(t.base_location::extensions.geometry, 0.05)::extensions.geography) / 1000)::integer from b) km
    from public.technicians t
    where t.status = 'approved' and t.listed and t.licence_expiry >= public.manila_today()
      and (p_id is null or t.id = p_id) and (p_service is null or p_service = any (t.work))
      and (nullif(trim(p_city), '') is null or position(lower(trim(p_city)) in lower(coalesce(t.base_city, ''))) > 0)
  )
  select l.id, l.kind, l.display_name, l.base_city, l.licence_type, l.bio, l.work, l.day_rate_centavos, l.done,
    (select c.slug from public.companies c where c.id = l.company_id and c.verification_level <> 'unverified'), l.km
  from l order by l.km nulls last, l.done desc, l.display_name limit 100;
$$;

-- ---------------------------------------------------------------- asking a technician
-- Raises when this technician cannot be asked for this work by the caller.
create or replace function public.check_pick(p_tech uuid, p_service text, p_company uuid) returns public.technicians
language plpgsql stable security definer set search_path = '' as $$
declare t public.technicians;
begin
  select * into t from public.technicians where id = p_tech;
  if t.id is null or t.status <> 'approved' or not t.listed or t.licence_expiry < public.manila_today() then
    raise exception 'this technician is not taking requests' using errcode = '55000';
  end if;
  if not p_service = any (t.work) then raise exception 'this technician does not do that work' using errcode = '23514'; end if;
  if public.acts_for_technician(t.id) or t.company_id = p_company then raise exception 'you cannot take your own booking' using errcode = '42501'; end if;
  return t;
end $$;
revoke execute on function public.check_pick(uuid, text, uuid) from public, anon, authenticated;

-- What the technician gets from a price. Homeowner cleaning keeps the published split.
create or replace function public.tech_share(p_price bigint) returns bigint
language sql stable security definer set search_path = '' as $$ select p_price - round(p_price * public.service_setting('service.fee_pct') / 100)::bigint $$;
revoke execute on function public.tech_share(bigint) from public, anon, authenticated;

create or replace function public.create_booking(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_service text := p ->> 'service';
  v_kwp numeric := (p ->> 'declared_kwp')::numeric;
  v_lat double precision := (p ->> 'lat')::double precision;
  v_lng double precision := (p ->> 'lng')::double precision;
  v_date date := (p ->> 'visit_date')::date;
  v_company uuid := nullif(p ->> 'company_id', '')::uuid;
  v_tech uuid := nullif(p ->> 'technician_id', '')::uuid;
  v_price record;
  v_status text;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if v_service is null or v_service not in ('cleaning', 'inspection', 'diagnostics', 'repair', 'crew') then raise exception 'bad service' using errcode = '22023'; end if;
  if v_company is not null and not public.has_role(v_company, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the company owner or an admin can hire' using errcode = '42501';
  end if;
  if v_service in ('repair', 'crew') and v_company is null then raise exception 'bad service' using errcode = '22023'; end if;
  if v_service in ('repair', 'crew') and v_tech is null then raise exception 'pick a technician first' using errcode = '23514'; end if;
  if v_tech is not null then perform public.check_pick(v_tech, v_service, v_company); end if;
  if not (v_lat between 4 and 22 and v_lng between 116 and 127) then
    raise exception 'location must be in the Philippines' using errcode = '23514';
  end if;
  if v_date < (now() at time zone 'Asia/Manila')::date + 1 or v_date > (now() at time zone 'Asia/Manila')::date + 60 then
    raise exception 'choose a date from tomorrow to 60 days ahead' using errcode = '23514';
  end if;
  if nullif(p ->> 'roof_photo_path', '') is not null and p ->> 'roof_photo_path' not like 'uploads/' || auth.uid() || '/%' then
    raise exception 'bad photo' using errcode = '22023';
  end if;
  select * into v_price from public.service_price(v_service, v_kwp);
  v_status := case when v_tech is not null then 'requested' when v_price.version is null then 'quote_requested' else 'pending_payment' end;
  insert into public.service_bookings (service, status, declared_kwp, address, barangay, city, province, location,
    visit_date, visit_window, contact_phone, notes, roof_photo_path, price_version, price_centavos, tech_centavos, payment_due_at,
    company_id, requested_technician_id, requested_at, work_days)
  values (v_service, v_status, v_kwp,
    trim(p ->> 'address'), nullif(trim(p ->> 'barangay'), ''), trim(p ->> 'city'), nullif(trim(p ->> 'province'), ''),
    extensions.st_setsrid(extensions.st_makepoint(v_lng, v_lat), 4326)::extensions.geography,
    v_date, p ->> 'visit_window', p ->> 'contact_phone', nullif(trim(p ->> 'notes'), ''), nullif(p ->> 'roof_photo_path', ''),
    v_price.version, v_price.price_centavos, case when v_company is null then v_price.tech_centavos else public.tech_share(v_price.price_centavos) end,
    case when v_status = 'pending_payment' then now() + interval '60 minutes' end,
    v_company, v_tech, case when v_tech is not null then now() end, case when v_service = 'crew' then coalesce((p ->> 'work_days')::integer, 1) else 1 end)
  returning id into v_id;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role) values (v_id, null, v_status, 'customer');
  if v_tech is not null then
    perform public.notify_technician(v_tech, 'job_request', 'A customer picked you for a job in ' || trim(p ->> 'city'),
      'Answer within ' || public.service_setting('service.request_hours')::integer || ' hours, or they pick someone else.', '/technicians/jobs');
  end if;
  return v_id;
end $$;

-- What a picked technician sees before the job is paid: no address, phone or customer name.
create or replace function public.technician_requests()
returns table (id uuid, status text, service text, barangay text, city text, declared_kwp numeric, visit_date date, visit_window text, work_days integer, notes text,
  roof_photo_path text, hired_by text, price_centavos bigint, tech_centavos bigint, answer_by timestamptz, distance_km numeric, day_rate_centavos bigint, fee_pct numeric)
language plpgsql stable security definer set search_path = '' as $$
declare t public.technicians := public.my_technician();
begin
  if t.id is null then return; end if;
  return query select b.id, b.status, b.service, b.barangay, b.city, b.declared_kwp, b.visit_date, b.visit_window, b.work_days, b.notes, b.roof_photo_path,
      (select public.company_display_name(b.company_id) where b.company_id is not null), b.price_centavos, b.tech_centavos,
      case when b.status = 'requested' then b.requested_at + make_interval(hours => public.service_setting('service.request_hours')::integer) else b.payment_due_at end,
      round((extensions.st_distance(b.location, t.base_location) / 1000)::numeric, 0), t.day_rate_centavos, public.service_setting('service.fee_pct')
    from public.service_bookings b
    where b.requested_technician_id = t.id and b.status in ('requested', 'pending_payment') order by b.requested_at;
end $$;

-- Yes (with a price when the service has no fixed one) or no.
create or replace function public.answer_request(p_booking uuid, p_accept boolean, p_price bigint, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.service_bookings;
  t public.technicians;
  v_fixed boolean;
  v_price bigint;
begin
  select * into b from public.service_bookings where id = p_booking for update;
  if b.id is null or b.requested_technician_id is null or not public.acts_for_technician(b.requested_technician_id) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status <> 'requested' then raise exception 'that change is not allowed now' using errcode = '55000'; end if;
  select * into t from public.technicians where id = b.requested_technician_id;
  if p_accept is not true then
    update public.service_bookings set status = 'pick_again', requested_technician_id = null, requested_at = null where id = b.id;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (b.id, b.status, 'pick_again', 'technician', t.display_name || ' cannot take it' || coalesce(': ' || nullif(left(trim(p_note), 300), ''), ''));
    perform public.notify_booker(b.id, 'request_declined', t.display_name || ' cannot take your job', 'You have not paid anything. Pick someone else or close the request.');
    return;
  end if;
  if t.status <> 'approved' then raise exception 'only approved technicians can accept jobs' using errcode = '42501'; end if;
  if t.licence_expiry is null or t.licence_expiry < public.manila_today() then raise exception 'your licence has expired' using errcode = '42501'; end if;
  v_fixed := b.price_centavos is not null;
  v_price := coalesce(b.price_centavos, p_price);
  if v_price is null or v_price not between 10000 and 1000000000 then raise exception 'enter your price' using errcode = '23514'; end if;
  update public.service_bookings set status = 'pending_payment', price_centavos = v_price,
    tech_centavos = case when v_fixed then b.tech_centavos else public.tech_share(v_price) end,
    payment_due_at = now() + make_interval(hours => public.service_setting('service.pay_hours')::integer) where id = b.id;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
  values (b.id, b.status, 'pending_payment', 'technician', t.display_name || ' said yes' || coalesce(': ' || nullif(left(trim(p_note), 300), ''), ''));
  perform public.notify_booker(b.id, 'request_accepted', t.display_name || ' can do your job', 'See the price and pay to confirm it.');
end $$;

-- The customer chooses again: another technician, or (p_technician null) everyone nearby.
create or replace function public.pick_technician(p_booking uuid, p_technician uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.service_bookings;
  t public.technicians;
  v_price record;
  v_to text;
begin
  select * into b from public.service_bookings where id = p_booking for update;
  if b.id is null or not public.books_as_customer(b) then raise exception 'booking not found' using errcode = 'P0002'; end if;
  if not (b.status = 'pick_again' or (b.status = 'pending_payment' and b.requested_technician_id is not null)) then
    raise exception 'that change is not allowed now' using errcode = '55000';
  end if;
  if b.visit_date <= public.manila_today() then raise exception 'the visit date is too close; book again with a new date' using errcode = '55000'; end if;
  if p_technician is not null then t := public.check_pick(p_technician, b.service, b.company_id); end if;
  if p_technician is null and b.service in ('repair', 'crew') then raise exception 'pick a technician first' using errcode = '23514'; end if;
  select * into v_price from public.service_price(b.service, b.declared_kwp);
  v_to := case when p_technician is not null then 'requested' when v_price.version is null then 'quote_requested' else 'pending_payment' end;
  update public.service_bookings set status = v_to, requested_technician_id = p_technician, requested_at = case when p_technician is not null then now() end,
    price_version = v_price.version, price_centavos = v_price.price_centavos,
    tech_centavos = case when b.company_id is null then v_price.tech_centavos else public.tech_share(v_price.price_centavos) end,
    payment_due_at = case when v_to = 'pending_payment' then now() + interval '60 minutes' end
  where id = b.id;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
  values (b.id, b.status, v_to, 'customer', case when p_technician is null then 'Open to everyone nearby' else 'Asked ' || t.display_name end);
  if p_technician is not null then
    perform public.notify_technician(p_technician, 'job_request', 'A customer picked you for a job in ' || b.city,
      'Answer within ' || public.service_setting('service.request_hours')::integer || ' hours, or they pick someone else.', '/technicians/jobs');
  end if;
end $$;

-- Who the customer picked, before the job is confirmed (name only).
create or replace function public.booking_pick(p_booking uuid) returns table (technician_id uuid, display_name text)
language sql stable security definer set search_path = '' as $$
  select t.id, t.display_name from public.service_bookings b join public.technicians t on t.id = b.requested_technician_id
  where b.id = p_booking and (public.books_as_customer(b) or public.is_admin());
$$;

do $$
declare f text;
begin
  foreach f in array array['save_technician_listing(jsonb)', 'technician_requests()', 'answer_request(uuid, boolean, bigint, text)', 'pick_technician(uuid, uuid)', 'booking_pick(uuid)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  revoke execute on function public.technician_directory(text, text, uuid, uuid) from public;
  grant execute on function public.technician_directory(text, text, uuid, uuid) to anon, authenticated;
end $$;

commit;

-- Sample technicians and service bookings (run seed.sql and workspace.sql first). Safe to run again.
-- No payments, refunds or payouts are made, so nothing shows up as money to send. Open jobs carry a
-- date 60 days ahead, so the "no technician in 24 hours" refund does not start.
begin;
-- Sample people. Banned, so nobody can sign in as them, and with no notice address, so nothing is emailed.
insert into auth.users (id, email, created_at) values
  ('de000000-0000-4000-8000-000000000001', 'demo-customer@example.com', now()),
  ('de000000-0000-4000-8000-000000000002', 'demo-tony@example.com', now()),
  ('de000000-0000-4000-8000-000000000003', 'demo-liza@example.com', now()),
  ('de000000-0000-4000-8000-000000000004', 'demo-rey@example.com', now())
on conflict (id) do nothing;
do $u$ begin
  -- Columns only the real Supabase has (the local test copy does not).
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
    execute $q$update auth.users set instance_id = '00000000-0000-0000-0000-000000000000', aud = 'authenticated', role = 'authenticated', banned_until = '2100-01-01',
      confirmation_token = '', recovery_token = '', email_change_token_new = '', email_change = '', raw_app_meta_data = '{"provider": "email", "providers": ["email"]}',
      raw_user_meta_data = '{}', updated_at = now() where id::text like 'de000000-0000-4000-8000-%'$q$;
  end if;
end $u$;
update public.profiles p set email = null, full_name = v.name
from (values (1, 'Demo Customer'), (2, 'Tony Dela Cruz (Demo)'), (3, 'Liza Aquino (Demo)'), (4, 'Rey Bautista (Demo)')) v(n, name)
where p.id = ('de000000-0000-4000-8000-00000000000' || v.n)::uuid;

insert into public.technicians (kind, profile_id, display_name, phone_e164, licence_type, licence_no, licence_expiry, base_location, base_city, status, reviewed_at)
select 'individual', p.id, p.full_name, '+639000000000', v.licence, 'DEMO-0000', current_date + 365,
  extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography, v.city, v.status, case when v.status = 'approved' then now() end
from (values
  (2, 'TESDA', 'Santa Rosa', 121.11, 14.31, 'approved'),
  (3, 'PRC RME', 'Manila', 120.99, 14.60, 'approved'),
  (4, 'TESDA', 'Calamba', 121.16, 14.21, 'pending_review')
) v(n, licence, city, lng, lat, status) join public.profiles p on p.id = ('de000000-0000-4000-8000-00000000000' || v.n)::uuid
where not exists (select 1 from public.technicians t where t.profile_id = p.id);
insert into public.technicians (kind, company_id, display_name, phone_e164, licence_type, licence_no, licence_expiry, base_location, base_city, status, reviewed_at)
select 'company', c.id, c.legal_name, '+639000000000', 'TESDA', 'DEMO-0000', current_date + 365,
  extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography, v.city, v.status, case when v.status = 'approved' then now() end
from (values
  ('demo-rooftop-solar', 'Cabuyao', 121.12, 14.27, 'approved'),
  ('demo-bright-homes', 'Quezon City', 121.04, 14.65, 'approved'),
  ('demo-visayas-solar', 'Cebu City', 123.90, 10.32, 'pending_review')
) v(slug, city, lng, lat, status) join public.companies c on c.slug = v.slug
where not exists (select 1 from public.technicians t where t.company_id = c.id);

insert into public.service_bookings (customer_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone, notes,
  price_version, price_centavos, tech_centavos, paid_at, broadcast_at, technician_id, accepted_at, completed_at, checklist, created_at)
select case when v.mine then (select id from public.profiles where is_admin order by created_at limit 1) else 'de000000-0000-4000-8000-000000000001' end, v.service, v.status, v.kwp, 'Sample address', v.city,
  extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography, public.manila_today() + v.days, v.part, '+639000000000', 'Sample booking: ' || v.note,
  p.version, p.price_centavos, p.tech_centavos, null, case when v.status = 'broadcasted' then now() + interval '60 days' when p.id is not null then now() - interval '3 days' end,
  t.id, case when t.id is not null then now() - interval '2 days' end, case when v.status = 'completed' then now() - interval '1 day' end, '{}', now() - interval '3 days'
from (values
  ('cleaning', 'broadcasted', 4.0, 'Biñan', 121.08, 14.33, 3, 'morning', null, false, 'open job, try accepting it'),
  ('cleaning', 'broadcasted', 9.0, 'Cabuyao', 121.13, 14.28, 5, 'afternoon', null, false, 'open job, try accepting it'),
  ('cleaning', 'accepted', 5.0, 'Santa Rosa', 121.11, 14.31, 1, 'morning', 'demo-rooftop-solar', false, 'dusty panels beside the road'),
  ('cleaning', 'accepted', 3.0, 'Cabuyao', 121.13, 14.28, 4, 'afternoon', 'demo-rooftop-solar', false, 'bird droppings'),
  ('cleaning', 'completed', 8.0, 'Calamba', 121.16, 14.21, -2, 'morning', 'demo-rooftop-solar', false, 'yearly cleaning'),
  ('cleaning', 'accepted', 5.0, 'Manila', 120.98, 14.60, 2, 'morning', 'liza', true, 'my own panels'),
  ('inspection', 'quote_requested', 12.0, 'Biñan', 121.08, 14.33, 6, 'morning', null, false, 'inverter shows a red light')
) v(service, status, kwp, city, lng, lat, days, part, slug, mine, note)
left join public.companies c on c.slug = v.slug
left join public.technicians t on t.company_id = c.id or (v.slug = 'liza' and t.profile_id = 'de000000-0000-4000-8000-000000000003')
left join lateral (select * from public.service_prices s where s.service = v.service and s.max_kwp >= v.kwp order by s.version desc, s.max_kwp limit 1) p on v.service = 'cleaning'
where not exists (select 1 from public.service_bookings b where b.notes like 'Sample booking:%');

-- Public profiles, so people can see and pick them (needs 20270105000000_pick_technician).
update public.technicians t set listed = true, bio = v.bio, work = v.work::text[], day_rate_centavos = v.rate
from (values
  ('Tony Dela Cruz (Demo)', 'Sample profile. Panel cleaning and small repairs in Laguna. I bring my own water pump and safety gear.', '{cleaning,inspection,repair}', 150000),
  ('Liza Aquino (Demo)', 'Sample profile. Master electrician. I check inverters, wiring and breakers, and explain the problem in plain words.', '{cleaning,inspection,diagnostics,repair}', 250000),
  ('Rey Bautista (Demo)', 'Sample profile. Rail and panel installer for metal roofs.', '{crew,cleaning}', 130000),
  ('Demo Bright Homes Solar', 'Sample profile. A two-person team for cleaning and installation work in Metro Manila.', '{cleaning,crew}', 400000),
  ('Demo Rooftop Solar', 'Sample profile. Installer in Cabuyao. We also take crew work for other companies.', '{cleaning,inspection,diagnostics,crew}', 350000)
) v(name, bio, work, rate) where t.display_name = v.name and t.licence_no = 'DEMO-0000' and not t.listed;

-- Someone picked Demo Rooftop Solar and waits for its answer (asked in the future, so it does not time out).
insert into public.service_bookings (customer_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone, notes, requested_technician_id, requested_at)
select 'de000000-0000-4000-8000-000000000001', 'diagnostics', 'requested', 5.0, 'Sample address', 'Santa Rosa', 'SRID=4326;POINT(121.11 14.31)', public.manila_today() + 14, 'morning', '+639000000000',
  'Sample booking: the inverter shows an error every afternoon. Say yes and give your price.', t.id, now() + interval '13 days'
from public.technicians t join public.companies c on c.id = t.company_id and c.slug = 'demo-rooftop-solar'
where not exists (select 1 from public.service_bookings b where b.requested_technician_id = t.id);
commit;
select (select count(*) from public.technicians) technicians, (select count(*) from public.service_bookings) bookings, (select count(*) from public.payouts) payouts;
