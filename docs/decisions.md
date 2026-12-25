# Decisions

Changes to the original plan, newest first. If a doc and this file disagree, this file wins until the doc is updated.

## 2027-01-16 — A private link into the sample accounts

- **Owner (2026-12-25):** the three sample accounts, and only those, open without a code or a password, so his boss can test them.
- **How:** one private link, `/sample/open/…`, with a button for each account. Typing a sample email at sign-in still asks for a code, so nobody gets in by guessing an address. The link is 32 random bytes; the database keeps only its fingerprint (`sample_links`) and it ends by itself, after 31 days at most. `supabase/demo/link.sql` makes a new one, and says how to end it early and sign everyone out. The link is never written in this repo.
- The Edge Function `sample-sign-in` trades the link for a one-use sign-in token, for the three sample people only and never for VServe staff. No email is sent.
- **Opening a page never signs anyone in**, only pressing a button does, so mail scanners and link previews cannot.
- **Sample and real people are now apart everywhere.** Before, a sample technician saw and could take a real customer's open job, and its address with it. `service_bookings_sample` stops that for every way to a job, both ways round; VServe staff may still book a sample technician to try things. A sample company cannot put its contact page or website form online, so no real person leaves details there.
- Everyone with the link shares the same accounts: what one person does, the next one sees. The page says so, and asks for no real names, numbers or addresses.

## 2027-01-15 — Marketplace, step 1

The owner approved the plan on 2026-12-25 ("GREAT! DO THIS"). The community stays as it is. The database file is `20270112000000_marketplace_board.sql`.

- **One page, two sides** (`/market`). "I need solar or help": ask for offers, ask technicians, buy parts, or choose an installer, technician or supplier. "I offer solar work": jobs, customers and repairs. `/companies` now sends people there. The phone menu is Home, Market, Tools, Community, Me; guides stay on Home, in the footer and in the desktop menu.
- **Money rules did not change.** Posting and answering are free. A customer costs an installer 1 credit, also when the customer asks one company or the company takes a free place. Technician work keeps `service.fee_pct` (5%).
- **Posts** (`market_posts`, `market_answers`). A checked company looks for people (crew, repair, inverter check, inspection) with a pay for each person a day, or lets technicians name their price. A homeowner asks for prices for a repair, inverter check or inspection; at most `market.repair_prices` (5) technicians answer. Cleaning keeps its fixed prices, so nobody posts it. Picking an answer makes a normal booking (`pending_payment`), and everything after that is as before. A pick that is not paid in time opens the place again.
- **Who sees what.** Company posts are public. A homeowner's post or solar request is public only when they tick "Show it in the marketplace"; then everyone sees the city and the kind of work (or use and budget). The homeowner's own words, barangay and photo go only to technicians or installers that VServe checked. Address and phone come after the payment, or after the 1 credit, as before.
- **Posts show at once.** Phone numbers, emails and links are refused by the database. Staff take a post or a company photo down at `/admin/market`, with a reason. No full-time job ads: those need a lawyer's advice first (Labor Code, Art. 13(b)).
- **Solar requests.** `hand_picked`: the customer asked one company, so VServe asks nobody else until the customer says so. `on_board`: a checked installer that serves the city can take a free place. A request never has more than 3 companies.
- **Reviews.** Still only real customers. A buyer can now review a supplier after a shop order arrives, once, for 180 days (`reviews.order_id`). The checks and the staff queue are the same.
- **Company profiles.** An owner or admin writes about the company, says "homes" or "businesses", and adds up to 12 photos (`/w/…/settings/profile`). The list is ordered by checked level, stars, finished work, then name. Matching for requests did not change.
- **Sample people and companies deal only with each other.** Before, a real customer's request could have gone to a sample company, whose sample sign-in is shared. Now `rank_companies`, `ask_company`, `take_open_request` and the answers all check it.
- **Homeowners can ask one technician for a repair.** `/services/book` for work without a fixed price now opens the post form. VServe still prices big cleaning jobs and service requests from a system record by hand.
- **Sample posts** are in `supabase/demo/market.sql`. A post closes on its start date, so run it again before the end of February 2027 to keep them on the page.
- **Not built yet:** emails about new posts near you, free days of technicians, parts wanted by anyone (step 2); work between companies, a pay guide and group buying (step 3).

## 2027-01-14 — Guides checked, Pag-IBIG loan on

- **Owner (2026-12-24):** Rachanee Munar checked the 7 guides. Each page now names her and the day, the "Draft guide" note is gone, and the pages may go to search engines when the site itself does. A guide whose facts change needs a new check.
- **Owner (2026-12-24):** the Pag-IBIG loan terms were checked, so the loan is on in `lender_products`: up to ₱300,000, up to 10 years, a promotional 3% a year. Who gets the promo rate and for how long was not found on an official page; the name says "promo rate".
- Community posts still wait for VServe staff before others see them.
- **Owner (2026-12-24):** about 20 sample posts for now. `supabase/demo/community.sql` makes 20 sample questions with one answer each, all marked "Sample". They only repeat what the site's guides, rules and calculators say. `remove.sql` takes them out; do that when real questions come in.

## 2027-01-13 — Prices confirmed, sample accounts that sign in

- **Owner's decision (2026-12-24):** the new prices are right: ₱15.06 for each kWh and ₱50,000 to ₱70,000 for each kWp. The older calculator's ₱13 and ₱40,000 are out of date.
- **Owner's choice (2026-12-24):** three sample accounts that can sign in, all on one VServe inbox (`name+customer@…`, `name+technician@…`, `name+company@…`). The inbox is not written in this repo.
- `supabase/demo/logins.sql` makes them. The customer has one request with three offers (two good, one cheap one that leaves things out), the technician has a job tomorrow and a person waiting for a yes, and the company account owns Demo Rooftop Solar.
- None of them is VServe staff. The other sample people stay banned. `remove.sql` takes everything out.

## 2027-01-12 — Sunny, the AI helper

- **Owner's choices (2026-12-24):** Gemini, not Groq or Claude, for Sunny. A bill may be read before signing in, 2 a day for each connection.
- Edge Function `sunny`, off until `GEMINI_API_KEY` is set as a Supabase secret. Until then every Sunny button says "Coming soon" by itself; no new release is needed to switch it on.
- **Photos need a paid key** (`SUNNY_PHOTOS=on`). With a free key Google may keep what is sent and people may read it, and its terms say not to send personal information. A bill has a name, an address and an account number on it.
- **Before anything is sent:** emails, links and long numbers are taken out of the text. Chats and photos are never stored or logged; only the number of uses is counted (`sunny.limits`: 30 chats and 2 photos a day for each connection, 800 and 100 for the whole site).
- Sunny knows only what the site says: its notes are built from the tools, guides, words and rules (`lib/sunny/knowledge.test.ts`), and today's rate, price range and loans come from our tables. It never works out a price or a size; it opens the right calculator. No steps for live wiring or roof work.
- What it reads is a suggestion: the person checks it, and a bill outside ₱5 to ₱30 for each kWh is thrown away.
- **Not built:** reading a technician's licence. A PRC licence is a government ID, and those never go to AI. **To confirm** with the owner.
- Google's terms: users of the AI must be 18 or older. The chat window says so.

