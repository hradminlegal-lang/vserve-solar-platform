# Meta Lead Ads: app setup and review steps

What VServe must do before Facebook and Instagram lead ads can reach companies' pipelines
(prompt 08). Until then, companies can save their Facebook Page in **Settings › Ad lead forms**;
the `meta-leads` Edge Function answers "not configured" and nothing is lost on Meta's side (leads
stay in the company's Meta Leads Center).

Check each step against Meta's current documentation before doing it; Meta changes names and
requirements often. Sources used (December 2026): Meta's "Webhooks for Lead Ads for CRM"
quickstart, "Retrieving Leads", and the App Review FAQ.

## 1. Business and app
1. Verify **VServe Trading** in Meta Business Manager (business verification). Meta may ask for it
   after the permission review.
2. Create a Meta app (type **Business**) owned by that business, with the **Capture & manage ad
   leads with Marketing API** use case.
3. In the app settings add: privacy policy URL (the platform's `/privacy`), terms URL, a data
   deletion instructions URL, an app icon and a contact email.

## 2. Webhook
1. Add the **Webhooks** product. Object **Page**, field **leadgen**.
2. Callback URL: `https://<supabase-project>.supabase.co/functions/v1/meta-leads`.
3. Pick a long random **verify token**. Save it and the app's **App Secret** as Supabase secrets:
   `META_VERIFY_TOKEN`, `META_APP_SECRET` (Dashboard › Edge Functions › Secrets). Never in code.
4. Meta calls the URL with `hub.challenge`; the function answers it when the verify token matches.
   Every POST is checked against `X-Hub-Signature-256` with the App Secret.

## 3. Permissions to request in App Review
Meta's lead ads quickstart lists, for webhooks plus reading the lead:
- `leads_retrieval`
- `pages_manage_metadata` (to subscribe the app to each company's Page)
- `pages_show_list`
- `pages_read_engagement`
- `pages_manage_ads` (named by the App Review FAQ for lead ads)
- `ads_management` (listed in some of Meta's lead guides; request only if Meta's review asks for it,
  since unneeded permissions are a common reason for rejection)

For each: describe the use ("A Philippine solar installer connects its Facebook Page so leads from
its lead ads appear in its CRM on VServe Solar; we read only the lead's form answers") and record a
screencast showing: the company connecting its Page, a test lead made with Meta's **Lead Ads
Testing Tool**, and that lead appearing in the pipeline.

## 4. Connecting a company's Page (after approval)
Today the company pastes its Page ID and a Page access token (from a person with the ADVERTISE task
on the Page). After approval, replace the paste with **Facebook Login for Business**: the owner
logs in, picks the Page, and the server exchanges the token for a long-lived Page token, saves it
with `set_meta_page_token`, and subscribes the app to the Page's `leadgen` field.

## 5. Test before going live
1. Meta's Lead Ads Testing Tool: create a test lead on a connected Page.
2. The lead appears once in the company's pipeline as "Meta ads", with unmapped questions in a note.
3. Send the same test webhook twice (Meta retries): still one lead.

## Google Ads (for comparison)
No app review. Each company makes a key in **Settings › Ad lead forms**, pastes the
`google-leads` URL and the key into its lead form's webhook settings, and sends a test lead.
