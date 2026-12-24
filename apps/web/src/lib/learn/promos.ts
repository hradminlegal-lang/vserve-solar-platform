import type { Person } from '../tools';

/**
 * Offers, rules and news at /promos. Loan rates are never typed here: they come from the
 * `lender_products` table. Every line keeps its source and the day it was checked.
 */
export interface Promo {
  title: string;
  text: string;
  who: Person[];
  group: 'vserve' | 'rule' | 'soon';
  source: { name: string; url: string };
  /** Day a person or Claude last read the source, YYYY-MM-DD. */
  checkedOn: string;
}

export const PROMOS: Promo[] = [
  {
    title: 'Free visit to check your roof',
    text: 'VServe looks at your roof, meter and panelboard before it quotes. No charge, and you do not have to buy.',
    who: ['customer'],
    group: 'vserve',
    source: { name: 'VServe Solar', url: 'https://vserve.ph/vservesolar/' },
    checkedOn: '2026-12-24',
  },
  {
    title: 'Free cleaning after the first year',
    text: 'For systems that VServe installs.',
    who: ['customer'],
    group: 'vserve',
    source: { name: 'VServe Solar', url: 'https://vserve.ph/vservesolar/faq/' },
    checkedOn: '2026-12-24',
  },
  {
    title: 'Net metering: unused credits move to your next bills',
    text: 'Extra solar you send out becomes credits. What you do not use this month is kept for later bills. If you sell the house, you can agree in writing to pass the credits to the new owner.',
    who: ['customer', 'company'],
    group: 'rule',
    source: {
      name: 'Power Philippines, ERC Resolution 15 of 2025',
      url: 'https://powerphilippines.com/erc-eases-net-metering-rules-to-boost-renewable-energy-use/',
    },
    checkedOn: '2026-12-24',
  },
  {
    title: 'Power companies have 10 working days to finish net metering',
    text: 'Down from 20. The count starts when your papers are complete. City hall has 3 working days for its permits.',
    who: ['customer', 'company'],
    group: 'rule',
    source: {
      name: 'GMA News, April 2026',
      url: 'https://www.gmanetwork.com/news/money/companies/982263/doe-approval-time-net-metering-applications/story',
    },
    checkedOn: '2026-12-24',
  },
  {
    title: 'Small plug-in solar needs no building permit',
    text: 'For kits up to 1,000 W of panels with a micro-inverter up to 800 W. You only write to your power company after you install it.',
    who: ['customer', 'technician', 'company'],
    group: 'rule',
    source: {
      name: 'Manila Bulletin, DOE Circular DC2026-08-0017',
      url: 'https://mb.com.ph/2026/08/06/doe-scraps-permits-fees-for-home-business-solar-panels',
    },
    checkedOn: '2026-12-24',
  },
  {
    title: 'Bigger own-use systems: no clearance from the power company first',
    text: 'For systems that never send power out. The power company cannot ask for clearances or inspection fees before you install. You still tell them in writing, and you still need a building permit.',
    who: ['customer', 'technician', 'company'],
    group: 'rule',
    source: {
      name: 'Manila Bulletin, DOE Circular DC2026-08-0017',
      url: 'https://mb.com.ph/2026/08/06/doe-scraps-permits-fees-for-home-business-solar-panels',
    },
    checkedOn: '2026-12-24',
  },
  {
    title: 'Two more government loans are being prepared',
    text: 'LandBank plans a home solar loan, SunPower, for early 2027. SSS is still finishing the terms of its own energy loan.',
    who: ['customer'],
    group: 'soon',
    source: {
      name: 'GMA News, 29 November 2026',
      url: 'https://gmanetwork.com/news/money/economy/1011105/financial-institutions-tapped-to-offer-affordable-residential-solar-loans/story/',
    },
    checkedOn: '2026-12-24',
  },
];

/** Rules and offers change. After this many days a line says it needs another check. */
export const RECHECK_DAYS = 90;
export const needsRecheck = (checkedOn: string, today: Date) =>
  (today.getTime() - Date.parse(`${checkedOn}T00:00:00+08:00`)) / 86_400_000 > RECHECK_DAYS;
export const promoDay = (iso: string) =>
  new Date(`${iso}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
