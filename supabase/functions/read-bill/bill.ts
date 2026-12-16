/**
 * Bill reading: the request we send to the Claude API and the strict check of what comes back.
 * Pure TypeScript (no Deno or Node APIs) so the web app's tests can import it.
 */

export const FIELDS = ['utility', 'period', 'kwh', 'amount', 'rate', 'account'] as const;
export type Field = (typeof FIELDS)[number];

export interface BillReading {
  utility: string | null;
  periodStart: string | null; // YYYY-MM-DD
  periodEnd: string | null;
  kwh: number | null;
  amountPhp: number | null;
  ratePhpPerKwh: number | null;
  accountLast4: string | null;
  confidence: Record<Field, number>;
}

/** Fields under this confidence must be confirmed by a person before they are used. */
export const CONFIRM_BELOW = 0.8;

export const MODEL = 'claude-sonnet-5-5';

export const SYSTEM_PROMPT = [
  'You read Philippine electricity bills (Meralco, electric cooperatives and others).',
  'Report only what is printed on the bill. Never guess: use null when a value is missing or unreadable.',
  'kwh is the total energy used in the billing period. amount_php is the total amount due for this period in pesos.',
  'rate_php_per_kwh only if the bill prints an overall rate per kWh; otherwise null.',
  'account_last4 is the last 4 digits of the account or customer number only.',
  'Give a confidence from 0 to 1 for each field.',
].join(' ');

/** JSON schema for the tool the model must call. */
export const TOOL = {
  name: 'record_bill',
  description: 'Record the values printed on the electricity bill.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'utility',
      'period_start',
      'period_end',
      'kwh',
      'amount_php',
      'rate_php_per_kwh',
      'account_last4',
      'confidence',
    ],
    properties: {
      utility: { type: ['string', 'null'] },
      period_start: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
      period_end: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
      kwh: { type: ['number', 'null'] },
      amount_php: { type: ['number', 'null'] },
      rate_php_per_kwh: { type: ['number', 'null'] },
      account_last4: { type: ['string', 'null'] },
      confidence: {
        type: 'object',
        additionalProperties: false,
        required: [...FIELDS],
        properties: Object.fromEntries(
          FIELDS.map((f) => [f, { type: 'number', minimum: 0, maximum: 1 }]),
        ),
      },
    },
  },
} as const;

const isDate = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const num = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;
const conf = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;

/**
 * Checks the model's tool input. Out-of-range or malformed values become null with confidence 0,
 * so a person has to fill them in. Returns null if the shape is wrong altogether.
 */
export function parseReading(input: unknown): BillReading | null {
  if (!input || typeof input !== 'object') return null;
  const r = input as Record<string, unknown>;
  const c = (r.confidence && typeof r.confidence === 'object' ? r.confidence : {}) as Record<
    string,
    unknown
  >;
  const out: BillReading = {
    utility:
      typeof r.utility === 'string' && r.utility.trim().length >= 2
        ? r.utility.trim().slice(0, 80)
        : null,
    periodStart: isDate(r.period_start) ? r.period_start : null,
    periodEnd: isDate(r.period_end) ? r.period_end : null,
    kwh: num(r.kwh, 0, 1_000_000),
    amountPhp: num(r.amount_php, 0, 100_000_000),
    ratePhpPerKwh: num(r.rate_php_per_kwh, 1, 100),
    accountLast4:
      typeof r.account_last4 === 'string' && /^\d{4}$/.test(r.account_last4)
        ? r.account_last4
        : null,
    confidence: Object.fromEntries(FIELDS.map((f) => [f, conf(c[f])])) as Record<Field, number>,
  };
  if (out.periodStart && out.periodEnd && out.periodStart > out.periodEnd) {
    out.periodStart = null;
    out.periodEnd = null;
  }
  const valueOf: Record<Field, unknown> = {
    utility: out.utility,
    period: out.periodStart && out.periodEnd ? out.periodStart : null,
    kwh: out.kwh,
    amount: out.amountPhp,
    rate: out.ratePhpPerKwh,
    account: out.accountLast4,
  };
  for (const f of FIELDS) if (valueOf[f] === null) out.confidence[f] = 0;
  return out;
}

/** Fields a person must confirm before the reading is applied (present but unsure). */
export function needsConfirmation(r: BillReading): Field[] {
  return FIELDS.filter((f) => r.confidence[f] > 0 && r.confidence[f] < CONFIRM_BELOW);
}
