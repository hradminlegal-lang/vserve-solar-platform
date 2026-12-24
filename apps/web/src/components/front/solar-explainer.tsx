'use client';

import { useState } from 'react';

type Kind = 'grid' | 'hybrid' | 'off';
type Moment = 'noon' | 'night' | 'out';
type Flow = 'sun' | 'home' | 'sell' | 'buy' | 'charge' | 'battery';

const KINDS: [Kind, string][] = [
  ['grid', 'Grid-tie'],
  ['hybrid', 'Hybrid'],
  ['off', 'Off-grid'],
];
const MOMENTS: [Moment, string][] = [
  ['noon', 'Sunny noon'],
  ['night', 'Night'],
  ['out', 'Brownout'],
];
const STORY: Record<Kind, Record<Moment, { text: string; flows: Flow[]; dark?: boolean }>> = {
  grid: {
    noon: {
      text: 'Your roof runs the house. Extra power goes out to the electric company for bill credits.',
      flows: ['sun', 'home', 'sell'],
    },
    night: {
      text: 'No sun, so you buy power as usual. Your daytime credits lower the bill.',
      flows: ['buy', 'home'],
    },
    out: {
      text: 'Everything is off, even in full sun. The inverter must stop so repair crews stay safe.',
      flows: [],
      dark: true,
    },
  },
  hybrid: {
    noon: {
      text: 'Your roof runs the house and fills the battery. What is left goes out for bill credits.',
      flows: ['sun', 'home', 'charge', 'sell'],
    },
    night: {
      text: 'The battery takes over after dark. You buy power only when it runs low.',
      flows: ['battery', 'home'],
    },
    out: {
      text: 'The street is dark, but your lights, ref and fans stay on from the sun and the battery.',
      flows: ['sun', 'home', 'battery'],
    },
  },
  off: {
    noon: {
      text: 'Your roof runs the house and fills the battery. There is no electric company at all.',
      flows: ['sun', 'home', 'charge'],
    },
    night: {
      text: 'The battery runs the house until morning. If it empties, you wait for the sun.',
      flows: ['battery', 'home'],
    },
    out: {
      text: 'A brownout doesn’t reach you, because you are not on the line.',
      flows: ['sun', 'home', 'charge'],
    },
  },
};

