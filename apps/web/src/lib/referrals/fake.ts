/** In-memory referrals (AUTH_DRIVER=fake). The full rules are in the database and its tests. */
import { randomUUID } from 'node:crypto';
import { fakeLeads } from '../crm/fake-service';
import { fakeCustomerOf, fakeOrders } from '../market/orders';
import { fakeQuotes } from '../quotes/service';
import type { MyReferrals, ReferralStatus } from './types';

export interface FReferral {
  id: string;
  contractId: string;
  referrerId: string;
  companyId: string;
  baseCentavos: number;
  status: ReferralStatus;
  pct: number | null;
  amountCentavos: number | null;
  approveAt: string | null;
  reason: string | null;
  createdAt: string;
}
interface RStore {
  applications: Map<
    string,
    { note: string; status: 'pending' | 'approved' | 'declined'; at: string }
  >;
  codes: Map<string, string>;
  clicks: Map<string, { code: string; at: string }>;
  attributions: Map<string, { referrerId: string; at: string }>;
  enabled: Map<string, string>;
  details: Map<string, NonNullable<MyReferrals['details']>>;
  referrals: Map<string, FReferral>;
}
const g = globalThis as unknown as { __vsFakeReferrals?: RStore };
export const fakeReferrals: RStore = (g.__vsFakeReferrals ??= {
  applications: new Map(),
  codes: new Map(),
  clicks: new Map(),
  attributions: new Map(),
  enabled: new Map(),
  details: new Map(),
  referrals: new Map(),
});
export const FAKE_RATES = { tier1: 1.5, tier2: 2, tier3: 3 };

/** Creates the referral of every accepted job that has one (the database does this by trigger). */
export function syncReferrals() {
  for (const p of fakeQuotes.proposals.values()) {
    if (!p.contract || !p.accepted || fakeReferrals.referrals.has(p.contract.id)) continue;
    const friend = fakeCustomerOf(p.leadId);
    const a = friend ? fakeReferrals.attributions.get(friend) : undefined;
    const on = fakeReferrals.enabled.get(p.companyId);
    const lead = fakeLeads.get(p.leadId);
    if (!a || !on || !lead || on > p.accepted.at || lead.createdAt < a.at) continue;
    const o = p.snapshot.options.find((x) => x.position === p.accepted!.option)!;
    fakeReferrals.referrals.set(p.contract.id, {
      id: randomUUID(),
      contractId: p.contract.id,
      referrerId: a.referrerId,
      companyId: p.companyId,
      baseCentavos: o.totalCentavos - o.batteryCentavos,
      status: 'pending',
      pct: null,
      amountCentavos: null,
      approveAt: null,
      reason: null,
      createdAt: new Date().toISOString(),
    });
  }
}

/** The reward taken from this stage payment: 0 unless it is the last one of the plan. */
export function fakeSettleReferral(
  contractId: string,
  milestoneId: string,
  refund: number,
  keep: number,
): number {
  syncReferrals();
  const r = fakeReferrals.referrals.get(contractId);
  if (!r || r.status !== 'pending') return 0;
  if (refund > 0) {
    Object.assign(r, { status: 'reversed', reason: 'Refund on the job' });
    return 0;
  }
  const p = [...fakeQuotes.proposals.values()].find((x) => x.contract?.id === contractId);
  const plan = p?.snapshot.options.find((x) => x.position === p.accepted!.option)?.milestones;
  const paid = [...fakeOrders.milestones.values()].filter(
    (m) => m.contractId === contractId && m.status === 'released' && m.id !== milestoneId,
  ).length;
  if (paid + 1 < (plan?.length ?? 0)) return 0;
  const nth =
    1 +
    [...fakeReferrals.referrals.values()].filter(
      (x) => x.referrerId === r.referrerId && ['held', 'approved', 'paid'].includes(x.status),
    ).length;
  const pct = nth <= 2 ? FAKE_RATES.tier1 : nth <= 5 ? FAKE_RATES.tier2 : FAKE_RATES.tier3;
  const amount = Math.min(Math.round((r.baseCentavos * pct) / 100), keep);
  Object.assign(r, {
    status: 'held',
    pct,
    amountCentavos: amount,
    approveAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
  });
  return amount;
}
