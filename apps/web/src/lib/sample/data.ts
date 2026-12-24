/**
 * Made-up people, quotes and jobs for the sample accounts at /sample. Nothing here is stored or
 * sent, and no sign-in is needed. The companies are the same "Demo" ones as in supabase/demo.
 */
export const SAMPLE_USE_KWH = 398;

export interface SampleQuote {
  id: string;
  company: string;
  slug: string;
  type: 'Grid-tie' | 'Hybrid';
  kwp: number;
  price: number;
  battery: number;
  claim: number;
  inWriting: number;
  validDays: number;
  lines: Record<(typeof QUOTE_LINES)[number], string | null>;
  terms: string;
}
export const QUOTE_LINES = [
  'Panels',
  'Inverter',
  'Battery',
  'Mounting',
  'Protection and wiring',
  'Installation',
  'Permits and net metering',
  'Panel warranty',
  'Inverter warranty',
  'Workmanship warranty',
] as const;

export const SAMPLE_QUOTES: SampleQuote[] = [
  {
    id: 'rooftop',
    company: 'Demo Rooftop Solar',
    slug: 'demo-rooftop-solar',
    type: 'Grid-tie',
    kwp: 3,
    price: 195000,
    battery: 0,
    claim: 360,
    inWriting: 12,
    validDays: 25,
    lines: {
      Panels: '5 × 600 W, Demo Panel',
      Inverter: '3 kW, Demo Grid-tied',
      Battery: 'None',
      Mounting: 'Aluminium rails on metal sheet',
      'Protection and wiring': 'DC isolator, breakers, surge protection',
      Installation: '2 days',
      'Permits and net metering': 'Included, the company files them',
      'Panel warranty': '12 years, and 80% power at 25 years',
      'Inverter warranty': '5 years',
      'Workmanship warranty': '2 years',
    },
    terms: '30% to start, 60% when parts arrive, 10% after testing',
  },
  {
    id: 'bright',
    company: 'Demo Bright Homes Solar',
    slug: 'demo-bright-homes',
    type: 'Hybrid',
    kwp: 3,
    price: 345000,
    battery: 130000,
    claim: 365,
    inWriting: 11,
    validDays: 18,
    lines: {
      Panels: '5 × 600 W, Demo Panel',
      Inverter: '5 kW hybrid, Demo Hybrid',
      Battery: '5 kWh, Demo LFP battery',
      Mounting: 'Aluminium rails on metal sheet',
      'Protection and wiring': 'DC isolator, breakers, surge protection',
      Installation: '3 days',
      'Permits and net metering': 'Included, the company files them',
      'Panel warranty': '12 years. Power warranty not written',
      'Inverter warranty': '10 years',
      'Workmanship warranty': '3 years',
    },
    terms: '30% to start, 60% when parts arrive, 10% after testing',
  },
  {
    id: 'sun',
    company: 'Demo Sun Trading',
    slug: 'demo-sun-trading',
    type: 'Grid-tie',
    kwp: 3.3,
    price: 148000,
    battery: 0,
    claim: 520,
    inWriting: 3,
    validDays: 6,
    lines: {
      Panels: '6 × 550 W, brand not written',
      Inverter: '3 kW, brand not written',
      Battery: 'None',
      Mounting: null,
      'Protection and wiring': null,
      Installation: null,
      'Permits and net metering': null,
      'Panel warranty': '10 years',
      'Inverter warranty': null,
      'Workmanship warranty': null,
    },
    terms: '50% to start, 50% on the day',
  },
];

export interface SampleJob {
  id: string;
  what: string;
  place: string;
  /** Days from today. */
  inDays: number;
  part: 'Morning' | 'Afternoon';
  km: number;
  /** Cleaning pay comes from the live price list; other work has its own price. */
  kwp?: number;
  pay?: number;
  state: 'asked' | 'today' | 'open' | 'done';
  note: string;
}
export const SAMPLE_JOBS: SampleJob[] = [
  {
    id: 'crew',
    what: 'Installation crew, 2 days',
    place: 'Biñan',
    inDays: 11,
    part: 'Morning',
    km: 9,
    pay: 3600,
    state: 'asked',
    note: 'Demo Rooftop Solar picked you. 5.4 kWp on a metal roof, crew of 3.',
  },
  {
    id: 'today',
    what: 'Panel cleaning, 5 kWp',
    place: 'Santa Rosa',
    inDays: 0,
    part: 'Morning',
    km: 6,
    kwp: 5,
    state: 'today',
    note: 'One floor, metal roof, tap near the ladder.',
  },
  {
    id: 'open1',
    what: 'Panel cleaning, 3 kWp',
    place: 'Cabuyao',
    inDays: 2,
    part: 'Afternoon',
    km: 3,
    kwp: 3,
    state: 'open',
    note: 'Two floors, tile roof.',
  },
  {
    id: 'open2',
    what: 'Panel cleaning, 8 kWp',
    place: 'Calamba',
    inDays: 4,
    part: 'Morning',
    km: 14,
    kwp: 8,
    state: 'open',
    note: 'Small shop, flat roof.',
  },
  {
    id: 'done1',
    what: 'Panel cleaning, 5 kWp',
    place: 'Cabuyao',
    inDays: -6,
    part: 'Morning',
    km: 4,
    kwp: 5,
    state: 'done',
    note: 'Approved by the customer.',
  },
  {
    id: 'done2',
    what: 'Panel cleaning, 3 kWp',
    place: 'Biñan',
    inDays: -13,
    part: 'Afternoon',
    km: 9,
    kwp: 3,
    state: 'done',
    note: 'Approved by the customer.',
  },
];
export const JOB_STEPS = [
  'Say you are on the way',
  'Photo of the inverter screen and the dirty panels',
  'Clean, then tick the four checks',
  'Photo of the clean panels',
  'The customer approves, and your pay is on its way',
];

export const SAMPLE_LEADS = [
  {
    name: 'Ana Reyes',
    place: 'Biñan',
    stage: 'Proposal sent',
    detail: '₱6,000 bill. Opened your quote 3 times',
    next: 'Call today',
  },
  {
    name: 'Dino Garcia',
    place: 'Cabuyao',
    stage: 'Design',
    detail: '₱9,500 bill. Wants a battery',
    next: 'Finish the roof design',
  },
  {
    name: 'Ella Mendoza',
    place: 'Santa Rosa',
    stage: 'Site visit',
    detail: '₱7,800 bill. Metal roof',
    next: 'Visit tomorrow, 9 in the morning',
  },
  {
    name: 'Sari-sari store',
    place: 'Calamba',
    stage: 'New',
    detail: '₱14,000 bill. Asked for 3 offers',
    next: 'Answer within 24 hours',
  },
] as const;

export const SAMPLE_PEOPLE = {
  customer: { name: 'Ana', full: 'Ana Reyes, homeowner in Biñan', alt: 'Ana’s offers and savings' },
  technician: { name: 'Jun', full: 'Jun Castro, technician in Cabuyao', alt: 'Jun’s jobs and pay' },
  company: {
    name: 'Marco',
    full: 'Marco, owner of Demo Rooftop Solar',
    alt: 'Marco’s leads, quotes and crew',
  },
} as const;
