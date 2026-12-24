'use client';

import { formatCentavos, Input, Select } from '@vserve/ui';
import Link from 'next/link';
import { type FormEvent, useId, useState, useTransition } from 'react';
import electrician from '@/images/electrician.webp';
import { technicianAction } from '@/lib/services/actions';
import { kwpTierText } from '@/lib/services/format';
import { PLACE_NAMES, placePoint } from '@/lib/start/places';
import { AccountStep, CONSENT, type Visitor } from './account-step';
import { PaperPicker } from './paper-picker';
import {
  bigButton,
  Choice,
  Facts,
  Problem,
  softButton,
  Title,
  useScreens,
  WizardShell,
} from './wizard-shell';

const SOFT = 'aria-pressed:bg-good-soft';
/** Screens: 0 welcome, 1 who, 2 account (only when needed), 3 licence, 4 ID, 5 area, 6 sent. */
const WELCOME = 0;
const WHO = 1;
const ACCOUNT = 2;
const LICENCE = 3;
const ID = 4;
const AREA = 5;
const SENT = 6;
const STEP = [0, 1, 1, 2, 3, 4, 4];
const TIPS = [
  'Kumusta! I’m Sunny. I’ll guide you from here.',
  'Have a registered company? Pick “My company” and share one account.',
  'We use your email to sign you in. There is no password.',
  'Put the licence on a flat table near a window for a clear photo.',
  'Only VServe staff see your ID. It never goes to customers or to AI.',
  'You only see jobs inside your circle, so less time on the road.',
  'Galing! You’re done. We tell you if anything is missing.',
];

export interface TechnicianDraft {
  kind: 'individual' | 'company';
  companyId: string;
  name: string;
  phone: string;
  licenceType: string;
  licenceNo: string;
  licenceExpiry: string;
  city: string;
  lat: string;
  lng: string;
}

