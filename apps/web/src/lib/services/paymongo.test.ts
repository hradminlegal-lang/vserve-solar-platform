import { describe, expect, it } from 'vitest';
import {
  chargeCheckoutBody,
  checkoutBody,
  handleWebhook,
  hmacHex,
  paidFromSession,
  parsePaidEvent,
  reconcile,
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
      chargeId: '',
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

// ---------------------------------------------------------------- prompt 17: charges and reconciliation
const CHARGE = '22222222-2222-4222-8222-222222222222';
const chargeEvent = (id = 'evt_c1', paymentId = 'pay_c1') => ({
  data: {
    id,
    type: 'event',
    attributes: {
      type: 'checkout_session.payment.paid',
      livemode: false,
      data: {
        id: 'cs_c1',
        type: 'checkout_session',
        attributes: {
          reference_number: CHARGE,
          metadata: { charge_id: CHARGE },
          payments: [{ id: paymentId, attributes: { amount: 450000, status: 'paid' } }],
        },
      },
    },
  },
});
const session = (status: string) => ({
  data: {
    id: 'cs_c1',
    attributes: { payments: [{ id: 'pay_c1', attributes: { amount: 450000, status } }] },
  },
});

/** Stands in for record_charge_payment: event ids and payment ids are each counted once. */
function ledger() {
  const events = new Set<string>();
  const payments = new Set<string>();
  const paid: string[] = [];
  return {
    paid,
    record(eventId: string | null, chargeId: string, paymentId: string) {
      if (eventId) {
        if (events.has(eventId)) return 'duplicate' as const;
        events.add(eventId);
      }
      if (payments.has(paymentId)) return 'duplicate' as const;
      payments.add(paymentId);
      paid.push(chargeId);
      return 'recorded' as const;
    },
  };
}

describe('charges (shop orders, purchase orders, milestones)', () => {
  it('reads the charge id, never treating it as a booking', () => {
    expect(parsePaidEvent(chargeEvent())!.paid).toMatchObject({
      chargeId: CHARGE,
      bookingId: '',
      paymentId: 'pay_c1',
      amountCentavos: 450000,
    });
  });

  it('webhook: a bad signature is refused and nothing is recorded', async () => {
    const l = ledger();
    const deps = {
      secret: SECRET,
      record: async (e: { eventId: string; chargeId: string; paymentId: string }) =>
        l.record(e.eventId, e.chargeId, e.paymentId),
      log: () => {},
    };
    const forged = await signed(chargeEvent(), false, 'attacker');
    expect(await handleWebhook(forged.raw, forged.header, deps)).toEqual({
      status: 401,
      body: 'bad signature',
    });
    const tampered = await signed(chargeEvent());
    expect(
      (await handleWebhook(tampered.raw.replace('450000', '1'), tampered.header, deps)).status,
    ).toBe(401);
    expect(l.paid).toEqual([]);
  });

  it('webhook: a duplicate delivery is recorded once', async () => {
    const l = ledger();
    const deps = {
      secret: SECRET,
      record: async (e: { eventId: string; chargeId: string; paymentId: string }) =>
        l.record(e.eventId, e.chargeId, e.paymentId),
      log: () => {},
    };
    const t = await signed(chargeEvent());
    expect(await handleWebhook(t.raw, t.header, deps)).toEqual({ status: 200, body: 'recorded' });
    expect(await handleWebhook(t.raw, t.header, deps)).toEqual({ status: 200, body: 'duplicate' });
    // PayMongo sometimes resends the same payment under a new event id.
    const again = await signed(chargeEvent('evt_c2'));
    expect(await handleWebhook(again.raw, again.header, deps)).toEqual({
      status: 200,
      body: 'duplicate',
    });
    expect(l.paid).toEqual([CHARGE]);
  });

  it('missed webhook: reconciliation finds the payment; the late webhook then does nothing', async () => {
    const l = ledger();
    const r = await reconcile({
      unsettled: async () => [
        { id: CHARGE, session_id: 'cs_c1' },
        { id: 'still-unpaid', session_id: 'cs_unpaid' },
        { id: 'no-answer', session_id: 'cs_down' },
      ],
      fetchSession: async (id) =>
        id === 'cs_c1' ? session('paid') : id === 'cs_unpaid' ? session('pending') : null,
      record: async (chargeId, paymentId) => l.record(null, chargeId, paymentId),
      log: () => {},
    });
    expect(r).toEqual({ checked: 3, recorded: 1 });
    expect(l.paid).toEqual([CHARGE]);
    const late = await signed(chargeEvent());
    const deps = {
      secret: SECRET,
      record: async (e: { eventId: string; chargeId: string; paymentId: string }) =>
        l.record(e.eventId, e.chargeId, e.paymentId),
      log: () => {},
    };
    expect(await handleWebhook(late.raw, late.header, deps)).toEqual({
      status: 200,
      body: 'duplicate',
    });
    expect(l.paid).toEqual([CHARGE]);
  });

  it('reads only paid payments from a fetched session', () => {
    expect(paidFromSession(session('paid'))).toEqual({
      paymentId: 'pay_c1',
      amountCentavos: 450000,
    });
    expect(paidFromSession(session('pending'))).toBeNull();
    expect(paidFromSession({})).toBeNull();
  });

  it('builds a charge checkout with the charge as reference and metadata', () => {
    const b = chargeCheckoutBody({
      chargeId: CHARGE,
      description: 'Equipment order',
      amountCentavos: 450000,
      successUrl: 'https://x/ok',
      cancelUrl: 'https://x/no',
    });
    expect(b.data.attributes.reference_number).toBe(CHARGE);
    expect(b.data.attributes.metadata).toEqual({ charge_id: CHARGE });
    expect(b.data.attributes.line_items[0]!.amount).toBe(450000);
  });
});