## 2027-01-11 — Community

- **Owner's choice (2026-12-24):** a community of homeowners, technicians and companies.
- Questions and answers at `/community`, in six topics. **Every post waits for VServe staff** (`/admin/community`) before others see it, and people can report a post. This is the careful start; publishing at once for trusted members can come later. **To confirm** with the owner.
- The badge comes from the account, never from the writer: customer, technician with a checked licence, checked company with its name, or VServe staff.
- Phone numbers, emails and links are refused. At most 5 posts in 24 hours. The privacy notice must be accepted first.
- Visitors never read the tables. `community_questions` and `community_thread` give only published text, the chosen name and the badge.
- A writer can take a post back. If others answered it, the words and name are removed and the answers are kept.
- Sample questions are in `supabase/demo/community.sql`, labelled "Sample".
- Fixed on the way: after an error message, a list in a form jumped back to its first choice, so "Remove" could become "Publish" in the staff review form too. `ActionForm` now keeps the choice.
- Fixed on the way: from the second document a company uploaded in a row, the list showed "Owner's government ID" again while the form kept the earlier choice, so a file could go in under the wrong name. The upload form now starts fresh after each answer, and its message names the document.

## 2027-01-10 — Calculators, guides, promos and sample accounts

- **Owner's choice (2026-12-24):** put the demo file's calculators, guides, promos and dummy accounts on the live site.
- **Nine short calculators** at `/tools/[tool]` (`lib/quick-tools.ts`): string size, wire size, string fuse, inverter match, panels on a roof side, yearly power, cleaning, borrowing and referral earnings. Formulas stay in `packages/calc`. Cleaning uses the live price list, referral earnings use `referrals.rates`. The demo's ₱150 for a cleaning referral is left out, because `docs/referrals.md` pays only for installs.
- **Guides** (`/learn`, `lib/learn/guides.ts`) are drafts. Each shows "Draft guide" and stays out of search engines until `checked` names the VServe expert who read it.
- **Promos and rules** (`/promos`, `lib/learn/promos.ts`): each line keeps its source and the day it was read, and warns after 90 days. Loans come only from `lender_products`, so Pag-IBIG stays hidden until staff switch it on.
- Corrected against the sources: only plug-in kits up to 1,000 W skip the building permit; bigger own-use systems still need one. The net metering size limit is left out because sources disagree.
- **Sample accounts** (`/sample`): one customer, technician and company with made-up quotes and jobs. No sign-in, nothing stored, kept out of search engines. The demo people in the database stay blocked from signing in, because a shared login could send real requests to real companies.
- Navigation: Learn and Promos are in the menu. On phones, Learn takes the place of Companies, which is on Home and under Tools.

## 2027-01-09 — Technician reviews, and one 5% fee

