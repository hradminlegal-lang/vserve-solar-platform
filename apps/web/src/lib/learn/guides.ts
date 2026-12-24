import { QUOTE_DOC_ITEMS } from '../calculators';
import type { Person } from '../tools';

/**
 * Guides at /learn/[guide]. `checked` stays null until a named VServe expert has read the guide;
 * until then the page says so and stays out of search engines. Only VServe fills it in.
 */
export type GuideBlock =
  | { h: string }
  | { p: string }
  | { ul: readonly string[] }
  | { ol: readonly string[] }
  | { table: { head: string[]; rows: string[][] } };

export interface Guide {
  id: string;
  title: string;
  text: string;
  who: Person[];
  minutes: number;
  /** The answer in one or two sentences, shown first and in big letters. */
  answer: string;
  body: GuideBlock[];
  /** Ids from lib/tools.ts. */
  tools: string[];
  sources?: { name: string; url: string }[];
  /** `on` is a day, like 2026-12-24. Changing a guide's facts means asking for a new check. */
  checked: { by: string; on: string } | null;
}

/** The owner named her as the VServe checker of the first 7 guides on 24 December 2026. */
const RACHANEE = { by: 'Rachanee Munar', on: '2026-12-24' };

export const GUIDES: Guide[] = [
  {
    id: 'solar-in-a-brownout',
    title: 'Does solar work in a brownout?',
    text: 'Why plain solar switches off, and what keeps the lights on',
    who: ['customer'],
    minutes: 2,
    answer:
      'Without a battery, no. A grid-tie system switches itself off within seconds, even at noon. With a battery and a hybrid inverter, yes.',
    body: [
      { h: 'Why it switches off' },
      {
        p: 'Repair crews work on lines they believe are dead. If your roof kept sending power out, someone could be hurt. So every grid-tie inverter must stop by itself. This is called anti-islanding.',
      },
      { h: 'How to keep power on' },
      {
        p: 'A hybrid system adds a battery. When the power goes out, it cuts itself off from the street and feeds the circuits you picked: usually lights, ref, fans and Wi-Fi. When the power returns, it joins again on its own.',
      },
      { h: 'Which one is for you?' },
      {
        p: 'Few brownouts, and you mainly want a lower bill? Grid-tie costs least. Do brownouts stop your work or spoil your food? Choose hybrid, then decide what must stay on.',
      },
    ],
    tools: ['battery', 'bill'],
    checked: RACHANEE,
  },
  {
    id: 'kinds-of-solar',
    title: 'Grid-tie, hybrid or off-grid?',
    text: 'The three kinds of solar, side by side',
    who: ['customer', 'company'],
    minutes: 3,
    answer:
      'Grid-tie has the lowest price and no battery. Hybrid adds a battery for brownouts and nights. Off-grid is for places the power lines do not reach.',
    body: [
      {
        table: {
          head: ['', 'Grid-tie', 'Hybrid', 'Off-grid'],
          rows: [
            ['Battery', 'No', 'Yes', 'Yes'],
            ['Works in a brownout', 'No', 'Yes, on backup circuits', 'Yes'],
            ['Sends extra power out', 'Yes', 'Yes', 'No'],
            ['Price', 'Lowest', 'Higher', 'Highest'],
          ],
        },
      },
      { h: 'Start small, grow later' },
      {
        p: 'Not ready for a battery? Ask for a hybrid inverter now. You can add the battery later without changing the inverter. Check that the battery you want is on the inverter’s list.',
      },
    ],
    tools: ['battery', 'savings'],
    checked: RACHANEE,
  },
  {
    id: 'five-steps-to-solar',
    title: 'How a solar project goes, in 5 steps',
    text: 'And what to prepare before you ask for a quote',
    who: ['customer'],
    minutes: 2,
    answer: 'Site check, design and quote, permits, installation, then switch-on and care.',
    body: [
      {
        ol: [
          'Site check. Someone looks at your roof, meter and panelboard.',
          'Design and quote. You get a layout, a price and the warranties in writing.',
          'Permits and net metering. The company files with your city hall and your power company.',
          'Installation and testing. The crew mounts, wires and tests the system.',
          'Switch-on and care. You learn the monitoring app and when to clean.',
        ],
      },
      { h: 'Have these ready' },
      {
        ul: [
          'Your latest electric bill',
          'Your location and a photo of the building',
          'A photo of your electric meter',
          'A photo of your panelboard, the box with the breakers',
        ],
      },
    ],
    tools: ['bill', 'roof'],
    checked: RACHANEE,
  },
  {
    id: 'net-metering-time',
    title: 'How long does net metering take?',
    text: 'The steps, and the time limits the government set',
    who: ['customer', 'company'],
    minutes: 3,
    answer:
      'Your power company has 10 working days, once your papers are complete. City hall has 3 working days to act on each permit.',
    body: [
      { h: 'The order' },
      {
        ol: [
          'Your installer draws the wiring diagram and applies for the electrical permit.',
          'The system is installed, then city hall inspects it and gives the final electrical inspection certificate.',
          'The company sends the full application to your power company.',
          'The power company puts in a two-way meter. Your credits start.',
        ],
      },
      { h: 'What slows it down' },
      {
        p: 'The count starts only when the papers are complete. Ask your company for its checklist before you sign.',
      },
      { h: 'Where the limits come from' },
      {
        p: 'The Department of Energy cut the power company’s limit from 20 to 10 working days in April 2026, during the energy emergency. A circular from early 2026 says a permit counts as approved when city hall does not act in time.',
      },
    ],
    tools: ['quote-check'],
    sources: [
      {
        name: 'GMA News: DOE reduces approval time',
        url: 'https://www.gmanetwork.com/news/money/companies/982263/doe-approval-time-net-metering-applications/story',
      },
      {
        name: 'Power Philippines: city hall limits',
        url: 'https://powerphilippines.com/doe-orders-lgus-to-clear-net-metering-permits-in-3-7-days/',
      },
    ],
    checked: RACHANEE,
  },
  {
    id: 'choose-a-company',
    title: 'How to choose a solar company',
    text: 'What to ask, and 12 things to get in writing',
    who: ['customer'],
    minutes: 3,
    answer:
      'Ask for finished jobs near you, the name of a licensed engineer or electrician, and everything in writing.',
    body: [
      { h: 'Check four things' },
      {
        ul: [
          'Skill. Who signs the design? Ask for the PRC licence.',
          'Record. See photos of finished jobs, and talk to one owner.',
          'Good name. Read their reviews and see how they answer complaints.',
          'After-sales. Who comes when something breaks, and how fast?',
        ],
      },
      { h: '12 things to get in writing' },
      { ol: QUOTE_DOC_ITEMS },
    ],
    tools: ['quote-check', 'companies'],
    checked: RACHANEE,
  },
  {
    id: 'clean-panels-safely',
    title: 'Clean solar panels the right way',
    text: 'A checklist from arrival to the last photo',
    who: ['technician'],
    minutes: 2,
    answer:
      'Cool panels, a soft brush, clean water and two people. Go early or late in the day: cold water on hot glass can crack it.',
    body: [
      { h: 'Before you climb' },
      {
        ul: [
          'Harness and rope on before you leave the ladder',
          'Dry roof, no strong wind, no lightning',
          'System switched off the way the inverter manual says',
          'Photo of the inverter screen and the dirty panels',
        ],
      },
      { h: 'The four checks' },
      {
        ul: [
          'All panels rinsed and cleaned',
          'Panels checked for cracks and damage. Report any.',
          'Inverter back on, with normal status',
          'Work area left clean',
        ],
      },
      { h: 'Never' },
      {
        ul: [
          'Step on a panel or use a pressure washer',
          'Pull a connector apart while the system is making power',
          'Touch wiring without the licence for it',
        ],
      },
    ],
    tools: ['cleaning', 'jobs'],
    checked: RACHANEE,
  },
  {
    id: 'write-a-quote',
    title: 'Write a quote customers trust',
    text: 'The standard format, and what lowers a score',
    who: ['company'],
    minutes: 3,
    answer:
      'Same fields, same order, every company. Customers can compare in a minute, and a complete quote scores higher.',
    body: [
      { h: 'The 12 items we count' },
      { ol: QUOTE_DOC_ITEMS },
      { h: 'Three things that lower a score' },
      {
        ul: [
          'A price for each kWp far outside the usual range, without the battery',
          'Promising more power than the sun gives in a month',
          'A blank line. Write “not included” instead.',
        ],
      },
      { h: 'Try it on your own quote' },
      {
        p: 'Put one of your past quotes in the quote checker. It shows the same score your customer sees.',
      },
    ],
    tools: ['quotes', 'quote-check'],
    checked: RACHANEE,
  },
];

