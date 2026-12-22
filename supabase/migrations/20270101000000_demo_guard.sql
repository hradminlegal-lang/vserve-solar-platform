-- Sample companies (web address starts with "demo-", see supabase/demo) can never take an order.
create or replace function public.block_demo_orders() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.companies where id = new.seller_company_id and slug like 'demo-%') then
    raise exception 'demo items cannot be ordered' using errcode = '55000';
  end if;
  return new;
end $$;
revoke execute on function public.block_demo_orders() from public, anon, authenticated;
create trigger orders_block_demo before insert on public.orders for each row execute function public.block_demo_orders();
