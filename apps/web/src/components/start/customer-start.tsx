'use client';

import { Input } from '@vserve/ui';
import { useRouter } from 'next/navigation';
import { type FormEvent, useId, useState } from 'react';
import { BillSlider } from '@/components/front/bill-slider';
import { one, peso, years } from '@/lib/front/format';
import { Icon } from '@/components/site/icon';
import house from '@/images/house.webp';
import { type BillEstimate, estimateFor, QUICK_BILLS } from '@/lib/front/slider';
import { startSaveCustomer } from '@/lib/start/actions';
import type { CustomerDraft } from '@/lib/start/draft';
import { PLACE_NAMES } from '@/lib/start/places';
import { AccountStep, CONSENT, type Visitor } from './account-step';
import {
  bigButton,
  Choice,
  Facts,
  Group,
  Problem,
  Title,
  useScreens,
  WizardShell,
} from './wizard-shell';
import { SunnyPhoto } from './sunny-photo';

const TIPS = [
  'Magandang araw! I’m Sunny. I’ll guide you from here.',
  'Look for “kWh” near your total. That number matters more than the pesos.',
  'Condo? Ask the building first if you may use the roof.',
  'Backup power needs a battery, so the price is higher.',
  'Salamat! Next, find your house on the map to count the panels that really fit.',
  'Companies see your name and number only after you ask for offers and they accept.',
];
/** Filled bars for each screen; the result is not a step of its own. */
const STEP = [0, 1, 2, 3, 3, 4];