- **Fee: "Peg all at 5%" (owner, 2026-12-24).** VServe keeps 5% of every service job, including homeowner cleaning (20% before) and jobs VServe prices by hand. Customers pay the same prices: ₱1,500, ₱2,500 and ₱4,000; technicians get ₱1,425, ₱2,375 and ₱3,800 (`service_prices` version 2). Bookings already made keep their split. When an admin prices a job, the technician's part is worked out by the database and is no longer typed. Payment provider charges are not taken off separately, so they come out of VServe's 5%. The fee counts for new jobs through `service.fee_pct`; the cleaning table needs a new version when the fee changes.
- **Reviews:** only the customer of a completed job (for company jobs, the company's owner or an admin), once per job, 1 to 5 stars and 20 to 2,000 characters. **They open as soon as the job is completed**, not after 14 days: that wait in `docs/trust.md` is there so a new solar system can run first. They close after 180 days.
- Same checks as company reviews: contact details, bad language, copied text or an account under 7 days old hold the review for VServe. One public reply; technicians cannot change or remove a review; the profile says how many were removed.
- Shown by first name and last initial, or the company's name. The customer is asked for a review when the job is completed.
- **Order of the list:** nearest first in steps of 10 km (when the place is known), then rating pulled towards 4.0 until there are several reviews, then finished jobs, then name. The page says so.
- Not built: photos in reviews.

## 2027-01-08 — Dashboards for customers, technicians and companies

- **Owner's choice (2026-12-24):** each kind of account has a dashboard. Everyone can open every tool; the tools for their kind of account are highlighted, and all tools carry labels.
- `/me` is the customer or technician dashboard. People with more than one kind of account get tabs (`?as=`). A person with a solar profile lands on "My home" first. The page has one next step on top, then numbers, best tools, their own pages, saved results, details and all tools.
- `/w/[company]` is now **Today** (it used to jump to the pipeline): next step, four numbers, eight best tools with the company's first wish in front, and all tools. The sample workspace `/w/demo` still opens on the pipeline.
- The next step comes from `lib/home/road.ts` (pure, tested). It only sends a role to pages that role can use.
- The estimate on the customer dashboard is worked out again from the saved monthly use and today's settings, so it follows price changes. Nothing new is stored.

## 2027-01-07 — Sign-ups for customers, technicians and companies

- **Owner's choice (2026-12-24):** the three sign-ups in the approved mockup go live.
- One page each: `/start/customer`, `/start/technician`, `/start/company`. Four steps, one question at a time, with a welcome, a tip from Sunny on every screen, and Back that keeps the answers. The email code and the consent box are asked only when something must be saved.
- **Nothing new is stored.** Customers save to `solar_profiles` and `calculations`, technicians to `technicians` (same save and review as `/technicians/apply`), companies to `companies` (same rules as `/w/new`). The older forms stay for editing.
- Technician pay on the welcome screen comes from the live price list, so it follows any change of the split.
- **Area:** without a shared location, the circle starts from the middle of the typed city (`lib/start/places.ts`, Laguna and nearby). A town that is not listed asks for the phone's location.
- Phone photos of papers are made smaller in the browser before upload (longest side 1600 px). IDs go to staff review only, never to AI. Reading a bill, licence or certificate says "Coming soon".
- "What do you want help with first?" is kept in a cookie on that computer only. It will order the tools on the company's Today page.
- Fixed on the way: saving the solar profile erased saved calculator results.

## 2027-01-06 — New front door

- **Owner's choices (2026-12-24):** the mockup is approved. The helper is **Sunny** and says "Coming soon" everywhere for now. VServe's own photos instead of stock photos. Headings use **Barlow**, like vserve.ph/vservesolar. A customer may read a bill by photo before signing in, twice a day per connection, once AI is on. AI will run on Gemini or a free Chinese provider, not Groq; the provider is not chosen yet, so nothing was built.
- **Everyone can open every tool.** `lib/tools.ts` lists them all with labels (Customers, Technicians, Companies) and an order for each kind of person. A test checks that every tool opens a page that exists.
- Home (`/`): bill slider, three doors, the "How solar works" picture, tools, VServe projects. The slider picks from a table worked out on the server (`lib/front/estimates.ts`), so no formula runs in the browser.
- `/join`: pick what you do, or sign in. `/tools` replaces "Calculate" in the menu; `/calculators` still works.
- Loans, promos and guides from the demo file are not on the site yet: lender rates may only come from `lender_products`, and guides wait for a VServe expert's check.

## 2027-01-05 — See and pick a technician

- **Owner's choices (2026-12-24):** homeowners and solar companies can see technicians and pick one. Companies hire for installation crew work, cleaning, inspection, repairs and warranty visits. Cleaning keeps VServe's prices; other work is priced by the technician. If the picked technician says no or does not answer, the customer picks again. Companies pay through VServe with a **5% fee**.
- **Yes first, pay after.** The picked technician has 24 hours to say yes (and give a price). Then the customer has 24 hours to pay, and the job is confirmed. Nobody needs a refund when a technician says no. The old way (pay, then the first technician nearby to accept) stays as a second choice for cleaning.
- **Public profile is opt-in** (`technicians.listed`): name, city, licence type, work, day rate, own words, finished jobs. Never the phone, licence number, documents or exact place. Phone numbers, emails and links are refused in the text, so jobs stay on the platform. Distance shows only for the customer's own booking, from a point rounded to about 5 km. Single profiles are kept out of search engines.
- **Order:** nearest (when the place is known), then finished jobs, then name. No paid places.
- **Fee (`service.fee_pct`):** 5% comes out of the technician's pay on every job a company hires and on work the technician prices. The owner's answer covered companies; the same 5% is used for homeowner inspections and diagnostics priced by the technician. Homeowner cleaning kept 20% at first; see 2027-01-09.
- Company jobs belong to the company: its owner and admins see and manage them, not only the person who booked. Owners and admins only can hire. A company cannot hire itself.
- Fixed on the way: a request without a price could not be cancelled.
- Not built: photos of past work, a calendar of free days, contracts or withholding tax papers for crews.

## 2027-01-04 — Roof check from address (prompt 06)

- **What Google's terms allow (checked 2026-12-24, Maps Service Specific Terms, Solar API):** solar data may be kept for up to 30 days, then must be deleted, except inside a proposal the customer asked for. Results must be shown on a Google map, with "Includes solar data from Google". So: `roof_cache` and satellite `roof_checks` are deleted after 29 days (`roof_cleanup`, daily), and only the summary on a proposal request card stays. After that the customer checks the roof again (free).
- **No tracing on the satellite map.** Google's Solar API policy page lists tracing or digitising features from its satellite images as not allowed. When there is no roof data, the customer types the roof's length, width, slope and direction instead of drawing it (prompt 06 asked for a polygon). **The design studio must follow this too** when its map arrives: panels and roof outlines may come from the Solar API or from site measurements, not from tracing. Ask Google or a lawyer before building any drawing on satellite images.
- **One lookup, not two.** Asking for BASE quality returns the best Google has for the spot, so MEDIUM is not tried first.
- **Pin fixed in the middle; the map moves under it.** Easier with a thumb than dragging a marker. Google sometimes returns the nearest house instead: if the pin is more than 5 m outside that building, we say there is no data.
- **Numbers:** panels and panel size are Google's (usually 400 W) for the whole usable roof; yearly energy is Google's DC figure less 14% losses (`roof.losses_pct`). Manual estimates use the 600 W default panel, 0.4 m edges and the default yield, and say so.
- **Limits:** sign-in needed; 5 lookups per person per day; 300 a day for the whole site, which stays inside Google's 10,000 free lookups a month (`roof.daily_per_person`, `roof.daily_total`).
- A roof check counts for a proposal request only within 100 m of the profile's pin. A manual estimate also counts; companies see which kind it is.
- `config-check` Edge Function: lists which secrets are set, names only, for setting up the live project.
- Coverage: `docs/roof-check-coverage.md`. Data near 19 of 20 places, but many photos are from 2015 to 2018, so the result warns when the photo is over 2 years old.
- **Sample workspace** (`supabase/demo/workspace.sql`): the first VServe admin owns "Demo Rooftop Solar", with 10 leads, designs, quotes, a proposal and 2 projects, and is the customer of the finished one. `supabase/demo/remove.sql` removes all of it.

## 2027-01-02 — Security and money review of the whole platform

Found and fixed (`20270102000000_public_views_read_only`, `20270103000000_security_review`; every rule has a test in `30_security_review.test.sql`):

- **Critical:** `companies_public` could be written by anyone, signed in or not, past row-level security: change, delete or raise the level of any listed company. Cause: Supabase grants every right on new views. Now read-only, and new tables and views start closed.
- **High:** a company could change which customer a lead belongs to and write the customer's consent; point an accepted contract at another proposal; add someone to its team without an invite. Those columns are closed.
- **Medium:** wrong proposal PINs were not counted on the accept step; a proposal's price could differ from the quote behind it; lead forms had no limit per company (now 200 an hour); a person could point their notices at someone else's email; one booking payment reported by two events counted as paid twice.
- **Low:** a file record could name another company's file; no browser protections against framing and content sniffing; outdated `sharp`, `postcss` and `zod`.

Checked and sound: PayMongo signature and duplicate handling, wrong amounts and late payments, payouts and refunds, cron-only functions, admin functions, private file folders, no keys in the code or its history, the test sign-in is refused on Vercel.

Still open: booking payments have no 15-minute check with PayMongo for missed webhooks (shop orders, parts orders and stages do) and booking refunds are done by hand; the customer accepts a proposal before seeing the contract terms ("The contract follows"); tests against real PayMongo and Odoo; development tools (not in the live site) have known issues to update.

## 2027-01-01 — Demo data on the live site

- **Owner's choice (2026-12-23):** sample companies and products fill the shop and company list until real sellers join (`supabase/demo/seed.sql`: 7 companies, 24 products, 37 listings; run `supabase/demo/remove.sql` to take them out).
- Everything is made up and says so: names and brand start with "Demo", a "Demo" chip replaces the Verified badge, and a banner explains it. No reviews or ratings were made up.
- Demo items cannot be ordered (no cart button, and a database trigger refuses the order). Demo companies are never matched to a homeowner's request and are not in the parts supplier list. Real companies cannot take an address that starts with `demo-`.
- **Before launch:** run `remove.sql`.

## 2026-12-31 — Homeowner system record and service requests (prompt 19)

- **Owner's choices (2026-12-23):** warranty years count from the day the system passed its tests; repairs by the original installer are paid to the installer directly, VServe records the work and takes no fee; a repeated serial goes to VServe staff first and the homeowner hears after the review; the owner can remove any company's access at any time, the original installer included.
- Record (`system_records`): made by the database at handover, or when the customer first signs in. It keeps its own copy of the handover pack, assets and document list, so nothing disappears when the installer's project does. Files the installer adds or shares after handover (CFEI, first bill) reach it too, and stay even if later hidden. Outside systems are added by the owner and marked "Owner-entered".
- Warranties: years from the accepted quote, only for panels, inverters and workmanship (the quote has no battery field). Anything missing says "Not on file". Always shown with "VServe does not promise warranty cover".
- Sharing (`record_shares`): original installer by default without an end; other companies for 7 days to 1 year. Checked on every read, files included, so revoking works at once (a file link already open keeps working for up to 10 minutes). Contracts, receipts and payments are never shared. **VServe staff cannot open records**; they see only the serial numbers to check.
- Serial checks (`serial_flags`): 4 to 60 letters and numbers with at least one number; the same serial on two systems is flagged. Staff clear it, or confirm it with a note that is sent to the homeowner (`/admin/serials`).
- Service requests (`service_tickets`): to the original installer (48 hours, `service.response_hours`), or to verified technicians through the normal booking and payment. When the installer does not answer, the owner is told and chooses, because a technician booking costs money. The technician who accepts can read the record until the job is finished, if the owner agreed. Work and new serials change the record only when the owner approves.
- Export: one printable page (PDF from the browser) and a ZIP with every document, the equipment list and production, written by a small ZIP writer (no new dependency). A file that cannot be read is listed in `MISSING-FILES.txt`. The warranty claim packet works the same way.
- Not built: inverter cloud connections (out of scope), scanning serial labels with the camera (typed for now), optimiser and battery warranty years from the quote.

## 2026-12-30 — Project delivery, permits, handover and referrals (prompt 18)

- **Owner's choices (2026-12-23):** referral rewards are paid by **installers who join the programme**, taken from their last stage payment; the draft rates stay (1.5% for a referrer's 1st and 2nd finished install in a calendar year, 2% for the 3rd to 5th, 3% from the 6th; battery excluded); codes go to **customers with a finished installation and ambassadors VServe approves**; no perk for the friend for now. Full rules in `docs/referrals.md`.
- Projects (`projects`): created by the database when a proposal is accepted. Install checklist with photos (`delivery.checklist` setting), serial numbers (confirmed parts deliveries for the lead show by themselves), commissioning tests signed by a PRC REE or RME on the company's licence list, then handover. Order is enforced: checklist, tests, handover.
- Permits (`project_permits`): electrical permit, CFEI, utility application, two-way meter, first net-metered bill. Each step belongs to the company or the customer, with number, document and reminder date. Filing a step sets the reminder from `delivery.permits` (3, 7, 10, 10 and 30 working days; weekends skipped, holidays not). `projects_tick` reminds at 08:10 Manila on the date and every 7 days after.
- Customers see stage, checklist, shared photos, permits and test results at `/me/projects/[id]`. Team notes, and photos the company hides, are never sent to them.
- Handover pack: a frozen copy (equipment, serials, as-built layout, single-line diagram, tests, warranties from the accepted quote, monitoring, maintenance), printed to PDF from the browser. The page tells staff never to write passwords in it.
- Not built: the draft's maintenance-booking reward (this version pays for installations only), inspector or utility accounts, automatic utility status.

