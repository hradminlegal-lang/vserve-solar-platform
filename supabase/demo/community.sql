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

-- 17 more questions, each with one answer, so every topic has something to read (owner, 2026-12-24).
-- The answers only say what the guides, rules and calculators on this site say. No reviews or praise.
-- Marco comes from logins.sql. Without him his answers are left out, and running this again adds them.
insert into public.community_posts (id, author_id, topic, title, body, shown_as, status, created_at)
select ('de000000-0000-4000-9000-0000000002' || lpad(v.n::text, 2, '0'))::uuid, 'de000000-0000-4000-8000-000000000001', v.topic, v.title, v.body, v.name, 'published', now() - make_interval(hours => v.ago)
from (values
  (1, 'start', 'How big a system fits a ₱6,000 monthly bill?', 'House in Biñan. We use two aircons, mostly at night.', 'Ben', 5),
  (2, 'start', 'Can I put solar on a house that I rent?', 'We may move in two years.', 'Grace', 98),
  (3, 'start', 'My roof is old. Should I fix it before solar?', 'It is a metal roof with a little rust near the edge.', 'Felix', 171),
  (4, 'price', 'Is ₱300,000 a normal price for 5 kWp without a battery?', '', 'Carla', 14),
  (5, 'price', 'Should I compare a loan with my savings first?', 'I can pay half now and borrow the rest.', 'Iris', 110),
  (6, 'price', 'Two companies gave me very different kWh numbers. Which one is right?', 'Same roof, almost the same number of panels.', 'Hugo', 186),
  (7, 'battery', 'Which appliances should I put on the battery?', 'We have a ref, two fans, Wi-Fi, one aircon and a water pump.', 'Nena', 27),
  (8, 'battery', 'Why did my solar stop in a brownout at noon?', 'It was very sunny. The system is grid-tie, with no battery.', 'Paolo', 123),
  (9, 'care', 'How often should I clean my panels?', 'There are many birds and trees near our house.', 'Tess', 38),
  (10, 'care', 'My inverter shows a red light. What should I do first?', '', 'Rico', 134),
  (11, 'care', 'Can I step on the panels to clean the middle row?', 'My brush does not reach it.', 'Joy', 201),
  (12, 'rules', 'How long should net metering take?', 'My system is installed, but the two-way meter is not here yet.', 'Leo', 49),
  (13, 'rules', 'What happens to the credits I do not use this month?', '', 'Mila', 147),
  (14, 'rules', 'Do I need a permit if my system never sends power out?', 'I only want to use the power at home.', 'Ramon', 215),
  (15, 'work', 'What licence do I need to join as a technician?', 'I have cleaned panels for three years.', 'Jay', 61),
  (16, 'work', 'How many panels can I put in one string on a 600 V inverter?', '', 'Noel', 159),
  (17, 'work', 'Do I see my pay before I accept a cleaning job?', '', 'Edgar', 228)
) v(n, topic, title, body, name, ago)
on conflict (id) do nothing;
insert into public.community_posts (id, author_id, parent_id, body, shown_as, status, created_at)
select ('de000000-0000-4000-9000-0000000003' || lpad(v.n::text, 2, '0'))::uuid, w.id, q.id, v.body, v.name, 'published', q.created_at + interval '3 hours'
from (values
  (1, 5, 'Marco', 'The estimate on the home page gives about 3 kWp, or 5 panels. You use most of your power at night, so also ask how net metering credits or a battery would help you. Put your own bill in the calculator, then have someone check the roof.'),
  (2, 3, 'Liza', 'Ask the owner first, and get the answer in writing. A small plug-in kit is easier to take with you. Kits up to 1,000 W of panels with a micro-inverter up to 800 W need no building permit. You write to your power company after you install one.'),
  (3, 2, 'Tony', 'Yes, have the rust checked first. Taking panels down later to repair a roof costs extra. Ask the company to look for rust and leaks when it visits, and to write down what it found.'),
  (4, 5, 'Marco', 'That is ₱60,000 for each kWp. The usual range on this site is ₱50,000 to ₱70,000 without a battery, so the price is inside it. Now check what is in writing: the brands, the warranties, the permits and the labour.'),
  (5, 5, 'Marco', 'Yes. Put your system price in the loan page here. It shows the monthly payment next to your monthly savings. The lender decides who qualifies. If the rate is a promo, ask what it becomes after the promo ends.'),
  (6, 3, 'Liza', 'Ask both how they worked it out: the direction of the roof, the shade and the number of panels. Then put each quote in the quote checker. It warns you when a number is more than the sun usually gives.'),
  (7, 3, 'Liza', 'Start with the ref, the fans, the lights and Wi-Fi. An aircon or a water pump can empty a small battery fast. The battery calculator here asks what you want to run and for how many hours.'),
  (8, 2, 'Tony', 'That is normal. A grid-tie system switches itself off, so it cannot send power into lines that a crew is repairing. It starts again when the power is back. To keep some lights on, you need a battery and a hybrid inverter.'),
  (9, 2, 'Tony', 'It depends on the dust and the birds near you. Watch your app: when a sunny day makes less than before, look for dirt. The cleaning calculator here shows if a cleaning pays for itself.'),
  (10, 3, 'Liza', 'Take a photo of the screen and the error code, then look it up in the manual. Do not open the inverter. If you see smoke or smell burning, stay away and call 911. If not, book a technician and send the photo.'),
  (11, 2, 'Tony', 'No. Your weight can crack a panel even when the glass looks fine, and a wet roof is slippery. Clean what you can reach safely, or book someone who works with a harness.'),
  (12, 5, 'Marco', 'Your power company has 10 working days, and the count starts when your papers are complete. City hall has 3 working days for each permit. Ask your company for its checklist and the day it sent the full application.'),
  (13, 3, 'Liza', 'They are kept for your later bills. If you sell the house, you can agree in writing to pass the credits to the new owner.'),
  (14, 5, 'Marco', 'Yes, a bigger system still needs a building permit, and you still tell the power company in writing. It cannot ask for its own clearance or an inspection fee before you install. Only small plug-in kits up to 1,000 W skip the building permit.'),
  (15, 3, 'Liza', 'The site takes a TESDA certificate for PV installation, or a PRC licence as a master electrician or electrical engineer. Have it ready with one ID. VServe checks your papers before you can take jobs.'),
  (16, 3, 'Liza', 'It depends on the Voc of the panel and the coldest morning, not only on the 600 V. Use the string size tool here. If you are close to the limit, use one panel fewer. A licensed engineer signs the final design.'),
  (17, 2, 'Tony', 'Yes. Each job shows your pay first, and you can say no. VServe keeps a 5% fee from the price of the job.')
) v(n, who, name, body)
join public.profiles w on w.id = ('de000000-0000-4000-8000-00000000000' || v.who)::uuid
join public.community_posts q on q.id = ('de000000-0000-4000-9000-0000000002' || lpad(v.n::text, 2, '0'))::uuid
on conflict (id) do nothing;
commit;
