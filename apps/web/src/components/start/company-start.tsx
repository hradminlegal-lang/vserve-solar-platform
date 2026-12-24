'use client';

import { Input } from '@vserve/ui';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState, useTransition } from 'react';
import { InviteForm } from '@/components/company/invite-form';
import mounting from '@/images/mounting.webp';
import { startSaveCompany } from '@/lib/start/actions';
import { uploadDocumentAction } from '@/lib/verification/actions';
import { type DocType, EXPIRING } from '@/lib/verification/rules';
import { AccountStep, CONSENT, type Visitor } from './account-step';
import { PaperPicker } from './paper-picker';
import {
  bigButton,
  Choice,
  Facts,
  Group,
  Problem,
  softButton,
  Title,
  useScreens,
  WizardShell,
} from './wizard-shell';
import { SunnyPhoto } from './sunny-photo';

const SOFT = 'aria-pressed:bg-info-soft';
/** Screens: 0 welcome, 1 what you do, 2 name, 3 account (only when needed), 4 papers, 5 team. */
const WELCOME = 0;
const WHAT = 1;
const NAME = 2;
const ACCOUNT = 3;
const PAPERS = 4;
const TEAM = 5;
const STEP = [0, 1, 2, 2, 3, 4];
const TIPS = [
  'Kumusta! I’m Sunny. I’ll guide you from here.',
  'Your answer decides what you see first. You can change it any time.',
  'Have your DTI or SEC certificate near you. You only need the name and number.',
  'You become the owner of this workspace. You can add people after.',
  'No papers with you? Tap “Do it later”. They are in Settings.',
  'Your engineer needs a PRC REE or RME licence to sign designs.',
];
const CITIES = [
  'Biñan',
  'Cabuyao',
  'Calamba',
  'San Pedro',
  'Santa Rosa',
  'Los Baños',
  'Muntinlupa',
];
const PAPERS_LIST: [DocType, string, string][] = [
  ['dti_sec', 'DTI or SEC registration', 'Needed to get customer requests'],
  ['owner_id', 'Owner’s government ID', 'Needed to get customer requests'],
  ['business_permit', 'Mayor’s or business permit', 'Needed for Verified'],
  ['prc_licence', 'PRC licence, REE or RME', 'Needed for Verified'],
];

