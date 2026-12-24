import {
  affordability,
  AffordabilityInputSchema,
  cleaningPayback,
  CleaningPaybackInputSchema,
  inverterRatio,
  InverterRatioInputSchema,
  panelFit,
  PanelFitInputSchema,
  type PanelFitResult,
  referralEarnings,
  ReferralInputSchema,
  RoofPlaneEnergySchema,
  stringFuse,
  StringFuseInputSchema,
  stringSizing,
  StringSizingInputSchema,
  systemProduction,
  voltageDrop,
  VoltageDropInputSchema,
  WIRE_SIZES_MM2,
} from '@vserve/calc';
import type { NumField, Values } from './calculators';
import { one, peso } from './front/format';
import type { CalcSettings } from './settings';

/**
 * Short one-question calculators at /tools/[tool]. The formulas are in packages/calc; this file
 * holds the fields and the words. Server code only.
 */
export interface QuickContext {
  settings: CalcSettings;
  /** Live cleaning prices, smallest size first. */
  cleaning: { maxKwp: number; priceCentavos: number }[];
  /** Referral reward, % of the price without the battery. */
  referral: { tier1: number; tier2: number; tier3: number };
}
export interface QuickField extends NumField {
  /** Shown as a list instead of a number box. */
  options?: readonly number[];
}
export interface QuickResult {
  big: string;
  caption: string;
  /** "bad" and "ask" also change the words, so colour is never the only signal. */
  tone: 'good' | 'ask' | 'bad';
  rows: [string, string][];
  say: string;
  roof?: PanelFitResult & { widthM: number; heightM: number; setbackM: number };
}
export interface QuickTool {
  name: string;
  question: string;
  description: string;
  fields: QuickField[];
  defaults: (c: QuickContext) => Values;
  /** Engineering result: always shown with the licensed-engineer line. */
  engineering: boolean;
  how: (c: QuickContext) => string[];
  run: (v: Values, c: QuickContext) => QuickResult;
}

const f = (
  key: string,
  label: string,
  unit: string | undefined,
  min: number,
  max: number,
  step: number,
  extra: Partial<QuickField> = {},
): QuickField => ({ key, label, unit, min, max, step, ...extra });
const whole = (n: number) => Math.round(n).toLocaleString('en-PH');

/** Panel used in the roof sketch. Watts come from settings. */
const PANEL = { widthM: 1.134, heightM: 2.382 };

