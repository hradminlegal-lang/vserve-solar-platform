'use client';

import { Button, Card, KeyValue, NumberInput, Select, WarningBanner } from '@vserve/ui';
import { useRouter } from 'next/navigation';
import { useActionState, useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { LocationFields } from '@/components/services/location-fields';
import { SubmitButton } from '@/components/submit-button';
import { manualRoofAction, roofCheckAction, useRoofCheckAction } from '@/lib/roof/actions';
import { FACINGS, SLOPES } from '@/lib/roof/manual';
import { coverage, type RoofState, type RoofView } from '@/lib/roof/types';
import { type Pin, RoofMap } from './roof-map';

const DRAFT = 'vs-roof-check';
const NONE: [number, number][][] = [];
const kwh = (n: number) => `${n.toLocaleString('en-PH')} kWh`;

/** Remembers the pin and usage while the customer signs in. This tab only. */
function saveDraft(pin: Pin | null, usage: string) {
  try {
    sessionStorage.setItem(DRAFT, JSON.stringify({ pin, usage }));
  } catch {
    // Private mode: they set the pin again.
  }
}

export function RoofCheck({ mapsKey }: { mapsKey: string | null }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [pin, setPin] = useState<Pin | null>(null);
  const [usage, setUsage] = useState('');
  const [noMap, setNoMap] = useState(!mapsKey);
  const [state, setState] = useState<RoofState>({ status: 'idle' });
  const [manual, setManual] = useState(false);
  const [pending, start] = useTransition();
  const result = useRef<HTMLDivElement>(null);
  const checked = useRef<Pin | null>(null);

  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null');
      if (d?.pin) setPin(d.pin);
      if (typeof d?.usage === 'string') setUsage(d.usage);
      sessionStorage.removeItem(DRAFT);
    } catch {
      // No draft.
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (state.status === 'ok') result.current?.focus();
    if (state.status === 'not_found' || state.status === 'error') setManual(true);
  }, [state]);

  const onPin = useCallback((p: Pin) => {
    setPin(p);
    const c = checked.current;
    // A moved pin is another roof: the old answer goes away.
    if (c && Math.hypot(c.lat - p.lat, c.lng - p.lng) > 3e-5) {
      checked.current = null;
      setState({ status: 'idle' });
    }
  }, []);
  const onFail = useCallback(() => setNoMap(true), []);

  function run(action: typeof roofCheckAction, f: FormData) {
    if (!noMap && pin) {
      f.set('lat', String(pin.lat));
      f.set('lng', String(pin.lng));
    }
    const at = { lat: Number(f.get('lat')), lng: Number(f.get('lng')) };
    start(async () => {
      const next = await action(state, f);
      if (next.status === 'signin') {
        saveDraft(at.lat ? at : null, usage);
        router.push('/sign-in?next=/roof-check');
        return;
      }
      checked.current = next.status === 'ok' && !noMap ? at : null;
      setState(next);
    });
  }
  const view = state.status === 'ok' ? state.view : null;
  if (!ready) return <p role="status">Loading…</p>;

  return (
    <div className="flex flex-col gap-4">
      <form
        id="roof-form"
        aria-label="Roof check"
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(roofCheckAction, new FormData(e.currentTarget));
        }}
      >
        {noMap ? (
          <>
            <WarningBanner title="The map is not available">
              Stand at your house and use your location, or type in the pin.
            </WarningBanner>
            <LocationFields
              lat={pin ? String(pin.lat) : ''}
              lng={pin ? String(pin.lng) : ''}
              help="The pin must be on your roof."
            />
          </>
        ) : (
          <RoofMap
            apiKey={mapsKey!}
            pin={pin}
            outlines={view?.source === 'solar_api' ? view.outlines : NONE}
            onPin={onPin}
            onFail={onFail}
          />
        )}
        <NumberInput
          label="Average monthly use (optional)"
          unit="kWh"
          min="1"
          step="any"
          help="On your electric bill, as “kWh used”."
          value={usage}
          onChange={(e) => setUsage(e.target.value)}
        />
        {view ? null : (
          <Button type="submit" disabled={pending || (!noMap && !pin)}>
            {pending ? 'Checking your roof…' : 'Check my roof'}
          </Button>
        )}
        {!view && !pending ? (
          <p className="text-sm text-muted">
            Free. You need to sign in to check a roof by satellite.
          </p>
        ) : null}
      </form>

      <div
        ref={result}
        tabIndex={-1}
        className="flex flex-col gap-4 outline-none"
        aria-live="polite"
      >
        {state.status === 'error' ? <WarningBanner tone="bad" title={state.message} /> : null}
        {state.status === 'not_found' ? (
          <WarningBanner title="No satellite roof data here">{state.message}</WarningBanner>
        ) : null}
        {view ? (
          <Result
            view={view}
            monthlyKwh={Number(usage) || null}
            onAgain={() => {
              checked.current = null;
              setState({ status: 'idle' });
            }}
            onSignIn={() => {
              const f = new FormData(document.querySelector<HTMLFormElement>('#roof-form')!);
              saveDraft(pin ?? { lat: Number(f.get('lat')), lng: Number(f.get('lng')) }, usage);
              router.push('/sign-in?next=/roof-check');
            }}
          />
        ) : null}
      </div>

      {view ? null : manual ? (
        <Card>
          <form
            aria-label="Roof size"
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const p = new FormData(document.querySelector<HTMLFormElement>('#roof-form')!);
              for (const k of ['lat', 'lng']) if (p.get(k)) f.set(k, String(p.get(k)));
              run(manualRoofAction, f);
            }}
          >
            <h2 className="font-bold">Type in your roof size</h2>
            <p className="text-sm text-muted">
              Use the side of the roof that gets the most sun. Measure along the ground, or count
              your steps: one long step is about 0.75 m. Please don’t climb the roof.
            </p>
            <NumberInput
              name="lengthM"
              label="Length along the gutter"
              unit="m"
              step="any"
              required
            />
            <NumberInput
              name="widthM"
              label="Width from the gutter to the top"
              unit="m"
              step="any"
              required
            />
            <Select
              name="slope"
              label="Roof slope"
              defaultValue="gentle"
              options={SLOPES.map((s) => ({ value: s.value, label: s.label }))}
            />
            <Select
              name="facing"
              label="That side faces"
              options={FACINGS.map((s) => ({ value: s.value, label: s.label }))}
            />
            <Button type="submit" variant="secondary" disabled={pending}>
              {pending ? 'Working it out…' : 'Estimate from this size'}
            </Button>
          </form>
        </Card>
      ) : (
        <button
          type="button"
          className="min-h-12 self-start underline underline-offset-4"
          onClick={() => setManual(true)}
        >
          Type in my roof size instead
        </button>
      )}
    </div>
  );
}

