# Holding and releasing marketplace payments with PayMongo

Status: **option A approved by the owner on 2026-12-22 and built** (prompt 17, parts 2 and 3). The questions for PayMongo and counsel are still open.

`docs/marketplace.md` asks for: payment held, released to the seller after delivery confirmation or 7 days without a dispute, commission deducted at release, refunds via API, project milestones on the same rails, "confirm with PayMongo and counsel how to structure this".

## What PayMongo offers (checked 2026-12-22, developers.paymongo.com / docs.paymongo.com)

| Option | How it works | Fit |
| --- | --- | --- |
| **A. VServe collects, pays sellers itself** | Normal Checkout into VServe's own PayMongo account (what the technician marketplace already does). The platform records "held", "released", "refunded" in its own ledger. At release VServe pays the seller (PayMongo payouts from the wallet, InstaPay/PesoNET, ₱10 per transfer per PayMongo pricing, or by hand) and keeps the commission. Refunds go through the PayMongo refunds API from VServe's account. | Works today with no extra PayMongo product. VServe holds other people's money for days, which is the part that needs legal review. |
| **B. PayMongo Platforms: child accounts + payment splitting** | Each seller is onboarded as a PayMongo child account (KYC through the Onboarding API or hosted onboarding). A payment is split at checkout between the seller's child account and VServe's fee. PayMongo **Workflows** can delay disbursement until a trigger (their docs name "delayed disbursements to sellers based on delivery confirmation or return periods"). | Closest to the spec, and the money is never on VServe's books as a seller's funds. Needs PayMongo to approve VServe as a platform (merchant onboarding is "custom (enterprise)" on their pricing page; splitting is usage-based) and every seller to pass PayMongo KYC. |
| **C. Card hold then capture** | A card payment intent with `capture_type: manual` reserves the amount; VServe captures or cancels later. Visa and Mastercard only, needs PayMongo to enable it on the account. | Not a fit: card networks drop an uncaptured hold after a few days (about 7 for online cards), GCash/Maya/bank payments cannot be held this way, and capture still pays VServe, not the seller. |

## Recommendation

1. **Build option A now**, as a ledger that already has the states the spec needs: `paid` → `held` → `released` (commission row, payout row) or `refunded` / `disputed`. Payouts are listed for VServe to send (the same way as technician payouts today), with the PayMongo refund API used for refunds once keys are set.
2. **Design the ledger so option B can replace the money movement later** without changing orders, disputes or the UI: the release step calls a `PayoutProvider` interface (fake now; "manual list" for A; "PayMongo Platforms split/workflow" for B).
3. Ask PayMongo (support@paymongo.com or your account manager) the questions below, and counsel the legal ones, before going live with third-party sellers. VServe's own listings ("Sold by VServe") are VServe's sales and need no holding at all.

## Questions for PayMongo

- Can VServe be onboarded to Platforms (child accounts, payment splitting, Workflows) at our volume, and what does it cost?
- Can a split be held and released on our signal (delivery confirmed, or 7 days with no dispute), and for how long can it be held?
- When a split payment is refunded, how is the refund taken back from the child account and from VServe's fee?
- Which payment methods (cards, GCash, Maya, online banking, QR Ph) support splitting?
- Are sellers that are sole proprietors (DTI) accepted as child accounts?

## Questions for counsel

- Under the National Payment Systems Act (RA 11127) and BSP rules on operators of payment systems (OPS) and merchant payment acceptance, does VServe need to register (or be covered by PayMongo's licence) if it **collects money for other sellers and pays them out later** (option A)? BSP has proposed a 12-month pause on new OPS registrations (September 2026), so this matters for timing.
- If option A is allowed, must seller funds be kept in a separate bank account from VServe's own money, and what has to be in the seller agreement (holding period, commission, refunds, chargebacks)?
- Is VServe the seller of record (VAT, receipts, consumer law under RA 7394 and the Internet Transactions Act, RA 11967) or only the platform? This decides who issues the official receipt.
- Project milestone payments: may VServe collect a customer's milestone for an installer and release it on completion, or should milestones go straight to the installer (child account, option B)?
- Refund and dispute terms shown to buyers and sellers.

## What the platform will do either way

- Orders are paid only from a verified PayMongo webhook (signature, stored event id, duplicates ignored), plus a 15-minute reconciliation job that asks PayMongo about sessions still waiting.
- Release happens after the buyer confirms delivery, or 7 days after delivery with no open dispute. A dispute stops the clock; an admin decides within 7 days (`docs/trust.md`).
- Commission is a setting, deducted at release, shown to sellers before they list.