## 2026-12-29 — Equipment marketplace, part 3: shipping, release, disputes, refunds and Odoo (prompt 17)

- **Owner's choices (2026-12-22):** a project stage is released when the customer confirms, or 7 days after the installer marks it done with no dispute (same as shop orders); buyer or seller can cancel a paid shop order before it ships, with an automatic full refund; after a partial refund the 5% commission is taken on what the seller keeps; "Sold by VServe" orders become **draft quotations** in Odoo.
- Shipping (`ship_order`): one distinct serial per panel, inverter and battery (`shipments`, `shipment_serials`). The seller then records delivery, which starts the 7 days (`marketplace.release_days`). A purchase order is released when the buyer confirms delivery with the photo and serials, or 7 days after the supplier records delivery.
- One way out for held money (`settle_sale`): refund part or all, the rest to the seller less commission. Commission is on the item total, never the delivery fee, and never on project stages. VServe's own sales get no payout. `sales_release_tick` runs every 15 minutes.
- Payouts (`sale_payouts`) are a list for VServe staff on `/admin/sales`: send by bank, write the reference. Only the seller and VServe see the commission.
- Disputes (`sale_disputes`): either side, with a reason and up to 5 photos, while the money is held. The clock stops; an admin sets the refund and writes why within 7 days (`marketplace.dispute_days`); logged to `audit_log`. A review of that installer waits while a project dispute is open. The page tells staff when a seller has 3 upheld disputes in 12 months.
- Refunds (`sale_refunds`) go through the PayMongo API in the `reconcile-payments` function. Each is claimed first and never sent twice: if PayMongo's answer is lost, it waits for a person. **QR Ph refunds are a link the buyer must open within 3 days**; it is emailed to the payer only and never stored where the seller can read it. Payments that were late, doubled or the wrong amount now get a refund row by themselves.
- Odoo (`odoo-sync` function, every 15 minutes): each VServe listing can have an Odoo SKU (internal reference). Paid orders go through a retry queue (`odoo_jobs`: 8 tries, then staff). A retry finds the first quotation by our order number, so there is never a second one. Cancelled orders get a note on the quotation; nothing is confirmed, cancelled or deleted in Odoo. Stock = Odoo's free quantity less units in open shop orders, because draft quotations reserve nothing. Odoo 19+ uses the JSON-2 API; set `ODOO_LOGIN` for older versions (JSON-RPC). Not yet tried against a real Odoo.

## 2026-12-28 — Equipment marketplace, part 2: cart, checkout and payments (prompt 17)

- **Owner's choices (2026-12-22):** each seller sets a delivery fee per order (`listings.delivery_fee_centavos`) and can offer free pickup (`pickup_ok`); purchase orders paid online carry the same 5% commission as shop orders; project milestone payments carry **no** commission.
- Cart (`cart_items`, `cart_set`): signed-in buyers only. Checkout (`checkout_cart`) makes one order per seller in one charge. Prices come from the listing at checkout (quantity prices only when buying for a company the buyer belongs to); delivery fee = the highest fee among that seller's items, 0 for pickup. Stock is taken at checkout and put back if the charge is not paid within 60 minutes (`marketplace.payment_minutes`, `charges_tick` cron every 5 minutes). Order numbers `VS-000001`.
- One payment path for everything (`charges`): shop orders, parts purchase orders (`pay_purchase_order`, owner or admin of the buyer) and project milestones (`request_milestone_payment` by the installer's owner, admin or sales; amounts from the accepted proposal's payment plan; `pay_milestone` by the customer). The PayMongo checkout session carries the charge id.
- A charge is marked paid only by `record_charge_payment`, called by the signed webhook (event id stored, duplicates ignored) or by the `reconcile-payments` job (every 15 minutes, asks PayMongo about unpaid sessions, so a missed webhook is caught). Each PayMongo payment counts once (`charge_payments`). A payment for the wrong amount, for an expired charge or a second payment for the same charge is recorded and added to `refund_due` for staff; it never marks anything paid.
- Release to sellers, payouts, disputes, refunds and the Odoo sync come in part 3.

