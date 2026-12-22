export type ReferralStatus = 'pending' | 'held' | 'approved' | 'paid' | 'reversed';
export const REFERRAL_STATUS: Record<ReferralStatus, string> = {
  pending: 'Waiting for the job to be finished and paid',
  held: 'Finished: 14-day wait',
  approved: 'Ready to be paid',
  paid: 'Paid',
  reversed: 'Reversed',
};
export interface MyReferrals {
  eligible: boolean;
  application: 'pending' | 'approved' | 'declined' | null;
  code: string | null;
  rates: { tier1: number; tier2: number; tier3: number };
  minPayoutCentavos: number;
  balanceCentavos: number;
  details: {
    method: 'gcash' | 'bank';
    bankName: string | null;
    accountName: string;
    accountNumber: string;
  } | null;
  referrals: {
    id: string;
    status: ReferralStatus;
    pct: number | null;
    amountCentavos: number | null;
    approveAt: string | null;
    reason: string | null;
    createdAt: string;
  }[];
  payouts: { amountCentavos: number; reference: string; at: string }[];
}
export interface ProjectReferral {
  status: ReferralStatus;
  amountCentavos: number | null;
  pct: number | null;
  maxCentavos: number;
}
export interface ReferralQueue {
  applications: {
    profileId: string;
    name: string | null;
    email: string | null;
    note: string;
    createdAt: string;
  }[];
  payouts: {
    profileId: string;
    name: string | null;
    email: string | null;
    amountCentavos: number;
    method: 'gcash' | 'bank' | null;
    bankName: string | null;
    accountName: string | null;
    accountNumber: string | null;
  }[];
  referrals: {
    id: string;
    code: string;
    companyName: string;
    status: ReferralStatus;
    amountCentavos: number | null;
    approveAt: string | null;
    createdAt: string;
  }[];
}
/** Shown on every shared link and landing page. */
export const DISCLOSURE = 'I may earn a commission if you buy through this link.';