export const QUICK_TOOLS = {
  'string-size': {
    name: 'String size',
    question: 'How many panels can go in one string?',
    description: 'Check panel and inverter voltages on a cold morning and a hot noon.',
    engineering: true,
    fields: [
      f('voc', 'Panel Voc', 'V', 5, 100, 0.1, { help: 'On the back label or datasheet.' }),
      f('vmp', 'Panel Vmp', 'V', 5, 100, 0.1),
      f('isc', 'Panel Isc', 'A', 0.5, 40, 0.1),
      f('vmax', 'Inverter highest input voltage', 'V', 50, 1500, 10),
      f('lo', 'MPPT lowest voltage', 'V', 20, 1500, 10),
      f('hi', 'MPPT highest voltage', 'V', 50, 1500, 10),
      f('imax', 'Inverter highest Isc for each MPPT', 'A', 1, 200, 1),
      f('cold', 'Coldest morning', '°C', -5, 30, 1, {
        help: 'About 18°C in the lowlands. Mountain towns get much colder.',
      }),
      f('hot', 'Hottest panel temperature', '°C', 40, 90, 1),
      f('kv', 'Voc change for each °C', '%', -1, 0, 0.01, { help: 'A minus number, like -0.25.' }),
      f('kp', 'Power change for each °C', '%', -1, 0, 0.01),
    ],
    defaults: () => ({
      voc: 53.2,
      vmp: 44.6,
      isc: 14.3,
      vmax: 600,
      lo: 90,
      hi: 550,
      imax: 20,
      cold: 18,
      hot: 70,
      kv: -0.25,
      kp: -0.29,
    }),
    how: () => [
      'Most panels: the lower of inverter highest voltage ÷ cold Voc, and MPPT highest ÷ cold Vmp.',
      'Fewest panels: MPPT lowest voltage ÷ hot Vmp, rounded up.',
      'Voltage goes up in the cold and down in the heat. Vmp uses the power change for each °C.',
    ],
    run: (v) => {
      const r = stringSizing(
        StringSizingInputSchema.parse({
          voc: v.voc,
          vmp: v.vmp,
          vocCoeffPct: v.kv,
          pmaxCoeffPct: v.kp,
          tMin: v.cold,
          tHot: v.hot,
          inverterMaxV: v.vmax,
          mpptLow: v.lo,
          mpptHigh: v.hi,
          isc: v.isc,
          inverterMaxIsc: v.imax,
        }),
      );
      return {
        big: r.valid ? `${r.minPanels} to ${r.maxPanels} panels` : 'No safe number',
        caption: r.valid ? 'in one string' : 'These panels and this inverter do not match.',
        tone: r.valid && r.currentOk ? 'good' : 'bad',
        rows: [
          ['Voc on the coldest morning', `${one(r.vocCold)} V a panel`],
          ['Vmp at the hottest noon', `${one(r.vmpHot)} V a panel`],
          ['Current', r.currentOk ? 'OK for this inverter' : 'Too high for this inverter'],
        ],
        say: 'Going over the inverter’s highest voltage can destroy it. When in doubt, use one panel fewer.',
      };
    },
  },
  'wire-size': {
    name: 'Wire size and voltage drop',
    question: 'Is this wire thick enough for the distance?',
    description: 'Voltage drop for copper or aluminium wire, and the thinnest size that passes.',
    engineering: true,
    fields: [
      f('v', 'Voltage', 'V', 10, 1500, 1),
      f('i', 'Current', 'A', 0.1, 400, 0.1),
      f('len', 'Length, one way', 'm', 1, 500, 1),
      f('mm', 'Wire size, mm²', undefined, 2.5, 35, 0.5, { options: WIRE_SIZES_MM2 }),
      f('drop', 'Drop you allow', '%', 0.5, 5, 0.5),
    ],
    defaults: () => ({ v: 400, i: 13.5, len: 30, mm: 4, drop: 2 }),
    how: () => [
      'Drop = 2 × length × current × 0.0175 ÷ wire size, for copper.',
      'The length counts twice, because the current goes out and comes back.',
      'For a direct or single-phase run. Three-phase runs drop less.',
    ],
    run: (v) => {
      const r = voltageDrop(
        VoltageDropInputSchema.parse({
          voltage: v.v,
          currentA: v.i,
          lengthM: v.len,
          areaMm2: v.mm,
          conductor: 'copper',
          targetPct: v.drop,
        }),
      );
      return {
        big: `${r.dropPct.toFixed(2)}%`,
        caption: r.ok
          ? 'voltage drop. This wire passes.'
          : 'voltage drop. Too much for your limit.',
        tone: r.ok ? 'good' : 'bad',
        rows: [
          ['Volts lost', `${one(r.dropV)} V`],
          ['Power lost as heat', `${whole(r.lossW)} W`],
          [
            'Thinnest wire for your limit',
            r.minSizeMm2 ? `${r.minSizeMm2} mm²` : 'Thicker than 35 mm²',
          ],
        ],
        say: 'This checks voltage drop only. Check the wire’s current rating too, or it can overheat.',
      };
    },
  },
  'string-fuse': {
    name: 'String fuse',
    question: 'Do my strings need fuses, and what size?',
    description: 'Fuse rating for strings joined together, checked against the panel’s own limit.',
    engineering: true,
    fields: [
      f('isc', 'Panel Isc', 'A', 0.5, 40, 0.1),
      f('par', 'Strings joined together', undefined, 1, 50, 1, { integer: true }),
      f('mod', 'Largest series fuse on the panel label', 'A', 5, 60, 1),
    ],
    defaults: () => ({ isc: 14.3, par: 3, mod: 30 }),
    how: () => [
      'Lowest rating = panel Isc × 1.56 (1.25 for strong sun, 1.25 for long hours).',
      'Fuses are needed from 3 strings joined together.',
      'Next standard size: 10, 12, 15, 16, 20, 25, 30 or 32 A.',
    ],
    run: (v) => {
      const r = stringFuse(
        StringFuseInputSchema.parse({
          isc: v.isc,
          parallelStrings: v.par,
          moduleMaxSeriesFuseA: v.mod,
        }),
      );
      const size = r.suggestedFuseA ? `${r.suggestedFuseA} A` : 'Over 32 A';
      return {
        big: r.fuseRequired ? size : 'Not needed',
        caption: r.fuseRequired ? 'fuse for each string' : 'with 1 or 2 strings',
        tone: r.fuseRequired && !r.withinModuleMax ? 'bad' : 'good',
        rows: [
          ['Lowest rating', `${one(r.minRatingA)} A`],
          [
            'Within the panel’s own limit',
            r.withinModuleMax ? 'Yes' : 'No. Join fewer strings or change the design',
          ],
        ],
        say: 'Use fuses made for DC solar. Check the result against the Philippine Electrical Code.',
      };
    },
  },
  'inverter-match': {
    name: 'Inverter match',
    question: 'Does this inverter match my panels?',
    description: 'The panel-to-inverter ratio (DC/AC), and what it means.',
    engineering: true,
    fields: [
      f('kwp', 'All panels together', 'kWp', 0.3, 1000, 0.1),
      f('ac', 'Inverter size', 'kW', 0.3, 1000, 0.1),
    ],
    defaults: () => ({ kwp: 5.4, ac: 5 }),
    how: () => ['Ratio = panel size ÷ inverter size. 1.00 to 1.30 is the usual range.'],
    run: (v) => {
      const r = inverterRatio(
        InverterRatioInputSchema.parse({ arrayKwp: v.kwp, inverterAcKw: v.ac }),
      );
      return {
        big: r.ratio === null ? '–' : r.ratio.toFixed(2),
        caption: {
          ok: 'Good match.',
          undersized_array: 'The inverter is bigger than these panels need.',
          clipping_risk: 'Some power will be cut off around noon.',
          invalid: 'Enter the inverter size.',
        }[r.flag],
        tone: r.flag === 'ok' ? 'good' : 'ask',
        rows: [['Usual range', '1.00 to 1.30']],
        say: 'A bigger inverter is fine if you will add panels later. Check its lowest start voltage too.',
      };
    },
  },
  'panel-fit': {
    name: 'Panels on a roof side',
    question: 'How many panels fit on this roof side?',
    description: 'Type the size of one roof side and see the layout.',
    engineering: true,
    fields: [
      f('w', 'Roof width', 'm', 1, 100, 0.1),
      f('h', 'Roof height, along the slope', 'm', 1, 100, 0.1),
      f('edge', 'Space kept clear at the edges', 'm', 0, 3, 0.1),
    ],
    defaults: () => ({ w: 8, h: 5, edge: 0.4 }),
    how: (c) => [
      `Panel ${c.settings.config.panelWatts} W, ${PANEL.widthM} × ${PANEL.heightM} m, with 2 cm between panels.`,
      'Upright and sideways layouts are both tried, and the one with more panels is shown.',
      'Leave out skylights, vents and shade: they are not counted here.',
    ],
    run: (v, c) => {
      const watts = c.settings.config.panelWatts;
      const r = panelFit(
        PanelFitInputSchema.parse({
          planeWidthM: v.w,
          planeHeightM: v.h,
          setbackM: v.edge,
          gapM: 0.02,
          panelWidthM: PANEL.widthM,
          panelHeightM: PANEL.heightM,
          panelWatts: watts,
        }),
      );
      return {
        big: `${r.panels} panels`,
        caption: r.panels ? `${one(r.kwp)} kWp` : 'This side is too small for one panel.',
        tone: r.panels ? 'good' : 'ask',
        rows: r.panels
          ? [
              [
                'Layout',
                `${r.rows} ${r.rows === 1 ? 'row' : 'rows'} of ${r.cols}, ${r.orientation === 'landscape' ? 'sideways' : 'upright'}`,
              ],
              [
                'Power in a year, about',
                `${whole(r.kwp * c.settings.config.yieldKwhPerKwpDay * 365)} kWh`,
              ],
            ]
          : [],
        say: 'Is the roof not a rectangle? Use the roof check on the map, or ask for a site visit.',
        roof: { ...r, widthM: v.w!, heightM: v.h!, setbackM: v.edge! },
      };
    },
  },
  'yearly-power': {
    name: 'Yearly power, two roof sides',
    question: 'How much power will two roof sides make?',
    description: 'Add up two roof sides with their own sun and shade.',
    engineering: true,
    fields: [
      f('a', 'Side 1 size', 'kWp', 0, 1000, 0.1),
      f('ay', 'Side 1 yearly yield', 'kWh/kWp', 500, 2000, 10, {
        help: 'From PVGIS or PVWatts for this slope and direction.',
      }),
      f('as', 'Side 1 shade loss', '%', 0, 100, 1),
      f('b', 'Side 2 size', 'kWp', 0, 1000, 0.1),
      f('by', 'Side 2 yearly yield', 'kWh/kWp', 500, 2000, 10),
      f('bs', 'Side 2 shade loss', '%', 0, 100, 1),
    ],
    defaults: (c) => {
      const y = Math.round((c.settings.config.yieldKwhPerKwpDay * 365) / 10) * 10;
      return { a: 3, ay: y, as: 0, b: 3, by: y, bs: 5 };
    },
    how: (c) => [
      'Each side = size × yearly yield × (100% − shade loss). Then both sides are added.',
      `The starting yield is our average, ${c.settings.config.yieldKwhPerKwpDay} kWh a day for each kWp.`,
    ],
    run: (v) => {
      const r = systemProduction([
        RoofPlaneEnergySchema.parse({
          kwp: v.a,
          specificYieldKwhPerKwp: v.ay,
          shadingLossPct: v.as,
        }),
        RoofPlaneEnergySchema.parse({
          kwp: v.b,
          specificYieldKwhPerKwp: v.by,
          shadingLossPct: v.bs,
        }),
      ]);
      return {
        big: `${whole(r.annualKwh)} kWh`,
        caption: `in a year, about ${whole(r.annualKwh / 12)} a month`,
        tone: 'good',
        rows: [
          ['Whole system', `${one(r.kwp)} kWp`],
          ['Side 1', `${whole(r.perPlaneKwh[0]!)} kWh`],
          ['Side 2', `${whole(r.perPlaneKwh[1]!)} kWh`],
          ['Average yield', `${whole(r.specificYield)} kWh for each kWp`],
        ],
        say: 'Shade on one panel can pull down its whole string. Keep shaded panels in their own string.',
      };
    },
  },
  'cleaning-worth': {
    name: 'Is a cleaning worth it?',
    question: 'Will a cleaning pay for itself?',
    description: 'What dirt costs you each month, next to the price of a cleaning.',
    engineering: false,
    fields: [
      f('kwp', 'Your system size', 'kWp', 0.3, 1000, 0.1),
      f('loss', 'Power lost to dirt', '%', 0, 60, 1, {
        help: 'Compare a sunny day now with the same month last year in your app.',
      }),
      f('self', 'Solar you use yourself', '%', 0, 100, 5),
    ],
    defaults: () => ({ kwp: 5, loss: 5, self: 70 }),
    how: (c) => [
      `Lost power × ₱${c.settings.config.ratePhpPerKwh.toFixed(2)} for what you use, and ₱${c.settings.config.exportCreditPhpPerKwh.toFixed(2)} for what you send out.`,
      'The cleaning price is VServe’s price for homes today.',
    ],
    run: (v, c) => {
      const r = cleaningPayback(
        CleaningPaybackInputSchema.parse({ kwp: v.kwp, lossPct: v.loss, selfUsePct: v.self }),
        c.settings.config,
      );
      const price = c.cleaning.find((t) => t.maxKwp >= v.kwp!)?.priceCentavos ?? null;
      const months = price && r.lostPhpPerMonth > 0 ? price / 100 / r.lostPhpPerMonth : null;
      return {
        big: peso(r.lostPhpPerMonth),
        caption: 'lost to dirt each month',
        tone: months !== null && months > 12 ? 'ask' : 'good',
        rows: [
          ['Power lost', `${whole(r.lostKwh)} kWh a month`],
          ['Cleaning price', price ? peso(price / 100) : 'Ask for a price'],
          ['Pays for itself in', months === null ? '–' : `${one(months)} months`],
        ],
        say: 'Near a highway, a farm or construction? Dirt builds up faster there.',
      };
    },
  },
  borrow: {
    name: 'How much can I borrow?',
    question: 'What monthly payment is safe for my family?',
    description: 'A safe top payment from your income and the loans you already pay.',
    engineering: false,
    fields: [
      f('inc', 'Family income a month', '₱', 0, 10_000_000, 500),
      f('debt', 'Loans you pay now, a month', '₱', 0, 10_000_000, 100),
      f('rate', 'Yearly interest your lender quotes', '%', 0, 60, 0.25, {
        help: 'Ask your lender. The starting number is only an example.',
      }),
      f('term', 'Years to pay', undefined, 1, 30, 1, { integer: true }),
      f('cash', 'Cash you can put in', '₱', 0, 100_000_000, 1000),
      f('price', 'System price', '₱', 0, 100_000_000, 1000),
    ],
    defaults: () => ({ inc: 60000, debt: 8000, rate: 9, term: 5, cash: 30000, price: 210000 }),
    how: (c) => [
      `All your loans together stay under ${c.settings.finance.maxDtiPct}% of your income.`,
      'A lender may use a different limit, and decides who qualifies.',
    ],
    run: (v, c) => {
      const r = affordability(
        AffordabilityInputSchema.parse({
          grossMonthlyIncomePhp: v.inc,
          existingMonthlyDebtPhp: v.debt,
          maxDtiPct: c.settings.finance.maxDtiPct,
          annualRatePct: v.rate,
          termYears: v.term,
          cashAvailablePhp: v.cash,
          systemPricePhp: v.price,
        }),
      );
      return {
        big: peso(r.maxMonthlyPaymentPhp),
        caption: 'safest top payment a month',
        tone: r.affordsSystem ? 'good' : 'ask',
        rows: [
          ['Largest loan at that payment', peso(r.maxLoanPhp)],
          ['This system', r.affordsSystem ? 'Within reach' : 'Too much for now'],
        ],
        say: 'Aim for a payment lower than your solar savings. Then the system pays for itself.',
      };
    },
  },
  'referral-earnings': {
    name: 'Referral earnings',
    question: 'What can I earn from referrals?',
    description: 'Your reward for friends who go solar, at today’s rates.',
    engineering: false,
    fields: [
      f('n', 'Finished installs from your link this year', undefined, 0, 100, 1, { integer: true }),
      f('avg', 'Average price, without the battery', '₱', 0, 100_000_000, 1000),
    ],
    defaults: () => ({ n: 3, avg: 210000 }),
    how: ({ referral: r }) => [
      `${r.tier1}% for your 1st and 2nd install in a year, ${r.tier2}% for the 3rd to 5th, ${r.tier3}% from the 6th.`,
      'Paid when the job is finished and fully paid through VServe, after a 14-day wait.',
      'Only for installers that joined the referral programme.',
    ],
    run: (v, { referral }) => {
      const at = (n: number) =>
        referralEarnings(
          ReferralInputSchema.parse({
            avgJobPhp: v.avg,
            completedReferrals: n,
            tier1Pct: referral.tier1,
            tier2Pct: referral.tier2,
            tier3Pct: referral.tier3,
            maintenanceReferrals: 0,
          }),
        ).total;
      const total = at(v.n!);
      return {
        big: peso(total),
        caption: 'earned in a year',
        tone: 'good',
        rows: [['Your next install would add', peso(at(v.n! + 1) - total)]],
        say: 'Get your link once your own system is finished, or apply as an ambassador.',
      };
    },
  },
} satisfies Record<string, QuickTool>;

export type QuickToolId = keyof typeof QUICK_TOOLS;
export const quickTool = (id: string): QuickTool | null =>
  Object.hasOwn(QUICK_TOOLS, id) ? QUICK_TOOLS[id as QuickToolId] : null;

export const SEED_REFERRAL = { tier1: 1.5, tier2: 2, tier3: 3 };
/** Referral rates from the `settings` table (public read, cached for an hour). */
export async function loadReferralRates(): Promise<QuickContext['referral']> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return SEED_REFERRAL;
  try {
    const res = await fetch(`${url}/rest/v1/settings?select=value&key=eq.referrals.rates`, {
      headers: { apikey: key, authorization: `Bearer ${key}` },
      next: { revalidate: 3600 },
    });
    const v = res.ok
      ? ((await res.json()) as { value: Record<string, unknown> }[])[0]?.value
      : null;
    const [a, b, c] = [Number(v?.tier1), Number(v?.tier2), Number(v?.tier3)];
    return [a, b, c].every((n) => Number.isFinite(n) && n >= 0)
      ? { tier1: a, tier2: b, tier3: c }
      : SEED_REFERRAL;
  } catch {
    return SEED_REFERRAL;
  }
}
