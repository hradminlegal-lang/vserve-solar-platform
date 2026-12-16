/** Checks the customer's onboarding form. Pure so it can be unit-tested. */
import { parseLeadForm } from '../crm/lead-form';
import type { OnboardingAnswers } from './types';

export function parseOnboarding(get: (k: string) => string): {
  answers: OnboardingAnswers | null;
  errors: Record<string, string>;
} {
  const { patch, errors } = parseLeadForm(get);
  // The customer does not set these; the company does.
  delete errors.lat;
  delete errors.lng;
  delete errors.estimateLow;
  delete errors.value;
  if (!patch.phoneE164 && !errors.phone)
    errors.phone = 'Enter your mobile number so the team can reach you.';
  if (get('consent') !== 'on') errors.consent = 'Please agree so the company can use your details.';
  if (Object.keys(errors).length) return { answers: null, errors };
  return {
    errors,
    answers: {
      full_name: patch.fullName!,
      phone_e164: patch.phoneE164 ?? null,
      preferred_channel: patch.preferredChannel ?? null,
      address: patch.address ?? null,
      barangay: patch.barangay ?? null,
      city: patch.city ?? null,
      province: patch.province ?? null,
      property_type: patch.propertyType ?? null,
      occupancy: patch.occupancy ?? null,
      roof_type: patch.roofType ?? null,
      roof_age_years: patch.roofAgeYears ?? null,
      utility: patch.utility ?? null,
      monthly_bill_centavos: patch.monthlyBillCentavos ?? null,
      monthly_kwh: patch.monthlyKwh ?? null,
      daytime_share_pct: patch.daytimeSharePct ?? null,
      appliances: patch.appliances ?? null,
      planned_additions: patch.plannedAdditions ?? null,
      goal: patch.goal ?? null,
      budget_centavos: patch.budgetCentavos ?? null,
      financing_interest: patch.financingInterest ?? false,
      timeline_months: patch.timelineMonths ?? null,
      consent: true,
      financing_share_consent: get('financingShareConsent') === 'on',
    },
  };
}

/** Folder for bills sent with the form: <company>/onboarding/<link>/<file>. */
export function onboardingBillPath(
  companyId: string,
  linkId: string,
  fileName: string,
  id: string,
): string {
  const ext =
    (fileName.split('.').pop() ?? 'bin')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 5) || 'bin';
  return `${companyId}/onboarding/${linkId}/${id}.${ext}`;
}

export const MAX_BILLS = 12;
export const MAX_BILL_BYTES = 10 * 1024 * 1024;
