/** Parsing of the lead edit form. Pure so it can be unit-tested. */
import { normalizeEmail, normalizeName, normalizePhMobile } from '../auth/validation';
import type { LeadPatch } from './detail-types';

export const CHANNELS = ['call', 'sms', 'viber', 'messenger', 'email'] as const;
export const PROPERTY_TYPES = ['house', 'townhouse', 'condo', 'commercial'] as const;
export const GOALS = ['save', 'backup', 'both'] as const;

type Get = (k: string) => string;

function peso(v: string, max: number): number | null | 'bad' {
  if (!v) return null;
  const n = Number(v.replace(/[,₱\s]/g, ''));
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) : 'bad';
}
function num(v: string, min: number, max: number, int = false): number | null | 'bad' {
  if (!v) return null;
  const n = Number(v.replace(/,/g, ''));
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) return 'bad';
  return n;
}
function oneOf<T extends string>(v: string, list: readonly T[]): T | null {
  return (list as readonly string[]).includes(v) ? (v as T) : null;
}
const tri = (v: string) => (v === 'yes' ? true : v === 'no' ? false : null);
const text = (v: string, max: number) => (v ? v.slice(0, max) : null);

export function parseLeadForm(get: Get): { patch: LeadPatch; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const patch: LeadPatch = {};

  const name = normalizeName(get('fullName'));
  if (!name) errors.fullName = 'Enter the customer’s name.';
  else patch.fullName = name;

  const phone = get('phone');
  patch.phoneE164 = phone ? normalizePhMobile(phone) : null;
  if (phone && !patch.phoneE164)
    errors.phone = 'Enter a Philippine mobile number like 0917 123 4567.';
  const email = get('email');
  patch.email = email ? normalizeEmail(email) : null;
  if (email && !patch.email) errors.email = 'Enter a valid email address.';
  patch.preferredChannel = oneOf(get('preferredChannel'), CHANNELS);

  patch.address = text(get('address'), 200);
  patch.barangay = text(get('barangay'), 80);
  patch.city = text(get('city'), 80);
  patch.province = text(get('province'), 80);
  const lat = num(get('lat'), 4, 22);
  const lng = num(get('lng'), 116, 127);
  if (lat === 'bad') errors.lat = 'Latitude in the Philippines is between 4 and 22.';
  if (lng === 'bad') errors.lng = 'Longitude in the Philippines is between 116 and 127.';
  if (lat !== 'bad' && lng !== 'bad') {
    if ((lat === null) !== (lng === null))
      errors.lat = 'Enter both latitude and longitude, or neither.';
    else {
      patch.lat = lat;
      patch.lng = lng;
    }
  }
  patch.propertyType = oneOf(get('propertyType'), PROPERTY_TYPES);
  patch.occupancy = oneOf(get('occupancy'), ['owner', 'tenant'] as const);
  patch.roofType = text(get('roofType'), 60);
  const roofAge = num(get('roofAgeYears'), 0, 150, true);
  if (roofAge === 'bad') errors.roofAgeYears = 'Enter the roof age in whole years.';
  else patch.roofAgeYears = roofAge;
  patch.roofSuitable = tri(get('roofSuitable'));

  patch.utility = text(get('utility'), 80);
  const bill = peso(get('bill'), 10_000_000);
  if (bill === 'bad') errors.bill = 'Enter the monthly bill in pesos.';
  else patch.monthlyBillCentavos = bill;
  const kwh = num(get('kwh'), 0, 1_000_000);
  if (kwh === 'bad') errors.kwh = 'Enter the monthly use in kWh.';
  else patch.monthlyKwh = kwh;
  const daytime = num(get('daytime'), 0, 100);
  if (daytime === 'bad') errors.daytime = 'Enter a percentage from 0 to 100.';
  else patch.daytimeSharePct = daytime;
  patch.appliances = text(get('appliances'), 500);
  patch.plannedAdditions = text(get('plannedAdditions'), 500);

  patch.goal = oneOf(get('goal'), GOALS);
  const budget = peso(get('budget'), 1_000_000_000);
  if (budget === 'bad') errors.budget = 'Enter the budget in pesos.';
  else patch.budgetCentavos = budget;
  const estimate = peso(get('estimateLow'), 1_000_000_000);
  if (estimate === 'bad') errors.estimateLow = 'Enter the low end of the estimate in pesos.';
  else patch.estimateLowCentavos = estimate;
  const value = peso(get('value'), 1_000_000_000);
  if (value === 'bad') errors.value = 'Enter the deal value in pesos.';
  else patch.valueCentavos = value;
  patch.financingInterest = get('financingInterest') === 'on';
  const timeline = num(get('timeline'), 0, 60, true);
  if (timeline === 'bad') errors.timeline = 'Enter the number of months, 0 to 60.';
  else patch.timelineMonths = timeline;
  patch.assignedTo = get('assignedTo') || null;

  return { patch, errors };
}

/** A datetime-local value entered in Manila time (UTC+8, no daylight saving) to an ISO instant. */
export function manilaLocalToIso(v: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const d = new Date(`${v}:00+08:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Fills a message template. Only {name} (first name) is supported. */
export function fillTemplate(body: string, fullName: string): string {
  return body.replaceAll('{name}', fullName.split(/\s+/)[0] ?? fullName);
}

export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