function Result({
  view: v,
  monthlyKwh,
  onAgain,
  onSignIn,
}: {
  view: RoofView;
  monthlyKwh: number | null;
  onAgain: () => void;
  onSignIn: () => void;
}) {
  const [saved, use] = useActionState(useRoofCheckAction, { status: 'idle' } as RoofState);
  const pct = coverage(v.annualKwh, monthlyKwh);
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-display text-xl font-extrabold">
        Fits about {v.panels} {v.panels === 1 ? 'panel' : 'panels'} · {v.kwp.toFixed(1)} kWp
      </h2>
      {pct !== null ? (
        <p className="font-bold">
          {pct >= 100
            ? 'A full roof can make all the power you use in a year. A smaller system may be enough.'
            : `A full roof covers about ${pct}% of the power you use in a year.`}
        </p>
      ) : (
        <p>Add your monthly use above to see how much of it solar can cover.</p>
      )}
      <KeyValue
        items={[
          { label: 'Best roof side', value: v.bestSide },
          { label: 'Makes per year', value: `About ${kwh(v.annualKwh)}` },
          ...(monthlyKwh
            ? [{ label: 'You use per year', value: kwh(Math.round(monthlyKwh * 12)) }]
            : []),
        ]}
      />
      {v.oldPhotoYear ? (
        <WarningBanner title={`This photo is from ${v.oldPhotoYear}`}>
          If your house or roof changed after that, tap “Check another roof” and type in your roof
          size instead.
        </WarningBanner>
      ) : null}
      <p className="text-sm text-muted">
        Roof data: {v.sourceLine}. {v.assumption}
        {v.source === 'solar_api' ? ' Source: Includes solar data from Google.' : ''}
      </p>
      <p className="text-sm text-muted">
        Design estimate. Final design verified on site and signed by a licensed engineer.
      </p>
      {saved.status === 'error' ? <WarningBanner tone="bad" title={saved.message} /> : null}
      {v.id ? (
        <form action={use}>
          <input type="hidden" name="id" value={v.id} />
          <SubmitButton>Get proposals from up to 3 companies</SubmitButton>
        </form>
      ) : (
        <Button onClick={onSignIn}>Sign in to get proposals</Button>
      )}
      <Button variant="secondary" onClick={onAgain}>
        Check another roof
      </Button>
      {v.left !== null ? (
        <p className="text-sm text-muted">{v.left} satellite checks left today.</p>
      ) : null}
    </Card>
  );
}