## 2026-12-27 — Equipment marketplace, part 1: catalogue and listings (prompt 17)

- **Owner's choices (2026-12-22):** payments are held by VServe and paid out to sellers (option A in `docs/paymongo-holds.md`, built so PayMongo Platforms can replace it); commission **5%** of each sale (`marketplace.commission_pct`, deducted at release); sellers must be **Verified or Pro** (`marketplace.seller_min_level`); project milestone payments use the same rails. Legal review of holding sellers' money is still needed before third-party sales go live.
- Catalogue: `products` gains mounting, cable, protection, kit and accessory categories. Panels, inverters and batteries keep their full electrical checks, so only complete products can be used in designs (`designReady` in `lib/catalog/specs.ts`, shared with the studio). A product becomes public once a seller lists it.
- Listings (`save_listing`): owner or admin of a Verified company; price, up to 5 quantity prices for business buyers (start at 2, rise in quantity, fall in price, below the unit price), stock, days to ship, warranty, ships from, returns policy (required). Listings leave the shop when paused or when the seller drops below Verified.
- Shop (`/shop`): search by brand and model, category, in-stock filter, sort. "Best match" = in stock first, then lowest ₱/W (panels) or ₱/usable kWh (batteries) or price, then fastest delivery, then seller rating (Bayesian, prior 4.0, weight 5). Ranking code gets no seller identity (`lib/market/rank.ts`, tested). Compare up to 4. VServe's company is set by an admin (`admin_set_vserve_company`); its listings show "Sold by VServe".

## 2026-12-26 — Financing (prompt 16)

- **Owner's choices (2026-12-22):** VServe gets no referral fees from lenders today (the page says so; a product's fee note is shown if one is added). VServe staff send applications to lenders by hand: the application lands in the admin queue, staff open the lender package and set the status. Income, debts, income range and membership numbers are wiped 6 months after an application closes (`loans.retention_months`).
- Lender products are kept by VServe admins (`admin_save_lender_product`), each with an https source link and a checked-on date that cannot be in the future. Customers see a product only while it is switched on and was checked in the last 60 days (`loans.stale_days`, enforced by row-level security and again in the app). "Checked today, no change" re-dates a product. Every change is audited.
- `/financing` (screen C4) runs `loanCompare` over the visible products, one card per product at the term with the best monthly cash flow, sorted by cash flow; ineligible offers are shown with their reason (`loanEligibility` in `@vserve/calc`: minimum loan, maximum loan, type of work). Every rate shows its checked-on date and source. "Can I afford it?" runs `affordability` on the server with the 35% guide at the best eligible offer's rate and term; nothing typed there is stored.
- Applications (`submit_loan_application`): sign-in, the privacy notice, and an explicit consent naming the lender and the fields shared. The database works out the down payment, loan and monthly payment; for a proposal the price comes from the proposal, not the form. Statuses: submitted (with VServe) → sent → contacted → approved / declined / withdrawn; declines and closes need a note; the customer is emailed at each step.
- Encryption: the four financial fields are `pgp_sym_encrypt`ed with a random key in Supabase Vault (`finance_key`; plain-Postgres test runs keep it in a locked table). The encrypted columns are not granted to any API role, so they are read only through `my_loan_applications` (the customer) and `admin_loan_package` (admins, logged to `audit_log`). Companies see only the loan status on their lead (`lead_financing`).
- A lead cannot move to Contract while a loan on it is pending, unless the customer chooses "Go ahead without waiting" (trigger `loan_contract_gate`).
- Not built: lender APIs and a lender portal (out of scope), document uploads (the checklist records what the customer has ready).

## 2026-12-25 — Proposal requests, lead credits and reviews (prompt 15)

- **Who gets requests (owner, 2026-12-21):** installer and EPC companies at **Basic level and up** whose service area covers the address, or whose cities list includes the customer's city; not paused, under their monthly limit, and not the customer's own company. Up to 3 per request.
- **Ranking (owner): a fixed, published order:** verification level (Pro, Verified, Basic), then Bayesian rating (prior 4.0, weight 5), then median response time, then distance. Seller identity is never an input. The reasons are stored on each invite and shown to the company.
- **Complete profile (owner):** address and map pin, roof type, average monthly kWh, goal, budget, name and mobile number, and the **satellite roof check**. Until prompt 06 (roof check) is built, no real customer can send a request; test mode has a stand-in roof check.
- **Lead credits (owner):** VServe adds credits by hand (admin page); every company gets **5 free credits once** when it first reaches Basic (`marketplace.starter_credits`). Accepting a request costs 1 credit; credits never go below zero, and one invite is charged at most once.
- **Lead cards** show barangay, city, usage, roof check, goal, budget, timeline and financing interest; never name, phone, email or street. Accepting creates a CRM lead (source `marketplace`) with the contact details and a profile share. Companies have 24 hours; on decline or expiry the slot goes to the next company once.
- **Comparison (C3):** each company's latest proposal, scored with the same quote checker as everyone (`quoteScore`): price per kWp with the battery taken out, production claim against the typical yield, sizing against the customer's use, and the 12 items in writing. The customer accepts while signed in (no link or PIN); the other companies are told.
- **Reviews (owner): a job is completed when the company moves the lead to Commissioned (or later).** Reviews open 14 days later and close after 180, once per job. Contact details or links, bad language, copied text and accounts under 7 days old are held for VServe to check; everything else is published. Companies reply once. Ratings count published reviews only; public pages show first name and initial, and how many reviews were removed. Review photos and the Claude flag suggestion are not built yet.

## 2026-12-24 — Parts price requests and notifications (prompt 14)