function Choices<T extends string>({
  legend,
  items,
  value,
  onPick,
}: {
  legend: string;
  items: [T, string][];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="pb-2 font-bold">{legend}</legend>
      <div className="grid grid-cols-3 gap-1.5">
        {items.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={value === k}
            onClick={() => onPick(k)}
            className="min-h-13 rounded-xl border-2 border-navy-muted px-1 font-bold leading-tight aria-pressed:border-sun aria-pressed:bg-sun aria-pressed:text-sun-ink"
          >
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** "How solar works": pick a kind of solar and a moment, and see where the power goes. */
export function SolarExplainer() {
  const [kind, setKind] = useState<Kind>('grid');
  const [at, setAt] = useState<Moment>('noon');
  const s = STORY[kind][at];
  return (
    <div className="grid overflow-hidden rounded-3xl bg-navy text-navy-ink lg:grid-cols-[1.7fr_1fr]">
      <Scene kind={kind} at={at} flows={s.flows} dark={Boolean(s.dark)} label={s.text} />
      <div className="flex flex-col gap-5 p-5 sm:p-8">
        <Choices legend="Kind of solar" items={KINDS} value={kind} onPick={setKind} />
        <Choices legend="What is happening" items={MOMENTS} value={at} onPick={setAt} />
        <p className="min-h-28 text-xl leading-snug" aria-live="polite">
          {s.text}
        </p>
      </div>
    </div>
  );
}

function Scene({
  kind,
  at,
  flows,
  dark,
  label,
}: {
  kind: Kind;
  at: Moment;
  flows: Flow[];
  dark: boolean;
  label: string;
}) {
  const night = at === 'night';
  const has = (f: Flow) => flows.includes(f);
  const battery = kind !== 'grid';
  const grid = kind !== 'off';
  const text = night ? '#ffffff' : '#0f2a43';
  const pole = night ? '#c3d0dc' : '#3b4a57';
  const sun = '#c86f00';
  const green = night ? '#7fe0a6' : '#176a3b';
  return (
    <svg viewBox="0 0 760 430" role="img" aria-label={label} className="block h-auto w-full">
      <rect width="760" height="430" fill={night ? '#14324d' : '#bfe0f2'} />
      {night ? (
        <>
          <circle cx="110" cy="84" r="34" fill="#f3efdc" />
          <circle cx="125" cy="76" r="30" fill="#14324d" />
        </>
      ) : (
        <>
          <circle cx="110" cy="84" r="40" fill="#f7a11a" />
          <path
            d="M110 22v-8M110 154v-8M48 84h-8M180 84h-8M66 40l-6-6M160 134l-6-6M154 40l6-6M60 134l6-6"
            stroke="#f7a11a"
            strokeWidth="7"
            strokeLinecap="round"
          />
        </>
      )}
      <path d="M0 356c160-20 420-20 760 0v74H0z" fill={night ? '#1d4a3a' : '#a8d3a0'} />
      <path d="M250 214h230v146H250z" fill={night ? '#d9dfe4' : '#ffffff'} />
      <path d="M226 220L300 126h170l40 94z" fill={night ? '#5a3429' : '#a5503a'} />
      <path d="M262 206l50-68h134l22 68z" fill="#0f3a63" stroke="#cfe0ee" strokeWidth="2.5" />
      <path
        d="M286 172h172M312 138l-14 68M345 138l-6 68M378 138l2 68M412 138l12 68"
        stroke="#6f9cc4"
        strokeWidth="2"
        fill="none"
      />
      <g fill={dark ? '#6b7a89' : '#ffd773'} stroke="#0f2a43" strokeWidth="3">
        <rect x="276" y="248" width="58" height="50" rx="4" />
        <rect x="396" y="248" width="58" height="50" rx="4" />
      </g>
      <path d="M346 360v-74h38v74z" fill="#0f2a43" />
      <g transform="translate(530 232)">
        <rect width="62" height="74" rx="8" fill="#fff" stroke="#0f2a43" strokeWidth="3" />
        <rect x="12" y="12" width="38" height="20" rx="3" fill={dark ? '#a2331c' : '#176a3b'} />
        <path d="M17 52c5-9 10-9 14 0s9 9 14 0" fill="none" stroke="#0f2a43" strokeWidth="3" />
      </g>
      {battery ? (
        <g transform="translate(530 336)">
          <rect x="8" width="46" height="60" rx="7" fill="#0f2a43" stroke="#fff" />
          <rect x="20" y="-6" width="22" height="8" rx="2" fill="#0f2a43" />
          <rect
            x="15"
            y={has('battery') ? 24 : 12}
            width="32"
            height={has('battery') ? 29 : 41}
            rx="3"
            fill="#4fbf7b"
          />
        </g>
      ) : null}
      {grid ? (
        <g stroke={pole} fill="none" strokeLinecap="round">
          <path d="M690 372V150M660 176h60M664 200h52" strokeWidth="6" />
          <path d="M666 176C720 190 750 188 760 184M716 176c20 8 30 8 44 6" strokeWidth="2.5" />
        </g>
      ) : null}
      {grid && at === 'out' ? (
        <g transform="translate(690 118)">
          <circle r="21" fill="#a2331c" />
          <path d="M-8-8L8 8M8-8L-8 8" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        </g>
      ) : null}
      <g className="font-display text-[26px] sm:text-[18px]" fill={text}>
        <text x="561" y="222" textAnchor="middle">
          Inverter
        </text>
        {battery ? (
          <text x="598" y="372">
            Battery
          </text>
        ) : null}
        {grid ? (
          <text x="690" y={battery ? 414 : 400} textAnchor="middle">
            Grid
          </text>
        ) : null}
      </g>
      {has('sun') ? (
        <>
          <path className="flow" d="M150 104 L262 150" stroke={sun} />
          <path className="flow" d="M470 176 C520 170 556 178 558 196" stroke={sun} />
        </>
      ) : null}
      {has('home') ? <path className="flow" d="M528 280 H482" stroke={green} /> : null}
      {has('charge') ? <path className="flow" d="M561 308 V330" stroke={green} /> : null}
      {has('battery') ? <path className="flow" d="M561 330 V308" stroke={green} /> : null}
      {has('sell') ? (
        <path className="flow" d="M594 262 C630 262 640 204 662 200" stroke={sun} />
      ) : null}
      {has('buy') ? (
        <path className="flow" d="M662 200 C640 204 630 262 594 262" stroke="#cfe3f3" />
      ) : null}
    </svg>
  );
}
