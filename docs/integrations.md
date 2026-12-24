# Integrations

All third-party calls run server-side behind an interface (`packages/integrations/<name>`) with a fake implementation for tests and local dev. Keys in Supabase secrets / Vercel env. Each integration logs request ids, latency and errors (never personal data or images), caches where terms allow, and has a usage alert.

| Integration | Used for | Phase | Notes to check before building |
| --- | --- | --- | --- |
| Google Maps JavaScript API, Geocoding, Places Autocomplete | Address entry, satellite map in roof check and design studio | 1 | Map ID with satellite; restrict keys by HTTP referrer / server IP; budget alerts |
| Google Solar API (buildingInsights, dataLayers) | Roof segments, panel potential, flux and shade rasters | 1 (roof check), 2 (studio) | PH coverage partial, mostly BASE quality; handle "not found"; Built: `roof-check` Edge Function, secret `GOOGLE_MAPS_SERVER_KEY`; kept 29 days (terms allow 30); no tracing on satellite images |
| NLR (formerly NREL) PVWatts v8 API, `developer.nlr.gov` | Per-plane energy simulation (primary) | 2 | Built: `simulate-energy` Edge Function, secret `NLR_API_KEY`; dataset NSRDB PSM V3 Himawari TMY 2020 for PH; cached in `energy_cache` |
| PVGIS 5.3 API (JRC) | Fallback simulation (PVcalc monthly + seriescalc 2023 hourly shape) | 2 | Built; free, no key; PVGIS-ERA5 2005–2023 for PH; cached the same way |
| Claude API | Bill reading, lead message drafts, proposal summaries in plain Taglish, review moderation hints | 1+ | Server only; structured JSON outputs; per-tenant usage caps |
| Gemini API | Sunny: questions about solar, reading a bill or a DTI or SEC certificate (owner's choice, 2026-12-24) | 5 | Built: `sunny` Edge Function, secret `GEMINI_API_KEY`; photos only with a paid key (`SUNNY_PHOTOS=on`), because Google may keep and read what is sent with a free key; limits in `sunny.limits`; for people 18 and older |
| PayMongo | Checkout, milestone payments, refunds | 4 (3 for lead credits) | Webhook signature, idempotency, test mode in dev/staging |
| Meta Lead Ads webhooks | Lead capture from Facebook/Instagram ads | 2 | App review for leads_retrieval; per-company page connection. Built: `meta-leads` Edge Function; steps in `docs/meta-app-review.md` |
| Google Ads lead form webhooks | Lead capture from Google Ads | 2 | Per-company webhook key. Built: `google-leads` Edge Function |
| SMS provider (PH sender ID) | Reminders; phone sign-in later (email sign-in for now) | later | Sender name registration |
| Email (Resend or similar) | Proposals, notifications | 1 | SPF/DKIM per domain |
| E-signature provider | Contracts | 3 | Choose one with valid electronic signatures under the PH E-Commerce Act; legal review |
| Odoo | VServe's own listings, stock and orders | 4 | JSON-2 API (Odoo 19+) or JSON-RPC, user with limited rights; retry queue (`odoo-sync`) |
| Google Open Buildings | Footprints where Solar API has none | 2 | Pre-load PH service-area tiles into PostGIS; footprint only |
