export type LinkStatus = 'open' | 'used' | 'expired' | 'revoked';

export interface LinkInfo {
  companyName: string;
  status: LinkStatus;
}

export interface LinkSummary {
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
}

/** Answers from the customer, already checked; money in centavos. */
export interface OnboardingAnswers {
  full_name: string;
  phone_e164: string | null;
  preferred_channel: string | null;
  address: string | null;
  barangay: string | null;
  city: string | null;
  province: string | null;
  property_type: string | null;
  occupancy: string | null;
  roof_type: string | null;
  roof_age_years: number | null;
  utility: string | null;
  monthly_bill_centavos: number | null;
  monthly_kwh: number | null;
  daytime_share_pct: number | null;
  appliances: string | null;
  planned_additions: string | null;
  goal: string | null;
  budget_centavos: number | null;
  financing_interest: boolean;
  timeline_months: number | null;
  consent: true;
  financing_share_consent: boolean;
}

export type OResult<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface OnboardingService {
  info(token: string): Promise<LinkInfo | null>;
  complete(
    token: string,
    answers: OnboardingAnswers,
  ): Promise<OResult<{ linkId: string; companyId: string }>>;
  uploadBill(linkId: string, companyId: string, file: File): Promise<OResult>;
  createLink(leadId: string): Promise<OResult<string>>;
  latest(leadId: string): Promise<LinkSummary | null>;
}