export const guide = (id: string) => GUIDES.find((g) => g.id === id) ?? null;

/** Solar words: English, then Tagalog. */
export const WORDS: { word: string; en: string; tl: string }[] = [
  {
    word: 'kWh (kilowatt-hour)',
    en: 'What you pay for on your bill. A 1 HP aircon uses about 1 kWh an hour.',
    tl: 'Ito ang binabayaran mo sa bill. Mga 1 kWh bawat oras ang 1 HP na aircon.',
  },
  {
    word: 'kWp (kilowatt-peak)',
    en: 'The size of a solar system. 3 kWp is about 5 panels.',
    tl: 'Laki ng solar system. Ang 3 kWp ay mga 5 panel.',
  },
  {
    word: 'Inverter',
    en: 'The box that turns panel power into power your appliances can use.',
    tl: 'Kahon na ginagawang pang-appliance ang kuryente mula sa panel.',
  },
  {
    word: 'Net metering',
    en: 'Extra solar goes to the power company and comes back as bill credits.',
    tl: 'Ang sobrang solar ay napupunta sa power company at bumabalik bilang bawas sa bill.',
  },
  {
    word: 'Hybrid',
    en: 'Solar with a battery. Works at night and in a brownout.',
    tl: 'Solar na may baterya. Gumagana sa gabi at kahit brownout.',
  },
  {
    word: 'String',
    en: 'Panels connected in a row, one after another.',
    tl: 'Mga panel na magkakasunod ang koneksyon.',
  },
  {
    word: 'Payback',
    en: 'The time until your savings equal what you paid.',
    tl: 'Gaano katagal bago mabawi ng tipid ang ginastos mo.',
  },
  {
    word: 'Ocular visit',
    en: 'Someone comes to look at your roof and wiring before quoting.',
    tl: 'May pupunta para tingnan ang bubong at wiring bago mag-quote.',
  },
];