- **Notifications (owner, 2026-12-21): email only for now, SMS later.** Every notice goes to one outbox table (`notifications`). Email is sent by the `send-notifications` Edge Function through Resend once the `EMAIL_API_KEY`, `EMAIL_FROM` and `SITE_URL` secrets are set; pg_cron calls it every minute with a random key kept in Supabase Vault. SMS copies are queued only when the `notify.sms.enabled` setting is turned on, and are sent once an SMS provider adapter is added (`smsProviderFor` in `supabase/functions/_shared/notify.ts`) with its secrets. Until then nothing is lost: rows wait in the queue.
- **Who can be a supplier:** any company can turn on "Selling parts" (distributors, or installers that also sell) and set regions (the 18 PH regions), authorised brands and a quote contact. Buyers see suppliers that are verified, serve the delivery region and list an asked brand as "suggested"; they can still pick any active supplier.
- **Roles:** buyers are owner, admin and engineer (docs/supplier-rfq.md); on the supplier side owner, admin and sales answer requests and dispatch orders. Recording a payment is owner or admin.
- Requests go to 2–8 suppliers with a deadline 2 hours to 14 days away (default 48 hours); unanswered suppliers get a reminder 12 hours before and expire after. Suppliers can change prices until the deadline, except while a stock hold is active. Stock holds are per quote line, last 72 hours and lapse on their own.
- **Award:** one supplier per line, split allowed; one purchase order per supplier, numbered `PO-YYYY-NNNN` per buyer, totals computed in the database (round(qty × unit price) per line, plus that supplier's delivery fee). Alternatives must be accepted line by line. An alternative marked as changing electrical specs on a signed design is blocked until a newer design version is signed.
- Purchase orders are printable pages (print or save as PDF), not stored PDF files. Delivery needs a photo and the receiver's name; panels, inverters and batteries need one serial per unit, saved against the project (lead) for the homeowner system record later. Payment stays offline (bank transfer or terms), recorded by the buyer.
- Supplier metrics shown to buyers: average response time, share of quotes won, on-time delivery.

## 2026-12-23 — Technician marketplace (panel cleaning and service)

- Built inside this platform from `docs/maintenance-spec.md`. **Technicians can be individuals or companies** (a company applies through its owner or admin; its owner, admin and installers act for it). VServe staff approve or reject with a reason; 3 strikes or an expired licence suspend.
- **Prices:** cleaning uses the spec's tiers (stored in `service_prices` with a version; the booking keeps the price it was made at). Inspection, diagnostics and cleaning above 10 kWp are **quote requests**: VServe sets the price and technician share by hand, then the customer pays.
- **Payment:** PayMongo Checkout through the `create-checkout` Edge Function; a booking is paid only when the `paymongo-webhook` function verifies the signature and records the event (duplicates ignored; a second or late payment creates a refund to send). 60 minutes to pay. Until the keys are set, "Pay online" says payment is not switched on.
- **Refunds:** full refund if the customer cancels before a technician accepts, or if no technician accepts in 24 hours. After acceptance, a cancel request goes to VServe as a dispute and VServe decides. Refunds and technician payouts are listed for VServe to send by hand in the PayMongo dashboard and by bank or e-wallet; API refunds and payout tracking come later.
- **Job flow:** first technician to accept gets it (within 20 km, widening to 40 km after 12 hours). Exact address and phone show only after acceptance. At least 2 before photos to start, 2 after photos and the full checklist to finish; the customer approves, or it is approved automatically after 48 hours. One free date change. Problems (no-show, unsafe roof, system bigger than booked, unable to do the work, other issue) go to VServe as disputes.
- Timers (payment expiry, radius, no-technician refund, auto-approval, licence expiry) run every 5 minutes with `pg_cron`. Not built yet: the 15-minute missed-webhook check against PayMongo, notifications (in-app only for now), reviews of technicians.

## 2026-12-22 — Quote maker and proposals (prompt 13)

- **Costs come from each company.** A company's price list fills in as people type costs in quotes (keyed by catalogue product, parts rule or item name), and later quotes reuse them. Lines with no cost block sending. Customers never see costs or margin: the proposal is a separate snapshot built from chosen fields only, and a test checks the page for leaks.
- **Pricing:** price = cost ÷ (1 − margin) per line (margin capped at 95%, company default from company details), discount before VAT with a reason, 12% VAT when the company is VAT-registered, price per kWp flagged against the configured range. All in integer centavos (`quoteTotals`, checked against `quoteMargin`). Milestone amounts add up to the total exactly.
- Quotes start only from a **signed-off design version**; up to 3 options, each from a signed version. Standard lines added when missing: labour and installation, permits, net-metering processing, delivery. Quick "Preliminary" quotes from a calculator estimate are not built yet.
- Payment milestones start from the example in `docs/quotes-proposals.md` (30% contract, 60% delivery, 10% commissioning); each company edits its own. Validity at most 30 days.
- **Proposal link:** 24 random bytes, only its SHA-256 stored; optional 4–6 digit PIN (10 wrong tries lock it for an hour), kept in an http-only cookie, not the address. A newer version withdraws the older link. Expired or withdrawn proposals cannot be accepted.
- **Acceptance** stores the name, time, IP, user agent and the snapshot hash; the lead moves to Won, a contract record is created with the company's contract terms, and the salesperson gets a task. Sending moves the lead to Proposal sent. Notifications are in-app tasks and timeline notes until an email/SMS provider is chosen.
- **Contract:** until an e-signature provider is chosen, the company uploads the signed contract to the lead's files and attaches it.
- **PDF:** the proposal prints cleanly from the browser ("Print or save as PDF"), including on phones. No PDF library added.
- Savings use the platform settings (rate, export credit, degradation, escalation, discount rate) and the quote's own upkeep and inverter-replacement figures; when those are blank the proposal says they are not included. The escalation slider changes only the page.
- Financing shows current `lender_products` rows with their checked-on dates; there are none yet.

## 2026-12-21 — Technician (maintenance) marketplace goes inside this platform

- Owner's choice: the maintenance marketplace from the `vserve-solar-starter` kit (cleaning, inspection and inverter diagnostics bookings by verified technicians) will be built as a module of this platform instead of a separate app. It reuses sign-in, company verification, licences and, later, PayMongo payments.
- Not started yet. Its spec (statuses, technician verification, cleaning prices, edge cases) is in the owner's project as `starter-kit/docs/maintenance-spec.md`; it will be copied into `docs/` with a prompt when it is scheduled. Open decision there: prices for general inspection and inverter diagnostics.

## 2026-12-21 — Parts list, drawings, report and sign-off (prompt 12, parts 2 and 3)

- **Parts rules (owner's choice):** each company keeps its own rules in Company settings → Parts rules: an item, a quantity, what it is counted per (panel, kWp, string, MPPT in use, inverter, battery, design, metre of DC run, metre of AC run), an optional roof type, a unit and whether to round up. No platform defaults. Panels, inverters, battery and string fuses come from the design itself. The studio says which kinds of rule are missing (mounting, cables, protection, labour) and lines that need a cable length say so instead of guessing.
- The roof type for the parts list is chosen in the studio. Hand edits (quantities, removed lines, added lines) are kept with the draft; the parts list is worked out on the server and saved with each version. Quantities only; prices come in the quote maker.
- **Drawings:** a single-line diagram (strings → string fuses when needed → DC isolator → inverter → AC breaker → meter → grid; battery beside a hybrid inverter) and a layout plan (edge lengths, numbered panels, obstructions with heights, north arrow, 5 m scale bar), generated as SVG and snapshot-tested. Ratings stay on the parts list.
- **Report and PDF:** each version has a design report page (system, layout, energy and shading, strings and diagram, warnings and overrides, parts list, assumptions and data sources, disclaimer). PDFs come from the browser's "Save as PDF"; the SVG drawings can be downloaded. No PDF library was added, and files are not stored yet (`design_assets` stays empty).
- **Sign-off (owner's choice): PRC REE only.** Licences in Company settings can now be linked to a team member. Only that member can sign, with their own licence, which must have a valid expiry date, and only a design marked Ready. The version records who signed, when and the PRC number. A database trigger stops any change to a signed version (even by server functions); saving again makes a new draft version.

## 2026-12-21 — Electrical checks and "Ready for quote" (prompt 12, part 1)

- Inverters and batteries join the catalogue with the same rule as panels: every datasheet value is required (inverter: type, AC kW, phases, AC voltage, max DC voltage, MPPT count and range, max short-circuit current and string inputs per MPPT; battery: usable kWh, nominal voltage, max discharge kW). No real models are pre-loaded.
- Strings are entered per MPPT (strings in parallel × panels in series, same length on one MPPT). "Suggest strings" spreads the panels over the MPPTs within the temperature limits.
- **No made-up engineering defaults:** the site's lowest air temperature, hottest cell temperature, cable lengths and sizes, and DC/AC voltage-drop targets are entered per design. Until they are, a warning asks for them. Company defaults can be added once the owner and engineer agree the values.
- AC voltage drop uses the two-way formula for single and three phase (conservative for three phase). Cables are copper.
- Warnings are worked out on the server when a version is saved. "Ready for quote" (`mark_design_ready`) needs the latest version to have panels and an inverter and every warning overridden with a reason of at least 10 characters; the override records who and when. Any new version goes back to Draft.
- Who: the same roles that design (owner, admin, sales, engineer). Engineer sign-off with a PRC number comes in part 3.
- Waiting on the owner for part 2 (parts list): mounting quantities per roof type, cable sizes and the +10% rule, protection devices, labour lines, and whether sign-off needs a PRC REE or also an RME.

## 2026-12-21 — Energy and shading (prompt 11)

- **Energy source:** PVWatts v8 (NLR, formerly NREL) first, PVGIS 5.3 as fallback (owner's choice, comparison in `docs/energy-sources.md`). Each roof plane is simulated per kWp with its tilt, azimuth and the company's system losses (default 14%, PVWatts' documented default; column `design_settings.system_losses_pct`). PVWatts runs as a fixed roof mount (`array_type=1`) with standard modules and hourly output.
- Until `NLR_API_KEY` is set as a Supabase secret, the `simulate-energy` Edge Function uses PVGIS directly and the panel says so in its data sources.
- **Cache:** results are stored in `energy_cache` (not company data; Edge Function only) by latitude/longitude rounded to 0.01°, tilt and azimuth to 1°, losses to 0.1%. Reopening a design shows the energy saved with its latest version and makes no API calls; re-running an unchanged layout is a cache hit. At most 12 new lookups per request. A warning is logged when PVWatts says fewer than 100 calls are left.
- **Shading:** no Google Solar API yet (needs the Google key). Shading comes from the obstructions drawn in the studio: the sun's position on the 15th of each month at every mid-hour (NOAA formula), a ray from 5 points on each panel against each obstruction's outline extruded to its height. Only direct light is blocked; each hour is weighted by the plane's own energy and beam share from the weather data. Linear model: string mismatch is not modelled, so real losses on string inverters can be higher; this is stated with the results.
- **Heights:** obstruction heights are entered as metres above the eave; panel heights rise with the plane's pitch from its lowest corner. All planes are assumed to share the eave level.
- **Customer use:** the lead holds one average monthly kWh, so the chart compares each month with that average. Self-use = the smaller of production and use × daytime share, month by month (same rule as the bill calculator). Without a daytime share on the lead there is no self-use estimate.
- Energy, shading per panel and the data sources are saved with each design version. Known limit: a member could call the save function directly with made-up numbers; the engineer's sign-off (later prompt) should re-run the estimate before signing.
- Still needed: an NLR API key, and monthly production from 2–3 installed systems to check both sources.

## 2026-12-17 — Design studio part 1 without the map (prompt 10)

- Built first without Google Maps (the key is not available yet): roof planes are drawn on a 1 m grid or added as rectangles by size; the satellite layer and Solar API import come when the key arrives.
- Roof geometry lives in `@vserve/calc` (`roof.ts`), with no added library: local metres from latitude/longitude (WGS84 radii, < 1% error checked on 10–30 m roofs), per-edge setbacks (ridge setback on edges facing up the slope), polygon fill on the sloped surface. On rectangles it matches `panelFit` (golden vectors and a size sweep). Turf.js was not needed for this; it can still be used for map work later.
- Who designs: owner, admin, sales and engineer. Installers and viewers read. (Assumed; easy to change.)
- Company defaults: edge setback 0.4 m and ridge 0.6 m (docs/design-studio.md); panel gap 0.02 m (the panelFit test value) until a company sets its own.
- Panel models: VServe admins keep the platform catalogue; companies add their own. A panel needs every datasheet value (power, size, Voc, Isc, Vmp, Imp, temperature coefficients, max system voltage, max series fuse) before it can be chosen. No real models are pre-loaded, because specs must come from datasheets.
- Autosave keeps the work in progress on the design; "Save version" makes a numbered version. Panel count and kWp of a version are worked out on the server from the panel model.
- Phones get a read-only view.

## 2026-12-17 — Site survey (prompt 09)

- Owner's choices: everyone but viewers (owner, admin, sales, engineer, installer) can fill in and complete surveys. Required before Complete ("core items"): roof material and condition, roof access, usable roof length and width, main breaker rating, free slots in the main panel, meter type, inverter location, cable route length, and photos of the roof, the main breaker and panel, and the utility meter. The database checks this on Complete.
- Offline: the phone keeps a draft and a photo queue in IndexedDB. Photos are shrunk to 1600 px JPEG on the phone and leave the queue only after the server confirms them; each photo has an id made on the phone, so a retry never makes a copy. Retries back off from 2 seconds to 5 minutes.
- Conflicts: last write wins per field, by the time the field was changed on the phone (times more than 5 minutes ahead of the server are treated as now).
- A small service worker (`/sw.js`, no added library) keeps the survey page and app files on the phone after one visit with a connection. Production builds only.
- Complete needs a connection and everything sent. A completed survey shows on the lead page and is stored in `site_surveys` and `survey_photos` for the design studio.

## 2026-12-17 — Ad lead webhooks (prompt 08, part 4)

- Google Ads lead forms: each company makes a webhook key (shown once, stored as a hash) and pastes it with the `google-leads` URL into Google Ads. The key in each delivery picks the company.
- Meta Lead Ads: one `meta-leads` webhook for the platform's Meta app, checked with the app secret (`X-Hub-Signature-256`). The Facebook Page in each delivery picks the company; the lead is read from the Graph API with that Page's token. Page tokens are stored in a table only the server can read. Live use waits for Meta's app review (`docs/meta-app-review.md`).
- Each provider lead is saved once (`ad_lead_receipts`), so repeated deliveries do not make duplicates.
- Name, phone, email and city are matched automatically; companies map other questions to a field, a note or ignore. Leads arrive as New with consent recorded at delivery (people agree on the platform's form).
- Google's test leads are added with "Test:" before the name.

## 2026-12-17 — Website widget (prompt 08, part 3)

- Companies paste one script tag (`/widget.js`, with `data-company`) on their own site. It shows the platform's calculator and contact form in an iframe; leads arrive as "Website widget".
- The widget only works on the websites the company lists (up to 10 exact origins, such as https://www.example.ph). The iframe checks the embedding page from the browser's Referer; no Referer means no widget. The form then carries a signed token (2 hours) naming that website, and the server checks it again before saving.
- Same spam limits and consent as the landing page form.

## 2026-12-17 — Landing pages (prompt 08, part 2)

- One landing page per company at `/{company}/get-solar`, from 3 templates (bill calculator, roof check, customer stories). Owners and admins edit the words, top colour (3 design-system colours), one photo (up to 2 MB), up to 3 customer stories and the Google title and description. Drafts are visible only to the team.
- The bill template's quick estimate uses the shared calculator engine with defaults from the settings table, and says the date of the prices.
- The roof-check template explains the steps and asks for the city; the satellite roof check itself arrives with prompt 06.
- The public form needs a name, a mobile number and consent. Spam limits: a hidden field for bots, and 5 forms an hour per connection (the IP address is stored only as a salted hash; salt in `LEAD_IP_SALT`). The same mobile number to the same company within 24 hours adds a note to the existing lead instead of a new one.
- Company web addresses can no longer use the names of top-level pages (calculators, companies, sign-in and others), because landing pages share the top level.

## 2026-12-17 — Campaigns and cost reports (prompt 08, part 1)

- Each campaign can have a UTM name. A lead whose link carries `utm_campaign` with that name joins the campaign automatically. Staff can also pick a campaign when adding a lead (for flyers and events).
- Only these UTM keys are kept on a lead: utm_source, utm_medium, utm_campaign, utm_term, utm_content, gclid, fbclid.
- Spend is entered per month. Reports count the spend for the months in the chosen period (Manila months).
- Cost by source: Facebook/Instagram campaign spend counts toward Meta ad leads, and Google campaign spend toward Google ad leads. Other sources show counts without cost.
- Cost per site survey and per won project count leads that got at least that far.

## 2026-12-16 — CRM reports (prompt 07, part 3)

- Reports cover leads added in a chosen period (30 days, 90 days, 12 months, all time; default 90 days).
- Stage conversion: a lead counts for every stage up to the furthest it reached, even if it was later lost or skipped stages.
- Average days per stage uses only stays that have ended.
- Pipeline value is the deal value of open leads, meaning stages before Won. The pipeline board's "Pipeline value" uses the same rule (before, it also counted Financing to Commissioned).

## 2026-12-16 — Customer onboarding link (prompt 07, part 3)

- A link works once and for 14 days. Making a new link stops the old one. Only its hash is stored.
- The customer signs in with their email first, so the details belong to their own customer profile, which is then shared with the company (`profile_shares`).
- Consent to use the details is required; consent to share with a lender is a separate, optional tick.
- Blank answers keep what the company already had on the lead.
- Bills sent through the form go into the company's lead files (where the team can read them), not the customer's private `bills` table, which stays owner-only. Up to 12 bills, 10 MB each, 20 MB per send, for one day after the form is sent.

## 2026-12-16 — Lead screen and bill reading (prompt 07, part 2)

- The qualification score is set only by the database (trigger `lead_score`), from the five checks and `crm.score.pointsPerCheck`. Nobody can write it directly.
- Bill reading runs in the `read-bill` Edge Function with the Claude API (tool call with a strict schema). At most 3 reads per lead in 24 hours (`record_bill_read`), editors only, images never logged. Any value under 0.8 confidence must be ticked as checked by a person before it is saved; values the reader could not find are left blank.
- Until `ANTHROPIC_API_KEY` is set as a Supabase secret, the function answers "not switched on yet" and people type the values. Local tests use the test stand-in.
- Messages are copied (or opened in the phone's SMS, email or Viber app) and logged. Sending through an SMS or email provider waits until one is chosen.

## 2026-12-16 — CRM rules (prompt 07)

- **Who changes leads:** owner, admin and sales create, edit, assign and move leads and send messages. Engineer and installer can view leads and add notes. Viewer only reads.
- **Qualification score:** 5 checks worth 20 points each (has bill data, owner not tenant, budget fits the estimate, timeline 3 months or less, roof suitable). Hot 80 or more, Warm 40–79, Cold below 40. Weights and thresholds are settings (`crm.score.*`).
- **Working hours for SLAs:** Monday to Saturday, 8:00 to 17:00 Manila time by default; each company can change its hours and stage SLAs. Default SLA: new leads contacted within 2 working hours; other stages have no SLA until the company sets one.

## 2026-12-03 — Basic level and team roles

- Basic verification needs a **verified email** (from sign-in) instead of a verified phone. `docs/trust.md` updated.
- Team roles for now: **owner** and **admin** manage the team and the company details (and submit verification documents); **sales, engineer, installer and viewer** can see the company but not change it. Each role gets its own powers when its module arrives (CRM, design studio, delivery). There is always exactly one owner; nobody can remove or demote the owner.
- Team invites are links tied to the invited email and expire after 7 days. Until an email provider is chosen, the owner copies the link and sends it (email, Viber, etc.).

## 2026-11-30 — Email sign-in instead of phone OTP (for now)

- Customers and company staff sign in with a 6-digit code sent by email (Supabase Auth email OTP). No passwords.
- No SMS provider yet. Phone sign-in can be added later; accounts keep working because a user can have both an email and a phone.
- A mobile number (+639 format) is still collected on the profile for contact.
- Team invites go by email.
- Before launch: set up a custom SMTP sender in Supabase (the built-in sender is rate-limited and meant for testing).

## 2026-11-30 — Supabase project in Singapore

- Hosted project `dnirjmyloisuccuqfmwn` ("Vserve Solar App (SG)", ap-southeast-1) replaces the first project, which was in Mumbai. The Mumbai project is paused.
- Before sign-in works, the Supabase dashboard needs: Authentication → Email Templates → Magic Link showing `{{ .Token }}`, and Authentication → URL Configuration → Site URL set to the deployment address.

## 2026-11-30 — Demo deployment

- The Vercel project `vserve-solar-platform` deploys `main` and is open to anyone.
- `SITE_NOINDEX=1` keeps search engines from indexing it until launch.
