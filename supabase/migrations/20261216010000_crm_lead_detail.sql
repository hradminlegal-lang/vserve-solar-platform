-- Prompt 07 part 2: lead score (server-side), task and message bookkeeping, bill-read limit.
-- Score rules: docs/sales-pipeline.md (qualification score) and decisions 2026-12-16.

-- ---------------------------------------------------------------- qualification score
-- Five checks, each worth crm.score.pointsPerCheck (20): bill data, owner, budget fits the
-- estimate, timeline of 3 months or less, roof suitable.
create or replace function public.lead_score(l public.leads) returns smallint
language sql stable security definer set search_path = '' as $$
  select least(100,
    coalesce((select (s.value #>> '{}')::int from public.settings s where s.key = 'crm.score.pointsPerCheck'), 20) * (
      (case when l.monthly_bill_centavos is not null or l.monthly_kwh is not null then 1 else 0 end)
      + (case when l.occupancy = 'owner' then 1 else 0 end)
      + (case when l.budget_centavos is not null and l.estimate_low_centavos is not null
               and l.budget_centavos >= l.estimate_low_centavos then 1 else 0 end)
      + (case when l.timeline_months is not null and l.timeline_months <= 3 then 1 else 0 end)
      + (case when l.roof_suitable then 1 else 0 end)
    ))::smallint;
$$;
revoke execute on function public.lead_score(public.leads) from public, anon, authenticated;

create or replace function public.set_lead_score() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.score := public.lead_score(new);
  return new;
end $$;
create trigger leads_score before insert or update on public.leads
  for each row execute function public.set_lead_score();
revoke execute on function public.set_lead_score() from public, anon, authenticated;

-- The score is now always set by the trigger, so the insert policy no longer checks it.
drop policy if exists leads_insert on public.leads;
create policy leads_insert on public.leads for insert to authenticated
  with check (public.can_edit_leads(company_id) and stage = 'new' and lost_reason is null);
update public.leads set score = public.lead_score(leads);

-- ---------------------------------------------------------------- tasks: next task date and timeline
create or replace function public.sync_lead_tasks() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_lead uuid := coalesce(new.lead_id, old.lead_id);
begin
  update public.leads
  set next_task_at = (select min(due_at) from public.tasks where lead_id = v_lead and done_at is null)
  where id = v_lead;
  if tg_op = 'UPDATE' and old.done_at is null and new.done_at is not null then
    insert into public.lead_events (company_id, lead_id, kind, body, actor_id)
    values (new.company_id, new.lead_id, 'task', 'Done: ' || new.title, auth.uid());
  end if;
  return null;
end $$;
create trigger tasks_sync after insert or update or delete on public.tasks
  for each row execute function public.sync_lead_tasks();
revoke execute on function public.sync_lead_tasks() from public, anon, authenticated;

-- ---------------------------------------------------------------- messages and files on the timeline
create or replace function public.log_lead_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.lead_events (company_id, lead_id, kind, body, data, actor_id)
  values (new.company_id, new.lead_id, 'message', left(new.body, 280),
    jsonb_build_object('channel', new.channel, 'direction', new.direction, 'status', new.status, 'message_id', new.id), new.created_by);
  return null;
end $$;
create trigger messages_timeline after insert on public.messages
  for each row execute function public.log_lead_message();
revoke execute on function public.log_lead_message() from public, anon, authenticated;

create or replace function public.log_lead_file() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.lead_id is not null then
    insert into public.lead_events (company_id, lead_id, kind, body, data, actor_id)
    values (new.company_id, new.lead_id, 'file', new.name, jsonb_build_object('file_id', new.id, 'kind', new.kind), new.uploaded_by);
  end if;
  return null;
end $$;
create trigger files_timeline after insert on public.files
  for each row execute function public.log_lead_file();
revoke execute on function public.log_lead_file() from public, anon, authenticated;

-- ---------------------------------------------------------------- bill reading limit
-- Called by the read-bill Edge Function (as the signed-in user) before it sends a bill to the
-- Claude API: at most 3 reads per lead in 24 hours. Logs the read without any image data.
-- Returns the number of reads left today.
create or replace function public.record_bill_read(p_lead uuid, p_file uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
  v_used integer;
begin
  select company_id into v_company from public.leads where id = p_lead;
  if v_company is null or not public.is_member(v_company) then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  if not public.can_edit_leads(v_company) then
    raise exception 'only owner, admin or sales can read bills' using errcode = '42501';
  end if;
  if not exists (select 1 from public.files where id = p_file and lead_id = p_lead and kind = 'bill') then
    raise exception 'bill not found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtext('bill_read:' || p_lead::text));
  select count(*) into v_used from public.lead_events
  where lead_id = p_lead and kind = 'bill_read' and created_at > now() - interval '24 hours';
  if v_used >= 3 then
    raise exception 'bill read limit reached for today' using errcode = '54000';
  end if;
  insert into public.lead_events (company_id, lead_id, kind, data, actor_id)
  values (v_company, p_lead, 'bill_read', jsonb_build_object('file_id', p_file), auth.uid());
  return 2 - v_used;
end $$;
revoke execute on function public.record_bill_read(uuid, uuid) from public, anon;
grant execute on function public.record_bill_read(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- map pin as plain numbers
-- Computed columns for the API (select=lat:lead_lat,lng:lead_lng). RLS on leads still applies.
create or replace function public.lead_lat(l public.leads) returns double precision
language sql stable set search_path = '' as $$ select extensions.st_y(l.location::extensions.geometry) $$;
create or replace function public.lead_lng(l public.leads) returns double precision
language sql stable set search_path = '' as $$ select extensions.st_x(l.location::extensions.geometry) $$;
revoke execute on function public.lead_lat(public.leads), public.lead_lng(public.leads) from public, anon;
grant execute on function public.lead_lat(public.leads), public.lead_lng(public.leads) to authenticated;