export function TechnicianStart({
  visitor,
  initial,
  companies,
  tiers,
  hasId,
  hasLicence,
  sent,
}: {
  visitor: Visitor;
  initial: TechnicianDraft;
  companies: { id: string; name: string }[];
  tiers: { maxKwp: number; techCentavos: number }[];
  hasId: boolean;
  hasLicence: boolean;
  sent: boolean;
}) {
  const list = useId();
  const { at, go } = useScreens(sent ? SENT : WELCOME);
  const [d, setD] = useState(initial);
  const [known, setKnown] = useState(visitor.signedIn && visitor.agreed);
  const [licence, setLicence] = useState<File | null>(null);
  const [idPhoto, setIdPhoto] = useState<File | null>(null);
  const [onFile, setOnFile] = useState({ id: hasId, licence: hasLicence });
  const [gps, setGps] = useState(false);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, start] = useTransition();
  /** False when the spot must come from the middle of the typed city. */
  const exact = gps || (Boolean(initial.lat) && d.city === initial.city);
  const set = (p: Partial<TechnicianDraft>) => setD((x) => ({ ...x, ...p }));

  /** Saves what we have so far; `submit` also sends it for review. */
  async function save(draft: TechnicianDraft, submit: boolean): Promise<string | null> {
    const f = new FormData();
    for (const [k, v] of Object.entries(draft)) f.set(k, v);
    f.set('intent', submit ? 'submit' : 'save');
    if (licence) f.set('licenceDoc', licence);
    if (idPhoto) f.set('idDoc', idPhoto);
    const r = await technicianAction({ status: 'idle' }, f);
    if (r.status !== 'ok') return r.message ?? 'Could not save. Please try again.';
    // Uploaded once is enough.
    setOnFile((x) => ({ id: x.id || Boolean(idPhoto), licence: x.licence || Boolean(licence) }));
    setLicence(null);
    setIdPhoto(null);
    return null;
  }

  function check(): string | null {
    if (at === WHO) {
      if (d.kind === 'company' && !companies.length)
        return 'Register your company first, then come back here.';
      if (d.name.trim().length < 2) return 'Type the name customers will see.';
      if (!/^(\+?63|0)?9\d{9}$/.test(d.phone.replace(/[\s()-]/g, '')))
        return 'Type a mobile number like 0917 123 4567.';
    }
    if (at === LICENCE) {
      if (!d.licenceNo.trim()) return 'Type the licence or certificate number.';
      if (!d.licenceExpiry) return 'Choose the date it is valid until.';
      if (d.licenceExpiry < new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }))
        return 'This licence has expired. Use a valid one.';
      if (!licence && !onFile.licence) return 'Add a photo of the licence.';
    }
    if (at === ID && d.kind === 'individual' && !idPhoto && !onFile.id)
      return 'Add a photo of your ID.';
    if (at === AREA && d.city.trim().length < 2) return 'Type your city or town.';
    return null;
  }

  function next(ev: FormEvent) {
    ev.preventDefault();
    const p = check();
    setProblem(p);
    if (p) return;
    if (at === WELCOME) return go(WHO);
    if (at === WHO && !known) return go(ACCOUNT);
    let draft = d;
    if (at === AREA && !exact) {
      const point = placePoint(d.city);
      if (!point)
        return setProblem(
          'We don’t have that town yet. Tap “Use where I am now”, or type the nearest city.',
        );
      draft = { ...d, lat: String(point.lat), lng: String(point.lng) };
    }
    start(async () => {
      const wrong = await save(draft, at === AREA);
      setProblem(wrong);
      if (!wrong) go(at === WHO ? LICENCE : at + 1);
    });
  }
  function locate() {
    if (!('geolocation' in navigator)) return setNote('This browser cannot share its location.');
    setNote('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        set({ lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) });
        setGps(true);
        setProblem(null);
        setNote('Your exact spot is set.');
      },
      () => setNote('We could not get your location. Allow it and try again, or type your city.'),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }
  const back = at === WELCOME || at === SENT ? null : at === LICENCE ? WHO : at - 1;

  return (
    <WizardShell
      person="technician"
      photo={electrician}
      alt="Technician working on an electrical panel"
      position="55% 40%"
      tip={TIPS[at]!}
      screen={at}
      step={STEP[at]!}
      label={at === WELCOME ? '4 steps' : at === SENT ? 'Done' : `Step ${STEP[at]} of 4`}
      onBack={back === null ? null : () => (setProblem(null), go(back))}
    >
      {at === ACCOUNT ? (
        <AccountStep
          visitor={visitor}
          title="Where do we send your sign-in code?"
          text="We save as you go, so you can finish later."
          consent={CONSENT}
          onIn={async () => {
            setKnown(true);
            const wrong = await save(d, false);
            if (!wrong) go(LICENCE);
            return wrong;
          }}
        />
      ) : (
        <form onSubmit={next} noValidate className="flex flex-1 flex-col gap-4">
          {at === WELCOME ? (
            <>
              <Title>Welcome! Get paid solar jobs near you</Title>
              {tiers.length ? (
                <section aria-labelledby="pay" className="rounded-2xl bg-good-soft px-5 py-4">
                  <h2 id="pay" className="pb-1 font-display text-2xl">
                    What you earn for panel cleaning
                  </h2>
                  <dl>
                    {tiers.map((t, i) => (
                      <div
                        key={t.maxKwp}
                        className="flex items-baseline justify-between gap-4 border-t border-line py-2"
                      >
                        <dt>{kwpTierText(tiers, i)}</dt>
                        <dd className="font-display text-2xl tabular-nums">
                          {formatCentavos(t.techCentavos)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : null}
              <Facts
                items={[
                  ['Have your licence with you', 'TESDA certificate or PRC licence, and one ID.'],
                  ['The customer pays first', 'You are paid after they approve the work.'],
                  ['You name the price for other work', 'Repairs, inspections and crew days.'],
                ]}
              />
            </>
          ) : null}
          {at === WHO ? (
            <>
              <Title>Who will do the work?</Title>
              <div className="grid grid-cols-2 gap-2.5">
                <Choice
                  soft={SOFT}
                  on={d.kind === 'individual'}
                  onPick={() => set({ kind: 'individual' })}
                  title="Myself"
                />
                <Choice
                  soft={SOFT}
                  on={d.kind === 'company'}
                  onPick={() =>
                    set({ kind: 'company', companyId: d.companyId || (companies[0]?.id ?? '') })
                  }
                  title="My company"
                />
              </div>
              {d.kind === 'company' && !companies.length ? (
                <p className="rounded-2xl bg-info-soft px-4 py-3">
                  Your company needs a workspace here first. It takes 4 short steps.{' '}
                  <Link href="/start/company" className="font-bold underline underline-offset-4">
                    Register my company
                  </Link>
                </p>
              ) : null}
              {d.kind === 'company' && companies.length > 1 ? (
                <Select
                  label="Which company?"
                  value={d.companyId}
                  onChange={(e) => set({ companyId: e.target.value })}
                  options={companies.map((c) => ({ value: c.id, label: c.name }))}
                />
              ) : null}
              <Input
                label="Name customers see"
                autoComplete="name"
                value={d.name}
                onChange={(e) => set({ name: e.target.value })}
              />
              <Input
                label="Mobile number"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                help="Customers see this only after you accept their job."
                value={d.phone}
                onChange={(e) => set({ phone: e.target.value })}
              />
            </>
          ) : null}
          {at === LICENCE ? (
            <>
              <Title>Show us your licence</Title>
              <PaperPicker
                title="Photo of the licence"
                text="Take a photo, or choose one you have. PDF works too."
                file={licence}
                saved={onFile.licence}
                onPick={setLicence}
                soft="bg-good-soft"
              />
              <Select
                label="Licence type"
                value={d.licenceType}
                onChange={(e) => set({ licenceType: e.target.value })}
                options={[
                  { value: 'TESDA', label: 'TESDA certificate, PV installation' },
                  { value: 'PRC RME', label: 'PRC Registered Master Electrician' },
                  { value: 'PRC REE', label: 'PRC Registered Electrical Engineer' },
                ]}
              />
              <Input
                label="Licence or certificate number"
                value={d.licenceNo}
                onChange={(e) => set({ licenceNo: e.target.value })}
              />
              <Input
                label="Valid until"
                type="date"
                value={d.licenceExpiry}
                onChange={(e) => set({ licenceExpiry: e.target.value })}
              />
            </>
          ) : null}
          {at === ID ? (
            <>
              <Title>{d.kind === 'company' ? 'No ID needed here' : 'One government ID'}</Title>
              {d.kind === 'company' ? (
                <p className="text-lg">
                  Your company’s own papers cover this. You can add them in your workspace.
                </p>
              ) : (
                <>
                  <PaperPicker
                    title="Photo of your ID"
                    text="One that shows your full name and photo."
                    file={idPhoto}
                    saved={onFile.id}
                    onPick={setIdPhoto}
                    soft="bg-good-soft"
                  />
                  <p className="rounded-2xl border border-line px-4 py-3">
                    <strong>Who can see your ID?</strong>
                    <br />
                    Only the VServe staff who check applications. It never goes to customers, and it
                    never goes to AI.
                  </p>
                  <div>
                    <p className="font-bold">For a quick approval</p>
                    <ul className="list-disc pl-6">
                      <li>All four corners in the photo</li>
                      <li>No glare on the name or number</li>
                      <li>Same name as your licence</li>
                    </ul>
                  </div>
                </>
              )}
            </>
          ) : null}
          {at === AREA ? (
            <>
              <Title>Where do you work from?</Title>
              <Input
                label="Base city or town"
                list={list}
                autoComplete="address-level2"
                value={d.city}
                onChange={(e) => set({ city: e.target.value })}
              />
              <datalist id={list}>
                {PLACE_NAMES.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
              <AreaPicture />
              <button type="button" onClick={locate} className={softButton}>
                Use where I am now
              </button>
              <p role="status" className={note ? 'font-bold' : 'sr-only'}>
                {note}
              </p>
              <p className="text-muted">
                {exact
                  ? 'Your circle starts from your exact spot.'
                  : 'Without your exact spot, your circle starts from the middle of the city.'}{' '}
                If no one takes a job in 12 hours, it opens to technicians up to 40 km away.
              </p>
            </>
          ) : null}
          {at === SENT ? (
            <>
              <Title>Sent! We’re checking your papers</Title>
              <p className="text-lg text-muted">
                VServe checks applications within 2 working days. While you wait:
              </p>
              <Facts
                items={[
                  ['Try the calculators', 'Battery size, appliance load and more.'],
                  ['Look at the shop', 'Panels, inverters and parts.'],
                  ['Come back to your jobs page', 'It opens as soon as you are approved.'],
                ]}
              />
              <Link href="/me" className={`mt-auto ${bigButton}`}>
                Open my dashboard
              </Link>
            </>
          ) : null}
          <Problem text={problem} />
          {at === SENT ? null : (
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className={`mt-auto ${bigButton}`}
            >
              {busy
                ? 'Saving…'
                : at === WELCOME
                  ? 'Start'
                  : at === AREA
                    ? 'Send for review'
                    : 'Next'}
            </button>
          )}
        </form>
      )}
    </WizardShell>
  );
}

/** Not a real map: shows what "20 km around you" means. */
function AreaPicture() {
  return (
    <svg
      viewBox="0 0 520 240"
      role="img"
      aria-label="A 20 kilometre circle around your base"
      className="block h-auto w-full rounded-2xl"
    >
      <rect width="520" height="240" fill="#e8efe6" />
      <path d="M0 180c60-30 110 10 170 0s90-60 150-50 90 60 200 30v80H0z" fill="#c9dff0" />
      <path
        d="M0 50l140 40 110-30 120 60 150-40M250 0l-10 60 40 80-20 100M90 0l50 90-30 150M400 0l-30 110 40 130"
        fill="none"
        stroke="#fff"
        strokeWidth="9"
      />
      <circle
        cx="250"
        cy="118"
        r="104"
        fill="#f7a11a"
        fillOpacity="0.22"
        stroke="#f7a11a"
        strokeWidth="3"
      />
      <path d="M250 132c-14-18-20-26-20-36a20 20 0 0 1 40 0c0 10-6 18-20 36z" fill="#0f2a43" />
      <circle cx="250" cy="95" r="7" fill="#fff" />
      <text x="250" y="166" textAnchor="middle" fontSize="21" fontWeight="700" fill="#13202d">
        20 km
      </text>
    </svg>
  );
}
