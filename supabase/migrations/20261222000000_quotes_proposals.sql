-- Prompt 13: quote maker, online proposals and acceptance (docs/quotes-proposals.md, quote-format.md).
-- Who quotes: owner, admin and sales (can_edit_leads). Costs and margin stay inside the company:
-- customers only ever get the proposal snapshot through get_proposal().

-- ---------------------------------------------------------------- price list (company costs)
create table public.price_lists (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies (id) on delete cascade,
  name text not null default 'Price list' check (length(name) between 1 and 80),
  updated_at timestamptz not null default now()
);
create table public.price_list_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  price_list_id uuid not null references public.price_lists (id) on delete cascade,
  -- product:<uuid>, rule:<uuid> or item:<lower-case name>
  match_key text not null check (match_key ~ '^(product|rule|item):.{1,120}$'),
  item text not null check (length(item) between 1 and 120),
  unit text not null check (length(unit) between 1 and 20),
  unit_cost_centavos bigint not null check (unit_cost_centavos between 0 and 100000000000),
  updated_at timestamptz not null default now(),
  unique (price_list_id, match_key)
);
create trigger price_list_items_touch before update on public.price_list_items for each row execute function public.touch_updated_at();
alter table public.price_lists enable row level security;
alter table public.price_list_items enable row level security;
create policy price_lists_select on public.price_lists for select to authenticated using (public.is_member(company_id));
create policy price_lists_write on public.price_lists for all to authenticated
  using (public.can_edit_leads(company_id)) with check (public.can_edit_leads(company_id));
create policy price_list_items_select on public.price_list_items for select to authenticated using (public.is_member(company_id));
create policy price_list_items_write on public.price_list_items for all to authenticated
  using (public.can_edit_leads(company_id))
  with check (public.can_edit_leads(company_id) and exists (
    select 1 from public.price_lists l where l.id = price_list_id and l.company_id = price_list_items.company_id));
revoke all on public.price_lists, public.price_list_items from anon, authenticated;
grant select, insert, update, delete on public.price_lists, public.price_list_items to authenticated;

-- ---------------------------------------------------------------- quote settings
create table public.quote_settings (
  company_id uuid primary key references public.companies (id) on delete cascade,
  -- The example in docs/quotes-proposals.md; each company edits it.
  milestones jsonb not null default '[{"label": "On contract", "pct": 30}, {"label": "On delivery", "pct": 60}, {"label": "On commissioning", "pct": 10}]'
    check (jsonb_typeof(milestones) = 'array'),
  validity_days integer not null default 30 check (validity_days between 1 and 30),
  -- Standard fields the company usually fills (warranties, mounting, protection, labour days...).
  field_defaults jsonb not null default '{}' check (jsonb_typeof(field_defaults) = 'object'),
  -- Company contract template text (scope, warranties, timeline, cancellation). No platform default.
  contract_terms text check (length(contract_terms) <= 20000),
  updated_at timestamptz not null default now()
);
create trigger quote_settings_touch before update on public.quote_settings for each row execute function public.touch_updated_at();
alter table public.quote_settings enable row level security;
create policy quote_settings_select on public.quote_settings for select to authenticated using (public.is_member(company_id));
create policy quote_settings_write on public.quote_settings for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.quote_settings from anon, authenticated;
grant select, insert, update on public.quote_settings to authenticated;

-- ---------------------------------------------------------------- quotes (one row per version)
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  group_id uuid not null default gen_random_uuid(),
  version integer not null default 1 check (version >= 1),
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'superseded', 'expired')),
  valid_until date not null,
  margin_pct numeric(5, 2) not null check (margin_pct between 0 and 95),
  vat boolean not null,
  milestones jsonb not null check (jsonb_typeof(milestones) = 'array'),
  fields jsonb not null default '{}' check (jsonb_typeof(fields) = 'object'),
  assumptions jsonb not null default '{}' check (jsonb_typeof(assumptions) = 'object'),
  notes text check (length(notes) <= 4000),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (group_id, version)
);
create index quotes_lead_idx on public.quotes (lead_id, created_at desc);
create trigger quotes_touch before update on public.quotes for each row execute function public.touch_updated_at();

