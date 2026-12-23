-- Removes every sample company and product. A sample product someone used in a design stays, unlisted.
begin;
delete from auth.users where id::text like 'de000000-0000-4000-8000-%';
delete from public.service_bookings where notes like 'Sample booking:%';
-- Sample system records first: they belong to the homeowner and would outlive the company.
delete from public.system_records where installer_company_id in (select id from public.companies where slug like 'demo-%');
delete from public.companies where slug like 'demo-%';
delete from public.products p where p.brand = 'Demo' and p.company_id is null
  and not exists (select 1 from public.listings l where l.product_id = p.id)
  and not exists (select 1 from public.order_items o where o.product_id = p.id)
  and not exists (select 1 from public.design_versions d where d.panel_model_id = p.id);
commit;
