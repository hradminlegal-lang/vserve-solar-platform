import { describe, expect, it } from 'vitest';
import {
  checkoutBody,
  handleWebhook,
  hmacHex,
  parsePaidEvent,
  verifySignature,
} from '@fn/_shared/paymongo';

const SECRET = 'whsk_test_secret';
const BOOKING = '11111111-1111-4111-8111-111111111111';
const event = (type = 'checkout_session.payment.paid', livemode = false) => ({
  data: {
    id: 'evt_1',
    type: 'event',
    attributes: {
      type,
      livemode,
      data: {
        id: 'cs_1',
        type: 'checkout_session',
        attributes: {
          reference_number: BOOKING,
          metadata: { booking_id: BOOKING },
          payments: [
            { id: 'pay_0', attributes: { amount: 150000, status: 'failed' } },
            { id: 'pay_1', attributes: { amount: 150000, status: 'paid' } },
          ],
        },
      },
    },
  },
});
async function signed(body: unknown, live = false, secret = SECRET) {
  const raw = JSON.stringify(body);
  const sig = await hmacHex(secret, `1700000000.${raw}`);
  return { raw, header: live ? `t=1700000000,te=,li=${sig}` : `t=1700000000,te=${sig},li=` };
}

describe('PayMongo webhook', () => {
  it('reads the paid checkout session', () => {
    expect(parsePaidEvent(event())!.paid).toEqual({
      eventId: 'evt_1',
      livemode: false,
      sessionId: 'cs_1',
      bookingId: BOOKING,
      paymentId: 'pay_1',
      amountCentavos: 150000,
    });
    expect(parsePaidEvent(event('payment.failed'))!.paid).toBeNull();
    expect(parsePaidEvent({})).toBeNull();
  });

  it('checks the test or live signature', async () => {
    const t = await signed(event());
    expect(await verifySignature(t.header, t.raw, SECRET, false)).toBe(true);
    expect(await verifySignature(t.header, t.raw, SECRET, true)).toBe(false);
    expect(await verifySignature(t.header, `${t.raw} `, SECRET, false)).toBe(false);
    expect(await verifySignature(t.header, t.raw, 'other', false)).toBe(false);
    expect(await verifySignature(null, t.raw, SECRET, false)).toBe(false);
    const l = await signed(event('checkout_session.payment.paid', true), true);
    expect(await verifySignature(l.header, l.raw, SECRET, true)).toBe(true);
  });

  it('records only verified paid events and tells PayMongo to stop retrying', async () => {
    const calls: string[] = [];
    const deps = {
      secret: SECRET,
      record: async (e: { eventId: string }) => {
        calls.push(e.eventId);
        return calls.length > 1 ? ('duplicate' as const) : ('recorded' as const);
      },
      log: () => {},
    };
    const t = await signed(event());
    expect(await handleWebhook(t.raw, t.header, deps)).toEqual({ status: 200, body: 'recorded' });
    expect(await handleWebhook(t.raw, t.header, deps)).toEqual({ status: 200, body: 'duplicate' });
    const forged = await signed(event(), false, 'attacker');
    expect((await handleWebhook(forged.raw, forged.header, deps)).status).toBe(401);
    const other = await signed(event('payment.failed'));
    expect(await handleWebhook(other.raw, other.header, deps)).toEqual({
      status: 200,
      body: 'ignored',
    });
    expect(calls).toEqual(['evt_1', 'evt_1']);
    expect((await handleWebhook(t.raw, t.header, { ...deps, secret: null })).status).toBe(503);
  });

  it('builds a checkout session in centavos with the booking as reference', () => {
    const b = checkoutBody({
      bookingId: BOOKING,
      description: 'Panel cleaning',
      amountCentavos: 150000,
      successUrl: 'https://x/ok',
      cancelUrl: 'https://x/no',
    });
    expect(b.data.attributes.line_items[0]).toEqual({
      name: 'Panel cleaning',
      amount: 150000,
      currency: 'PHP',
      quantity: 1,
    });
    expect(b.data.attributes.reference_number).toBe(BOOKING);
    expect(b.data.attributes.metadata).toEqual({ booking_id: BOOKING });
  });
});