create table public.quote_options (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  position integer not null check (position between 1 and 3),
  name text not null check (length(name) between 1 and 60),
  design_id uuid references public.designs (id) on delete set null,
  design_version integer,
  system_type text not null check (system_type in ('grid_tied', 'hybrid', 'off_grid')),
  -- [{key, item, unit, qty, unit_cost_centavos, unit_price_centavos, line_total_centavos, battery}]
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array' and octet_length(lines::text) <= 200000),
  discount_centavos bigint not null default 0 check (discount_centavos >= 0),
  discount_reason text check (length(discount_reason) <= 200),
  kwp numeric(8, 3) not null default 0,
  cost_centavos bigint not null default 0,
  price_ex_vat_centavos bigint not null default 0,
  vat_centavos bigint not null default 0,
  total_centavos bigint not null default 0,
  battery_centavos bigint not null default 0,
  per_kwp_centavos bigint not null default 0,
  flag text not null default 'in_range' check (flag in ('below_range', 'in_range', 'above_range')),
  missing_costs integer not null default 0,
  unique (quote_id, position),
  check (discount_centavos = 0 or length(trim(coalesce(discount_reason, ''))) >= 3)
);

alter table public.quotes enable row level security;
alter table public.quote_options enable row level security;
create policy quotes_select on public.quotes for select to authenticated using (public.is_member(company_id));
create policy quotes_insert on public.quotes for insert to authenticated
  with check (public.can_edit_leads(company_id) and status = 'draft'
    and exists (select 1 from public.leads l where l.id = lead_id and l.company_id = quotes.company_id));
create policy quotes_update on public.quotes for update to authenticated
  using (public.can_edit_leads(company_id) and status = 'draft')
  with check (public.can_edit_leads(company_id) and status = 'draft');
create policy quotes_delete on public.quotes for delete to authenticated
  using (public.can_edit_leads(company_id) and status = 'draft');
create policy quote_options_select on public.quote_options for select to authenticated using (public.is_member(company_id));
create policy quote_options_write on public.quote_options for all to authenticated
  using (public.can_edit_leads(company_id) and exists (
    select 1 from public.quotes q where q.id = quote_id and q.company_id = quote_options.company_id and q.status = 'draft'))
  with check (public.can_edit_leads(company_id) and exists (
    select 1 from public.quotes q where q.id = quote_id and q.company_id = quote_options.company_id and q.status = 'draft')
    and (design_id is null or exists (select 1 from public.designs d where d.id = design_id and d.company_id = quote_options.company_id)));
revoke all on public.quotes, public.quote_options from anon, authenticated;
grant select, insert, update, delete on public.quotes, public.quote_options to authenticated;

-- ---------------------------------------------------------------- proposals, tracking, acceptance, contract
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  quote_id uuid not null unique references public.quotes (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  token_hash text not null unique,
  pin_hash text,
  -- What the customer sees. Built without costs or margin.
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 1000000),
  snapshot_hash text not null,
  status text not null default 'sent' check (status in ('sent', 'accepted', 'withdrawn')),
  expires_at timestamptz not null,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index proposals_lead_idx on public.proposals (lead_id);