export function CompanyStart({ visitor }: { visitor: Visitor }) {
  const router = useRouter();
  const { at, go } = useScreens(WELCOME);
  const [d, setD] = useState({ type: 'installer', first: 'quotes', legalName: '', regNo: '' });
  const [cities, setCities] = useState<string[]>([]);
  const [other, setOther] = useState('');
  const [known, setKnown] = useState(visitor.signedIn && visitor.agreed);
  const [company, setCompany] = useState<{ id: string; slug: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const set = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));

  async function save(): Promise<string | null> {
    const r = await startSaveCompany({
      ...d,
      cities: [...cities, ...other.split(',')].map((c) => c.trim()).filter(Boolean),
      slug: company?.slug ?? null,
    });
    if (!r.ok) return r.message;
    setCompany(r.value);
    return null;
  }
  function next(ev: FormEvent) {
    ev.preventDefault();
    setProblem(null);
    if (at === NAME) {
      if (d.legalName.trim().length < 2) return setProblem('Type your registered business name.');
      if (!known) return go(ACCOUNT);
      return start(async () => {
        const wrong = await save();
        setProblem(wrong);
        if (!wrong) go(PAPERS);
      });
    }
    if (at === TEAM) return router.push(`/w/${company!.slug}`);
    go(at + 1);
  }
  // The workspace exists from the papers screen on. After a refresh, start from its own page.
  const screen = at >= PAPERS && !company ? NAME : at;
  const back = screen === WELCOME ? null : screen === PAPERS ? NAME : screen - 1;

  return (
    <WizardShell
      person="company"
      photo={mounting}
      alt="Installers in harnesses fixing solar rails to a metal frame"
      position="45% 50%"
      tip={TIPS[screen]!}
      screen={screen}
      step={STEP[screen]!}
      label={screen === WELCOME ? '4 steps' : `Step ${STEP[screen]} of 4`}
      onBack={back === null ? null : () => (setProblem(null), go(back))}
    >
      {screen === ACCOUNT ? (
        <AccountStep
          visitor={visitor}
          title="Where do we send your sign-in code?"
          text="You become the owner of this workspace."
          consent={CONSENT}
          onIn={async () => {
            setKnown(true);
            const wrong = await save();
            if (!wrong) go(PAPERS);
            return wrong;
          }}
        />
      ) : screen === PAPERS ? (
        <div className="flex flex-1 flex-col gap-4">
          <Title>Add papers to get customers</Title>
          <p className="text-muted">
            Two papers unlock customer requests. All four are needed for Verified, after VServe
            staff check them.
          </p>
          <div className="flex flex-col gap-3">
            {PAPERS_LIST.map(([type, name, why]) => (
              <Paper key={type} type={type} name={name} why={why} company={company!} />
            ))}
          </div>
          <p className="text-muted">
            Only your company and VServe reviewers see these. An ID never goes to AI.
          </p>
          <div className="mt-auto flex flex-wrap gap-3">
            <button type="button" className={`flex-1 ${bigButton}`} onClick={() => go(TEAM)}>
              Next
            </button>
            <button type="button" className={softButton} onClick={() => go(TEAM)}>
              Do it later
            </button>
          </div>
        </div>
      ) : screen === TEAM ? (
        <div className="flex flex-1 flex-col gap-4">
          <Title>Who works with you?</Title>
          <p className="text-muted">
            Invite people now or later. Each role sees only what it needs. We make a link, and you
            send it to them.
          </p>
          <InviteForm companyId={company!.id} slug={company!.slug} />
          <button
            type="button"
            className={`mt-auto ${bigButton}`}
            onClick={() => router.push(`/w/${company!.slug}`)}
          >
            Open my workspace
          </button>
        </div>
      ) : (
        <form onSubmit={next} noValidate className="flex flex-1 flex-col gap-4">
          {screen === WELCOME ? (
            <>
              <Title>Welcome! Let’s set up your workspace</Title>
              <p className="text-lg text-muted">
                Four short steps. You can start quoting today and add your papers later.
              </p>
              <Facts
                items={[
                  [
                    'Useful on day one',
                    'Leads, roof designs and quotes work before you are verified.',
                  ],
                  ['Free customer requests to start', 'When you reach Registered business level.'],
                  [
                    'Your prices stay private',
                    'Other companies never see your leads, costs or margins.',
                  ],
                ]}
              />
            </>
          ) : null}
          {screen === WHAT ? (
            <>
              <Title>What does your company do?</Title>
              <div className="grid gap-2.5">
                {(
                  [
                    ['installer', 'We install solar', 'Homes and small businesses'],
                    ['epc', 'We build bigger projects', 'EPC contractor'],
                    ['distributor', 'We sell parts', 'Distributor or supplier'],
                  ] as const
                ).map(([v, t, x]) => (
                  <Choice
                    key={v}
                    soft={SOFT}
                    on={d.type === v}
                    onPick={() => set({ type: v })}
                    title={t}
                    text={x}
                  />
                ))}
              </div>
              <Group legend="What do you want help with first?">
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      ['customers', 'Get more customers'],
                      ['quotes', 'Quote faster'],
                      ['projects', 'Manage my projects'],
                      ['parts', 'Sell or buy parts'],
                    ] as const
                  ).map(([v, t]) => (
                    <Choice
                      key={v}
                      soft={SOFT}
                      on={d.first === v}
                      onPick={() => set({ first: v })}
                      title={t}
                    />
                  ))}
                </div>
              </Group>
            </>
          ) : null}
          {screen === NAME ? (
            <>
              <Title>Name your company</Title>
              <SunnyPhoto
                kind="certificate"
                title="Scan my DTI or SEC certificate"
                className="border-navy-muted bg-info-soft"
                onRead={(v) => {
                  if (!v.legalName && !v.regNo)
                    return 'We could not read it. Type the name and number below.';
                  set({ legalName: v.legalName ?? d.legalName, regNo: v.regNo ?? d.regNo });
                  return 'Filled in below. Check it against your paper.';
                }}
              />
              <Input
                label="Registered business name"
                help="As on your DTI or SEC certificate."
                autoComplete="organization"
                value={d.legalName}
                onChange={(e) => set({ legalName: e.target.value })}
              />
              <Input
                label="DTI or SEC number (you can add it later)"
                value={d.regNo}
                onChange={(e) => set({ regNo: e.target.value })}
              />
              <Group legend="Cities you serve">
                <div className="flex flex-wrap gap-2">
                  {CITIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={cities.includes(c)}
                      onClick={() =>
                        setCities((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))
                      }
                      className="min-h-12 rounded-full border-2 border-line bg-surface px-4 font-bold aria-pressed:border-navy-muted aria-pressed:bg-info-soft"
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </Group>
              <Input
                label="Other cities, with commas between"
                value={other}
                onChange={(e) => setOther(e.target.value)}
              />
            </>
          ) : null}
          <Problem text={problem} />
          <button type="submit" disabled={busy} aria-busy={busy} className={`mt-auto ${bigButton}`}>
            {busy ? 'Saving…' : screen === WELCOME ? 'Start' : 'Next'}
          </button>
        </form>
      )}
    </WizardShell>
  );
}

/** One paper: pick a file, say how long it is valid when it expires, and it uploads. */
function Paper({
  type,
  name,
  why,
  company,
}: {
  type: DocType;
  name: string;
  why: string;
  company: { id: string; slug: string };
}) {
  const [file, setFile] = useState<File | null>(null);
  const [until, setUntil] = useState('');
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const asks = EXPIRING.has(type);

  function send(f: File, expiresAt: string) {
    const form = new FormData();
    form.set('companyId', company.id);
    form.set('slug', company.slug);
    form.set('docType', type);
    form.set('expiresAt', expiresAt);
    form.set('file', f);
    start(async () => {
      const r = await uploadDocumentAction({ status: 'idle' }, form);
      setProblem(r.status === 'ok' ? null : (r.message ?? 'Could not upload. Try again.'));
      if (r.status === 'ok') {
        setDone(true);
        setFile(null);
      }
    });
  }
  return (
    <div className="flex flex-col gap-2">
      <PaperPicker
        title={name}
        text={why}
        file={null}
        saved={done}
        soft={done ? 'bg-good-soft' : 'bg-surface'}
        onPick={(f) => {
          setDone(false);
          setProblem(null);
          setFile(f);
          if (!asks) send(f, '');
        }}
      />
      {file && asks ? (
        <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-info-soft p-4">
          <div className="min-w-44 flex-1">
            <Input
              label="Valid until"
              type="date"
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          </div>
          <button
            type="button"
            disabled={busy}
            className={softButton}
            onClick={() => send(file, until)}
          >
            {busy ? 'Uploading…' : 'Upload'}
          </button>
        </div>
      ) : null}
      <Problem text={problem} />
      <p role="status" className={busy || done ? 'text-sm' : 'sr-only'}>
        {busy ? 'Uploading…' : done ? 'VServe checks it, usually within 2 working days.' : ''}
      </p>
    </div>
  );
}
