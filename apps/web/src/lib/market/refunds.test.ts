import { readRefund, refundApi, type RefundDeps, sendRefunds } from '@fn/_shared/refunds';
import { describe, expect, it, vi } from 'vitest';

const job = { id: 'r1', payment_id: 'pay_1', amount_centavos: 90000, reason: 'Cancelled' };
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const payment = (type: string) => res(200, { data: { attributes: { source: { type } } } });
const refund = (attributes: Record<string, unknown>) =>
  res(200, { data: { id: 'ref_1', attributes } });
const deps = (
  api: RefundDeps['api'],
  inProgress: { id: string; provider_refund_id: string }[] = [],
) => ({
  api,
  claim: vi.fn(async () => [job]),
  inProgress: vi.fn(async () => inProgress),
  finish: vi.fn(async () => {}),
  log: () => {},
});

describe('PayMongo refunds', () => {
  it('sends the exact payment and amount once', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(payment('gcash'))
      .mockResolvedValueOnce(refund({ status: 'succeeded' }));
    const d = deps(refundApi('sk', f as unknown as typeof fetch));
    expect(await sendRefunds(d)).toEqual({ sent: 1, failed: 0 });
    expect(f.mock.calls[1]![0]).toBe('https://api.paymongo.com/v1/refunds');
    expect(JSON.parse(f.mock.calls[1]![1].body).data.attributes).toMatchObject({
      amount: 90000,
      payment_id: 'pay_1',
    });
    expect(d.finish).toHaveBeenCalledWith('r1', 'done', 'ref_1', null, undefined);
  });
  it('uses the QR Ph address and passes on the claim link', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(payment('qrph'))
      .mockResolvedValueOnce(refund({ status: 'processing', transfer_link: 'https://pm.link/x' }));
    const d = deps(refundApi('sk', f as unknown as typeof fetch));
    await sendRefunds(d);
    expect(f.mock.calls[1]![0]).toBe('https://refunds-api.paymongo.com/v1/refunds');
    expect(d.finish).toHaveBeenCalledWith('r1', 'processing', 'ref_1', null, 'https://pm.link/x');
  });
  it('a refusal is failed, with PayMongo’s reason', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(payment('paymaya'))
      .mockResolvedValueOnce(res(400, { errors: [{ detail: 'partial refund not allowed' }] }));
    const d = deps(refundApi('sk', f as unknown as typeof fetch));
    expect(await sendRefunds(d)).toEqual({ sent: 0, failed: 1 });
    expect(d.finish).toHaveBeenCalledWith('r1', 'failed', null, '400: partial refund not allowed');
  });
  it.each([
    ['a lost answer', () => Promise.reject(new Error('timeout'))],
    ['a server error', () => Promise.resolve(res(502, {}))],
  ])('%s stays “processing” so nobody sends it twice', async (_, second) => {
    const f = vi.fn().mockResolvedValueOnce(payment('card')).mockImplementationOnce(second);
    const d = deps(refundApi('sk', f as unknown as typeof fetch));
    await sendRefunds(d);
    expect(d.finish).toHaveBeenCalledWith('r1', 'processing', null, expect.stringMatching(/Check/));
  });
  it('checks refunds still in progress', async () => {
    const d = deps(
      {
        check: async () => ({ status: 'done', refundId: 'ref_9' }),
        send: async () => ({ status: 'done', refundId: 'ref_1' }),
      },
      [{ id: 'r9', provider_refund_id: 'ref_9' }],
    );
    await sendRefunds(d);
    expect(d.finish).toHaveBeenCalledWith('r9', 'done', 'ref_9', null);
  });
  it('treats an odd answer as unknown', () => {
    expect(readRefund({})).toEqual({ status: 'unknown' });
  });
});