create table public.proposal_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  kind text not null check (kind in ('opened', 'section', 'time', 'pin_failed')),
  section text check (length(section) <= 40),
  seconds integer check (seconds between 0 and 86400),
  created_at timestamptz not null default now()
);
create index proposal_events_idx on public.proposal_events (proposal_id, created_at);
create table public.acceptances (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  proposal_id uuid not null unique references public.proposals (id) on delete cascade,
  option_position integer not null,
  option_name text not null,
  full_name text not null check (length(full_name) between 3 and 120),
  accepted_at timestamptz not null default now(),
  ip text check (length(ip) <= 64),
  user_agent text check (length(user_agent) <= 400),
  version_hash text not null
);
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  proposal_id uuid not null unique references public.proposals (id) on delete cascade,
  acceptance_id uuid not null references public.acceptances (id) on delete cascade,
  status text not null default 'awaiting_signature' check (status in ('awaiting_signature', 'signed')),
  terms text,
  signed_file_id uuid references public.files (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger contracts_touch before update on public.contracts for each row execute function public.touch_updated_at();
alter table public.proposals enable row level security;
alter table public.proposal_events enable row level security;
alter table public.acceptances enable row level security;
alter table public.contracts enable row level security;
create policy proposals_select on public.proposals for select to authenticated using (public.is_member(company_id));
create policy proposal_events_select on public.proposal_events for select to authenticated using (public.is_member(company_id));
create policy acceptances_select on public.acceptances for select to authenticated using (public.is_member(company_id));
create policy contracts_select on public.contracts for select to authenticated using (public.is_member(company_id));
create policy contracts_update on public.contracts for update to authenticated
  using (public.can_edit_leads(company_id))
  with check (public.can_edit_leads(company_id) and (signed_file_id is null or exists (
    select 1 from public.files f where f.id = signed_file_id and f.company_id = contracts.company_id and f.lead_id = contracts.lead_id)));
revoke all on public.proposals, public.proposal_events, public.acceptances, public.contracts from anon, authenticated;
grant select on public.proposals, public.proposal_events, public.acceptances to authenticated;
grant select, update on public.contracts to authenticated;

-- Stages before "Proposal sent" and before "Won", in pipeline order.
create or replace function public.lead_stage_rank(s public.lead_stage) returns integer
language sql immutable set search_path = '' as $$
  select array_position(array['new', 'contacted', 'qualified', 'site_survey', 'design', 'proposal_sent', 'negotiation',
    'won', 'financing', 'contract', 'installation', 'commissioned', 'handover', 'lost'], s::text);
$$;

create or replace function public.advance_lead(p_lead uuid, p_stage public.lead_stage, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.leads;
begin
  select * into v from public.leads where id = p_lead for update;
  if v.id is null then return; end if;
  -- Only forward (a lost lead that accepts comes back as won).
  if v.stage = 'lost' or public.lead_stage_rank(v.stage) < public.lead_stage_rank(p_stage) then
    update public.leads set stage = p_stage, lost_reason = null, stage_changed_at = now() where id = p_lead;
    insert into public.lead_events (company_id, lead_id, kind, body, data)
    values (v.company_id, p_lead, 'stage_changed', p_note, jsonb_build_object('from', v.stage, 'to', p_stage));
  end if;
end $$;
revoke execute on function public.advance_lead(uuid, public.lead_stage, text) from public, anon, authenticated;

-- Send: locks the quote, keeps earlier sent versions for the record, returns the link token once.
create or replace function public.send_quote(p_quote uuid, p_snapshot jsonb, p_pin text) returns text
language plpgsql security definer set search_path = '' as $$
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
end $$;
revoke execute on function public.send_quote(uuid, jsonb, text) from public, anon;
grant execute on function public.send_quote(uuid, jsonb, text) to authenticated;

-- New version of a sent quote: a draft copy with the same group and the next version number.
create or replace function public.revise_quote(p_quote uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  q public.quotes;
  v_new uuid := gen_random_uuid();
begin
  select * into q from public.quotes where id = p_quote;
  if q.id is null or not public.is_member(q.company_id) then
    raise exception 'quote not found' using errcode = 'P0002';
  end if;
  if not public.can_edit_leads(q.company_id) then
    raise exception 'only owner, admin or sales can send quotes' using errcode = '42501';
  end if;
  if exists (select 1 from public.quotes where group_id = q.group_id and status = 'draft') then
    raise exception 'a draft version already exists' using errcode = '55000';
  end if;
  insert into public.quotes (id, company_id, lead_id, group_id, version, status, valid_until, margin_pct, vat, milestones, fields, assumptions, notes)
  select v_new, company_id, lead_id, group_id, (select max(version) + 1 from public.quotes where group_id = q.group_id), 'draft',
    greatest(valid_until, (now() at time zone 'Asia/Manila')::date), margin_pct, vat, milestones, fields, assumptions, notes
  from public.quotes where id = q.id;
  insert into public.quote_options (quote_id, company_id, position, name, design_id, design_version, system_type, lines,
    discount_centavos, discount_reason)
  select v_new, company_id, position, name, design_id, design_version, system_type, lines, discount_centavos, discount_reason
  from public.quote_options where quote_id = q.id;
  return v_new;
end $$;
revoke execute on function public.revise_quote(uuid) from public, anon;
grant execute on function public.revise_quote(uuid) to authenticated;

-- ---------------------------------------------------------------- customer side (anyone with the link)
create or replace function public.proposal_by_token(p_token text) returns public.proposals
language sql stable security definer set search_path = '' as $$
  select * from public.proposals where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;
revoke execute on function public.proposal_by_token(text) from public, anon, authenticated;

create or replace function public.proposal_pin_ok(p public.proposals, p_pin text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p.pin_hash is null then return true; end if;
  if (select count(*) from public.proposal_events where proposal_id = p.id and kind = 'pin_failed'
      and created_at > now() - interval '1 hour') >= 10 then
    return false;
  end if;
  if p_pin is not null and encode(extensions.digest(p.id::text || ':' || p_pin, 'sha256'), 'hex') = p.pin_hash then
    return true;
  end if;
  if p_pin is not null then
    insert into public.proposal_events (company_id, proposal_id, kind) values (p.company_id, p.id, 'pin_failed');
  end if;
  return false;
end $$;
revoke execute on function public.proposal_pin_ok(public.proposals, text) from public, anon, authenticated;

-- Returns {state: not_found | pin_required | ok, ...}. Costs and margin are not in the snapshot.
create or replace function public.get_proposal(p_token text, p_pin text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals := public.proposal_by_token(p_token);
  a public.acceptances;
begin
  if p.id is null then return jsonb_build_object('state', 'not_found'); end if;
  if not public.proposal_pin_ok(p, p_pin) then
    return jsonb_build_object('state', 'pin_required', 'wrong', p_pin is not null);
  end if;
  select * into a from public.acceptances where proposal_id = p.id;
  return jsonb_build_object(
    'state', 'ok',
    'status', case when p.status = 'sent' and p.expires_at < now() then 'expired' else p.status end,
    'expires_at', p.expires_at,
    'snapshot', p.snapshot,
    'accepted', case when a.id is null then null else jsonb_build_object('option', a.option_position, 'name', a.full_name, 'at', a.accepted_at) end
  );
end $$;
revoke execute on function public.get_proposal(text, text) from public;
grant execute on function public.get_proposal(text, text) to anon, authenticated;

create or replace function public.track_proposal(p_token text, p_kind text, p_section text default null, p_seconds integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals := public.proposal_by_token(p_token);
begin
  if p.id is null or p_kind not in ('opened', 'section', 'time') then return; end if;
  if (select count(*) from public.proposal_events where proposal_id = p.id and created_at > now() - interval '1 day') >= 300 then
    return;
  end if;
  insert into public.proposal_events (company_id, proposal_id, kind, section, seconds)
  values (p.company_id, p.id, p_kind, left(p_section, 40), least(greatest(coalesce(p_seconds, 0), 0), 86400));
end $$;
revoke execute on function public.track_proposal(text, text, text, integer) from public;
grant execute on function public.track_proposal(text, text, text, integer) to anon, authenticated;

create or replace function public.accept_proposal(p_token text, p_pin text, p_option integer, p_name text, p_terms boolean,
  p_ip text, p_user_agent text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals := public.proposal_by_token(p_token);
  v_opt jsonb;
  v_acc uuid;
  v_lead public.leads;
  v_terms text;
begin
  if p.id is null then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if not public.proposal_pin_ok(p, p_pin) then raise exception 'wrong PIN' using errcode = '28000'; end if;
  select * into p from public.proposals where id = p.id for update;
  if p.status = 'accepted' then raise exception 'already accepted' using errcode = '55000'; end if;
  if p.status <> 'sent' then raise exception 'this proposal was replaced' using errcode = '55000'; end if;
  if p.expires_at < now() then raise exception 'proposal expired' using errcode = '55000'; end if;
  if p_terms is not true then raise exception 'accept the terms' using errcode = '23514'; end if;
  if length(trim(coalesce(p_name, ''))) < 3 then raise exception 'type your full name' using errcode = '23514'; end if;
  select o into v_opt from jsonb_array_elements(p.snapshot -> 'options') o where (o ->> 'position')::int = p_option;
  if v_opt is null then raise exception 'choose a package' using errcode = '23514'; end if;
  insert into public.acceptances (company_id, proposal_id, option_position, option_name, full_name, ip, user_agent, version_hash)
  values (p.company_id, p.id, p_option, v_opt ->> 'name', left(trim(p_name), 120), left(p_ip, 64), left(p_user_agent, 400), p.snapshot_hash)
  returning id into v_acc;
  update public.proposals set status = 'accepted' where id = p.id;
  update public.quotes set status = 'accepted' where id = p.quote_id;
  select contract_terms into v_terms from public.quote_settings where company_id = p.company_id;
  insert into public.contracts (company_id, lead_id, proposal_id, acceptance_id, terms)
  values (p.company_id, p.lead_id, p.id, v_acc, v_terms);
  perform public.advance_lead(p.lead_id, 'won', 'Proposal accepted');
  select * into v_lead from public.leads where id = p.lead_id;
  insert into public.lead_events (company_id, lead_id, kind, body, data)
  values (p.company_id, p.lead_id, 'note', 'Proposal accepted by ' || left(trim(p_name), 120) || ': ' || (v_opt ->> 'name'),
    jsonb_build_object('proposal_id', p.id));
  -- The salesperson's to-do (in-app until an email or SMS provider is chosen).
  insert into public.tasks (company_id, lead_id, title, due_at, assigned_to, created_by)
  values (p.company_id, p.lead_id, 'Proposal accepted: send the contract for signature', now() + interval '1 day',
    coalesce(v_lead.assigned_to, p.created_by), p.created_by);
  return v_acc;
end $$;
revoke execute on function public.accept_proposal(text, text, integer, text, boolean, text, text) from public;
grant execute on function public.accept_proposal(text, text, integer, text, boolean, text, text) to anon, authenticated;