export function CustomerStart({
  rows,
  assumptions,
  bill,
  visitor,
}: {
  rows: BillEstimate[];
  assumptions: string;
  bill: number | null;
  visitor: Visitor;
}) {
  const router = useRouter();
  const list = useId();
  // Coming from the slider on the home page, the bill is already known.
  const { at, go } = useScreens(bill ? 2 : 0);
  const [d, setD] = useState<CustomerDraft>({
    bill: bill ?? 6000,
    property: 'house',
    roof: 'metal',
    city: '',
    goal: 'both',
    months: 3,
  });
  const [problem, setProblem] = useState<string | null>(null);
  const set = (p: Partial<CustomerDraft>) => setD((x) => ({ ...x, ...p }));
  const e = estimateFor(rows, d.bill);

  function next(ev: FormEvent) {
    ev.preventDefault();
    if (at === 2 && d.city.trim().length < 2) return setProblem('Type your city or town.');
    setProblem(null);
    go(at + 1);
  }
  const button = ['Start', 'Next', 'Next', 'Show my estimate', 'Save it and get offers'][at];

  return (
    <WizardShell
      person="customer"
      photo={house}
      alt="House with a pool and solar panels on its roof"
      position="60% 45%"
      tip={TIPS[at]!}
      screen={at}
      step={STEP[at]!}
      label={at === 0 ? '4 steps' : at === 4 ? 'Your result' : `Step ${STEP[at]} of 4`}
      onBack={at === 0 ? null : () => go(at - 1)}
    >
      {at === 5 ? (
        <AccountStep
          visitor={visitor}
          title="Keep this and get your offers"
          text="We email you a 6-digit code. No password to remember."
          consent={CONSENT}
          onIn={async () => {
            const r = await startSaveCustomer(d);
            if (!r.ok) return r.message;
            router.push('/me?welcome=1');
            return null;
          }}
        />
      ) : (
        <form onSubmit={next} noValidate className="flex flex-1 flex-col gap-4">
          {at === 0 ? (
            <>
              <Title>Welcome! Let’s see if solar fits your home</Title>
              <p className="text-lg text-muted">
                Four short steps. You see your estimate before we ask for your email.
              </p>
              <Facts
                items={[
                  ['Have your electric bill ready', 'A good guess works too.'],
                  ['Know your roof type', 'Metal sheet, tile or concrete.'],
                  [
                    'Nobody will call you',
                    'Companies see your details only when you ask for offers.',
                  ],
                ]}
              />
            </>
          ) : null}
          {at === 1 ? (
            <>
              <Title>How much is your electric bill?</Title>
              <SunnyPhoto
                kind="bill"
                title="Take a photo of my bill"
                className="border-sun bg-sun-soft"
                onRead={(v) => {
                  if (!v.amountPhp)
                    return v.kwh
                      ? `We read ${v.kwh} kWh, but not the amount. Slide to it below.`
                      : 'We could not read the bill. Slide to your usual bill below.';
                  const bill = estimateFor(rows, v.amountPhp).bill;
                  set({ bill });
                  return `We read ${peso(v.amountPhp)}${v.kwh ? ` and ${v.kwh} kWh` : ''}. The slider is at ${peso(bill)}. Is that right?`;
                }}
              />
              <BillSlider
                bill={d.bill}
                onChange={(b) => set({ bill: b })}
                label="Slide to your usual bill"
              />
              <div className="grid grid-cols-4 gap-2" role="group" aria-label="Common bills">
                {QUICK_BILLS.map((b) => (
                  <Choice
                    key={b}
                    center
                    on={d.bill === b}
                    onPick={() => set({ bill: b })}
                    title={peso(b)}
                  />
                ))}
              </div>
            </>
          ) : null}
          {at === 2 ? (
            <>
              <Title>Tell us about your place</Title>
              <Group legend="What is it?">
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      ['house', 'House'],
                      ['townhouse', 'Townhouse'],
                      ['condo', 'Condo'],
                      ['commercial', 'Business'],
                    ] as const
                  ).map(([v, t]) => (
                    <Choice
                      key={v}
                      on={d.property === v}
                      onPick={() => set({ property: v })}
                      title={t}
                    />
                  ))}
                </div>
              </Group>
              <Group legend="What is the roof made of?">
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      ['metal', 'Metal sheet (yero)'],
                      ['tile', 'Tile'],
                      ['concrete', 'Flat concrete'],
                      ['unknown', 'Not sure'],
                    ] as const
                  ).map(([v, t]) => (
                    <Choice key={v} on={d.roof === v} onPick={() => set({ roof: v })} title={t} />
                  ))}
                </div>
              </Group>
              <Input
                label="City or town"
                list={list}
                autoComplete="address-level2"
                value={d.city}
                onChange={(ev) => set({ city: ev.target.value })}
                error={problem ?? undefined}
              />
              <datalist id={list}>
                {PLACE_NAMES.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </>
          ) : null}
          {at === 3 ? (
            <>
              <Title>What matters most to you?</Title>
              <div className="grid gap-2.5">
                {(
                  [
                    ['save', 'Lower my bill', 'Best price. Turns off during brownouts.'],
                    ['backup', 'Power during brownouts', 'Needs a battery for lights and ref.'],
                    ['both', 'Both', 'Start with panels, add a battery now or later.'],
                  ] as const
                ).map(([v, t, x]) => (
                  <Choice
                    key={v}
                    on={d.goal === v}
                    onPick={() => set({ goal: v })}
                    title={t}
                    text={x}
                  />
                ))}
              </div>
              <Group legend="When would you like it?">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      [1, 'This month'],
                      [3, 'In 3 months'],
                      [null, 'Just looking'],
                    ] as const
                  ).map(([v, t]) => (
                    <Choice
                      key={t}
                      center
                      on={d.months === v}
                      onPick={() => set({ months: v })}
                      title={t}
                    />
                  ))}
                </div>
              </Group>
            </>
          ) : null}
          {at === 4 ? (
            <>
              <Title>Solar could save you about</Title>
              <p>
                <span className="font-display text-[clamp(3.4rem,6.5vw,5.4rem)] leading-none text-good tabular-nums">
                  {peso(e.savings)}
                </span>{' '}
                <span className="text-lg text-muted">a month</span>
              </p>
              <dl className="grid grid-cols-2 gap-x-5 border-b border-line">
                {[
                  ['Size', `${e.panels} panels, ${one(e.kwp)} kWp`],
                  ['Roof space', `${Math.round(e.roofM2)} m²`],
                  ['Likely price', `${peso(e.priceLow)} to ${peso(e.priceHigh)}`],
                  ['Pays back in', `${years(e.yearsLow, e.yearsHigh, ' to ')} years`],
                ].map(([k, v]) => (
                  <div key={k} className="border-t border-line py-2.5">
                    <dt className="text-sm text-muted">{k}</dt>
                    <dd className="font-bold">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="rounded-2xl bg-sun-soft px-4 py-3">
                <strong>Good to know:</strong>{' '}
                {d.goal === 'save'
                  ? 'this price is for panels only, with no battery.'
                  : 'this price has no battery yet. Companies quote one for you.'}
              </p>
              <p className="text-sm text-muted">
                Estimate only, at {assumptions}. A company confirms it on site.
              </p>
            </>
          ) : null}
          {at !== 2 ? <Problem text={problem} /> : null}
          <button type="submit" className={`mt-auto ${bigButton}`}>
            {button}
          </button>
        </form>
      )}
    </WizardShell>
  );
}
