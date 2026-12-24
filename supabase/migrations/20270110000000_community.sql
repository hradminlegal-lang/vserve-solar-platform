-- Community: questions and answers. Everything waits for VServe staff before others can see it.
-- An answer is a row with a parent. Visitors never read the table: they call two functions that give
-- only published text, the name the writer chose and a badge worked out from their account.
create table public.community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  parent_id uuid references public.community_posts (id) on delete cascade,
  topic text check (topic in ('start', 'price', 'battery', 'care', 'rules', 'work')),
  title text check (length(title) between 10 and 140),
  body text not null default '' check (length(body) <= 2000),
  shown_as text not null check (length(shown_as) between 2 and 40),
  status text not null default 'pending' check (status in ('pending', 'published', 'hidden')),
  moderation_note text check (length(moderation_note) <= 500),
  moderated_by uuid references public.profiles (id) on delete set null,
  moderated_at timestamptz,
  created_at timestamptz not null default now(),
  -- A question has a topic and a title. An answer has neither, and must say something.
  check ((parent_id is null and topic is not null and title is not null)
    or (parent_id is not null and topic is null and title is null and length(body) >= 10))
);
create index community_posts_list_idx on public.community_posts (created_at desc) where parent_id is null and status = 'published';
create index community_posts_parent_idx on public.community_posts (parent_id, created_at) where parent_id is not null;
create index community_posts_author_idx on public.community_posts (author_id, created_at desc);
create index community_posts_queue_idx on public.community_posts (created_at) where status = 'pending';
alter table public.community_posts enable row level security;
create policy community_posts_select on public.community_posts for select to authenticated
  using (author_id = auth.uid() or public.is_admin());
revoke all on public.community_posts from anon, authenticated;
grant select on public.community_posts to authenticated;

create table public.community_reports (
  post_id uuid not null references public.community_posts (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  reason text not null check (length(reason) between 5 and 300),
  created_at timestamptz not null default now(),
  primary key (post_id, reporter_id)
);
alter table public.community_reports enable row level security;
create policy community_reports_select on public.community_reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());
revoke all on public.community_reports from anon, authenticated;
grant select on public.community_reports to authenticated;

-- What a writer is: VServe staff, an approved technician, a checked company, or a customer.
create or replace function public.community_badge(p_author uuid, out badge text, out company text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select p.is_admin from public.profiles p where p.id = p_author) then badge := 'vserve'; return; end if;
  if exists (select 1 from public.technicians t where t.profile_id = p_author and t.status = 'approved') then badge := 'technician'; return; end if;
  select coalesce(c.trade_name, c.legal_name) into company from public.company_members m join public.companies c on c.id = m.company_id
    where m.profile_id = p_author and c.verification_level <> 'unverified' order by c.created_at limit 1;
  badge := case when company is null then 'customer' else 'company' end;
end $$;

create or replace function public.community_check(p_text text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_text ~ '([0-9][ ().+-]?){9,}' or p_text ~* '(https?:|www\.|@)' then
    raise exception 'leave phone numbers, emails and links out' using errcode = '23514';
  end if;
end $$;

-- Signed in, agreed to the privacy notice, and at most 5 posts in 24 hours.
create or replace function public.community_gate() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.privacy_consent_at is not null) then
    raise exception 'agree to the privacy notice first' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('community:' || auth.uid()::text));
  if (select count(*) from public.community_posts p where p.author_id = auth.uid() and p.created_at > now() - interval '24 hours') >= 5 then
    raise exception 'that is enough for today' using errcode = '54000';
  end if;
end $$;

