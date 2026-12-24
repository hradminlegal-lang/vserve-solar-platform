-- Sample questions and answers (run services.sql first: it makes the sample people). Safe to run again.
-- Every post shows a "Sample" label, and remove.sql takes them out together with the people.
begin;
insert into public.community_posts (id, author_id, parent_id, topic, title, body, shown_as, status, created_at) values
  ('de000000-0000-4000-9000-000000000001', 'de000000-0000-4000-8000-000000000001', null, 'care', 'My panels are 2 years old and never cleaned. Is rain enough?',
    'We live near the highway in Cabuyao.', 'Ella', 'published', now() - interval '3 days'),
  ('de000000-0000-4000-9000-000000000002', 'de000000-0000-4000-8000-000000000001', null, 'battery', 'Can I add a battery later if I start with grid-tie?',
    'I want a lower bill now, and power in a brownout next year.', 'Ana', 'published', now() - interval '2 days'),
  ('de000000-0000-4000-9000-000000000003', 'de000000-0000-4000-8000-000000000001', null, 'price', 'One quote is much cheaper than the others. What should I check?',
    '', 'Dino', 'published', now() - interval '1 day'),
  ('de000000-0000-4000-9000-000000000011', 'de000000-0000-4000-8000-000000000002', 'de000000-0000-4000-9000-000000000001', null, null,
    'Rain helps, but it leaves dust along the bottom edge. Check your app: if a sunny day makes less than it did last year, book a cleaning.', 'Tony', 'published', now() - interval '60 hours'),
  ('de000000-0000-4000-9000-000000000012', 'de000000-0000-4000-8000-000000000003', 'de000000-0000-4000-9000-000000000002', null, null,
    'Yes. Ask for a hybrid inverter now if you can. Then you add the battery later without changing the inverter. Check that the battery you want is on the inverter''s list.', 'Liza', 'published', now() - interval '40 hours'),
  ('de000000-0000-4000-9000-000000000013', 'de000000-0000-4000-8000-000000000003', 'de000000-0000-4000-9000-000000000003', null, null,
    'Look for the brands, the warranties and the permits in writing. Then put the numbers in the quote checker here. A promise of too much power is a warning sign.', 'Liza', 'published', now() - interval '20 hours')
on conflict (id) do nothing;
commit;
