// Refunds through the PayMongo API (docs.paymongo.com). Shared by the reconcile-payments Edge Function
// and the web app's tests. No imports.
//
// A refund is never sent twice: it is claimed first, and when PayMongo's answer is lost it stays
// "processing" without a refund id until a person has checked the PayMongo dashboard.

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});

const API = 'https://api.paymongo.com/v1';
/** QR Ph payments have their own refund address (docs.paymongo.com/docs/qrph-refunds). */
const QRPH_API = 'https://refunds-api.paymongo.com/v1';

export interface RefundJob {
  id: string;
  payment_id: string;
  amount_centavos: number;
  reason: string;
}
export type RefundOutcome =
  | { status: 'done' | 'processing'; refundId: string; claimLink?: string }
  | { status: 'failed'; error: string }
  /** No usable answer: may or may not have gone through. */
  | { status: 'unknown' };

export interface RefundDeps {
  claim(): Promise<RefundJob[]>;
  inProgress(): Promise<{ id: string; provider_refund_id: string }[]>;
  finish(
    id: string,
    status: 'processing' | 'done' | 'failed',
    refundId: string | null,
    error: string | null,
    /** QR Ph only: the payer opens this link within 3 days to get the money. */
    claimLink?: string,
  ): Promise<void>;
  api: RefundApi;
  log(msg: string): void;
}
export interface RefundApi {
  send(job: RefundJob): Promise<RefundOutcome>;
  check(refundId: string): Promise<RefundOutcome>;
}

/** PayMongo refund statuses: pending, processing, refunding (QR Ph), succeeded, failed. */
export function readRefund(body: unknown): RefundOutcome {
  const data = obj(obj(body).data);
  const { status, transfer_link: link } = obj(data.attributes);
  if (typeof data.id !== 'string') return { status: 'unknown' };
  if (status === 'succeeded') return { status: 'done', refundId: data.id };
  if (status === 'failed')
    return { status: 'failed', error: 'PayMongo could not send this refund' };
  return {
    status: 'processing',
    refundId: data.id,
    ...(typeof link === 'string' && link.startsWith('https://') ? { claimLink: link } : {}),
  };
}

export function refundApi(key: string, f: typeof fetch = fetch): RefundApi {
  const headers = { 'content-type': 'application/json', authorization: `Basic ${btoa(`${key}:`)}` };
  const errorText = async (res: Response) => {
    const errors = obj(await res.json().catch(() => null)).errors;
    const detail = Array.isArray(errors) ? obj(errors[0]).detail : null;
    return `${res.status}${typeof detail === 'string' ? `: ${detail}` : ''}`.slice(0, 300);
  };
  return {
    async send(job) {
      // Nothing has been sent yet, so a failed lookup is safe to report as failed (and to try again).
      let qrph: boolean;
      try {
        const p = await f(`${API}/payments/${encodeURIComponent(job.payment_id)}`, { headers });
        if (!p.ok) return { status: 'failed', error: `payment lookup ${await errorText(p)}` };
        const source = obj(obj(obj(obj(await p.json()).data).attributes).source);
        qrph = source.type === 'qrph';
      } catch {
        return { status: 'failed', error: 'payment lookup: no answer' };
      }
      try {
        const res = await f(`${qrph ? QRPH_API : API}/refunds`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            data: {
              attributes: {
                amount: job.amount_centavos,
                payment_id: job.payment_id,
                reason: 'others',
                notes: `VServe refund ${job.id}`,
              },
            },
          }),
        });
        // 4xx = refused, not sent. 5xx may have been processed.
        if (res.status >= 400 && res.status < 500)
          return { status: 'failed', error: await errorText(res) };
        return res.ok ? readRefund(await res.json()) : { status: 'unknown' };
      } catch {
        return { status: 'unknown' };
      }
    },
    async check(refundId) {
      try {
        const res = await f(`${API}/refunds/${encodeURIComponent(refundId)}`, { headers });
        return res.ok ? readRefund(await res.json()) : { status: 'unknown' };
      } catch {
        return { status: 'unknown' };
      }
    },
  };
}

export async function sendRefunds(d: RefundDeps): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (const r of await d.inProgress()) {
    const o = await d.api.check(r.provider_refund_id);
    if (o.status === 'done') await d.finish(r.id, 'done', o.refundId, null);
    if (o.status === 'failed') await d.finish(r.id, 'failed', null, o.error);
  }
  for (const job of await d.claim()) {
    const o = await d.api.send(job);
    if (o.status === 'failed') {
      failed++;
      await d.finish(job.id, 'failed', null, o.error);
    } else if (o.status === 'unknown') {
      failed++;
      await d.finish(job.id, 'processing', null, 'No clear answer. Check PayMongo first.');
    } else {
      sent++;
      await d.finish(job.id, o.status, o.refundId, null, o.claimLink);
    }
    d.log(`refund: ${o.status}`);
  }
  return { sent, failed };
}