create or replace function public.community_ask(p_topic text, p_title text, p_body text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.community_gate();
  perform public.community_check(concat_ws(' ', p_title, p_body, p_name));
  insert into public.community_posts (topic, title, body, shown_as)
    values (p_topic, trim(p_title), trim(coalesce(p_body, '')), trim(p_name)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.community_answer(p_question uuid, p_body text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.community_gate();
  if not exists (select 1 from public.community_posts q where q.id = p_question and q.parent_id is null and q.status = 'published') then
    raise exception 'question not found' using errcode = 'P0002';
  end if;
  perform public.community_check(concat_ws(' ', p_body, p_name));
  insert into public.community_posts (parent_id, body, shown_as) values (p_question, trim(p_body), trim(p_name)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.community_report(p_post uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not exists (select 1 from public.community_posts p where p.id = p_post and p.status = 'published') then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  insert into public.community_reports (post_id, reason) values (p_post, trim(p_reason))
    on conflict (post_id, reporter_id) do update set reason = excluded.reason, created_at = now();
end $$;

-- The writer can take a post back. A question that others answered is hidden, so their answers are not deleted.
create or replace function public.community_remove(p_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.community_posts p where p.id = p_post and p.author_id = auth.uid()) then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.community_posts a where a.parent_id = p_post and a.author_id <> auth.uid()) then
    update public.community_posts set status = 'hidden', title = 'Taken back by the writer', body = '', shown_as = 'Removed',
      moderation_note = 'Taken back by the writer', moderated_at = now() where id = p_post;
  else
    delete from public.community_posts where id = p_post;
  end if;
end $$;

create or replace function public.community_moderate(p_post uuid, p_publish boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.community_posts;
  q public.community_posts;
  v_was text;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if not p_publish and length(trim(coalesce(p_note, ''))) < 5 then raise exception 'give a reason' using errcode = '23514'; end if;
  select status into v_was from public.community_posts where id = p_post for update;
  if v_was is null then raise exception 'post not found' using errcode = 'P0002'; end if;
  update public.community_posts set status = case when p_publish then 'published' else 'hidden' end,
    moderation_note = nullif(trim(coalesce(p_note, '')), ''), moderated_by = auth.uid(), moderated_at = now()
    where id = p_post returning * into v;
  delete from public.community_reports where post_id = p_post;
  perform public.log_audit('community.' || v.status, 'community_posts', p_post::text, jsonb_build_object('note', v.moderation_note));
  if v_was = v.status then return; end if;
  select * into q from public.community_posts where id = coalesce(v.parent_id, v.id);
  if p_publish and v_was = 'pending' then
    if v.parent_id is null then
      perform public.notify_profile(v.author_id, 'community_published', 'Your question is on VServe Solar', v.title, '/community/' || v.id);
    elsif q.author_id <> v.author_id and q.status = 'published' then
      perform public.notify_profile(q.author_id, 'community_answer', 'Someone answered your question', q.title, '/community/' || q.id);
    end if;
  elsif not p_publish then
    perform public.notify_profile(v.author_id, 'community_hidden', 'Your post is not shown', v.moderation_note, '/community/mine');
  end if;
end $$;

-- What everyone can read.
create or replace function public.community_questions(p_topic text default null, p_limit integer default 20, p_offset integer default 0)
returns table (id uuid, topic text, title text, body text, shown_as text, badge text, company text, sample boolean, answers integer, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select q.id, q.topic, q.title, q.body, q.shown_as, b.badge, b.company, q.author_id::text like 'de000000-0000-4000-8000-%',
    (select count(*)::integer from public.community_posts a where a.parent_id = q.id and a.status = 'published'), q.created_at
  from public.community_posts q cross join lateral public.community_badge(q.author_id) b
  where q.parent_id is null and q.status = 'published' and (p_topic is null or q.topic = p_topic)
  order by q.created_at desc, q.id limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
$$;
create or replace function public.community_thread(p_question uuid)
returns table (id uuid, is_question boolean, topic text, title text, body text, shown_as text, badge text, company text, sample boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.parent_id is null, p.topic, p.title, p.body, p.shown_as, b.badge, b.company, p.author_id::text like 'de000000-0000-4000-8000-%', p.created_at
  from public.community_posts p cross join lateral public.community_badge(p.author_id) b
  where p.status = 'published' and (p.id = p_question and p.parent_id is null or p.parent_id = p_question)
    and exists (select 1 from public.community_posts q where q.id = p_question and q.parent_id is null and q.status = 'published')
  order by p.parent_id is not null, p.created_at, p.id;
$$;

-- For staff: what waits, and what people reported.
create or replace function public.community_queue()
returns table (id uuid, question text, topic text, title text, body text, shown_as text, badge text, company text, status text, reports text[], created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return query
    select p.id, q.title, p.topic, p.title, p.body, p.shown_as, b.badge, b.company, p.status,
      array(select r.reason from public.community_reports r where r.post_id = p.id order by r.created_at), p.created_at
    from public.community_posts p left join public.community_posts q on q.id = p.parent_id cross join lateral public.community_badge(p.author_id) b
    where p.status = 'pending' or exists (select 1 from public.community_reports r where r.post_id = p.id)
    order by p.created_at limit 200;
end $$;

do $$
declare f text;
begin
  foreach f in array array['community_badge(uuid)', 'community_check(text)', 'community_gate()'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['community_ask(text, text, text, text)', 'community_answer(uuid, text, text)', 'community_report(uuid, text)',
    'community_remove(uuid)', 'community_moderate(uuid, boolean, text)', 'community_queue()'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  foreach f in array array['community_questions(text, integer, integer)', 'community_thread(uuid)'] loop
    execute 'revoke execute on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
end $$;
