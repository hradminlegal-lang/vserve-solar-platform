'use client';

import { financialModel, loanCompare } from '@vserve/calc';
import { Button, Input } from '@vserve/ui';
import { useEffect, useRef, useState } from 'react';
import { acceptProposalAction, trackProposalAction } from '@/lib/quotes/actions';
import { acceptRequestProposalAction } from '@/lib/requests/actions';
import { dateManila, peso } from '@/lib/quotes/format';
import type { LenderOfferRow } from '@/lib/quotes/lenders';
import type { ProposalSnapshot } from '@/lib/quotes/snapshot';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const n0 = (v: number) => Math.round(v).toLocaleString('en-PH');
const php = (v: number) => `₱${n0(v)}`;
const LEVEL: Record<string, string> = {
  unverified: 'Not yet verified by VServe Solar',
  basic: 'Basic: identity and business registration checked',
  verified: 'Verified: permits and PRC licence checked',
  pro: 'Pro: verified, with insurance',
};

/** Records opening, the sections read and time on the page (for the company's follow-up). */
function useTracking(token: string | null) {
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (!token) return;
    void trackProposalAction(token, 'opened');
    const start = Date.now();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const s = (e.target as HTMLElement).dataset.section!;
          if (e.isIntersecting && !seen.current.has(s)) {
            seen.current.add(s);
            void trackProposalAction(token, 'section', s);
          }
        }
      },
      { threshold: 0.4 },
    );
    document.querySelectorAll('[data-section]').forEach((el) => io.observe(el));
    let sent = 0;
    const flush = () => {
      const secs = Math.round((Date.now() - start) / 1000) - sent;
      if (secs >= 5) {
        sent += secs;
        void trackProposalAction(token, 'time', undefined, secs);
      }
    };
    const onHide = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onHide);
      flush();
    };
  }, [token]);
}

function EnergyChart({ e }: { e: NonNullable<ProposalSnapshot['options'][number]['energy']> }) {
  const max = Math.max(1, ...e.monthlyKwh, ...(e.usageMonthlyKwh ?? []));
  const W = 320;
  const H = 140;
  const bw = W / 12;
  const y = (v: number) => H - (v / max) * (H - 10);
  return (
    <figure className="flex flex-col gap-1">
      <svg
        viewBox={`0 0 ${W} ${H + 16}`}
        className="w-full max-w-xl"
        role="img"
        aria-label="Monthly solar production and your use, in kWh. The numbers are in the table below."
      >
        {e.monthlyKwh.map((v, m) => (
          <rect
            key={m}
            x={m * bw + 3}
            y={y(v)}
            width={bw - 6}
            height={H - y(v)}
            className="fill-navy"
          />
        ))}
        {e.usageMonthlyKwh ? (
          <polyline
            points={e.usageMonthlyKwh.map((v, m) => `${m * bw + bw / 2},${y(v)}`).join(' ')}
            fill="none"
            className="stroke-sun"
            strokeWidth={3}
            strokeDasharray="6 3"
          />
        ) : null}
        {MONTHS.map((m, i) => (
          <text
            key={m}
            x={i * bw + bw / 2}
            y={H + 12}
            textAnchor="middle"
            className="fill-muted text-[9px]"
          >
            {m[0]}
          </text>
        ))}
      </svg>
      <figcaption className="text-xs">
        Bars: solar production. {e.usageMonthlyKwh ? 'Dashed line: your use.' : ''}
      </figcaption>
    </figure>
  );
}

export function ProposalView({
  token,
  snapshot: s,
  status,
  expiresAt,
  accepted,
  offers,
  requestProposalId,
}: {
  token: string | null;
  /** Set for a signed-in customer's own request: accepting needs no link or PIN. */
  requestProposalId?: string;
  snapshot: ProposalSnapshot;
  status: 'sent' | 'accepted' | 'withdrawn' | 'expired';
  expiresAt: string;
  accepted: { option: number; name: string; at: string } | null;
  offers: LenderOfferRow[];
}) {
  useTracking(token);
  const [pos, setPos] = useState(accepted?.option ?? s.options[0]!.position);
  const o = s.options.find((x) => x.position === pos) ?? s.options[0]!;
  const [esc, setEsc] = useState(o.savings?.escalationPct ?? 0);
  const [name, setName] = useState('');
  const [terms, setTerms] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState(accepted);
  const [busy, setBusy] = useState(false);

  const sv = o.savings;
  const model = sv
    ? financialModel({
        systemCostPhp: o.totalCentavos / 100,
        year1Kwh: sv.year1Kwh,
        degradationPct: sv.degradationPct,
        ratePhpPerKwh: sv.ratePhpPerKwh,
        exportCreditPhpPerKwh: sv.exportCreditPhpPerKwh,
        escalationPct: esc,
        selfUsePct: sv.selfUsePct,
        omPhpPerYear: sv.omPhpPerYear,
        inflationPct: sv.inflationPct,
        inverterReplaceYear: sv.inverterReplaceYear,
        inverterReplaceCostPhp: sv.inverterReplacePhp,
        years: sv.years,
        discountPct: sv.discountPct,
      })
    : null;
  const loans = sv
    ? loanCompare(
        o.totalCentavos / 100,
        (model?.year1SavingsPhp ?? 0) / 12,
        offers.flatMap((f) =>
          f.termYears.map((t) => ({
            lender: `${f.lender}, ${f.productName}, ${t} years`,
            annualRatePct: f.annualRatePct,
            termYears: t,
            minDownPct: f.minDownPct,
            feesPct: f.feesPct,
            minLoanPhp: f.minLoanCentavos / 100,
            maxLoanPhp: f.maxLoanCentavos / 100,
          })),
        ),
      ).filter((l) => l.eligible)
    : [];
  const open = status === 'sent' && !done;

  const accept = async () => {
    setBusy(true);
    setMsg(null);
    const r = await (
      requestProposalId
        ? acceptRequestProposalAction(requestProposalId, pos, name, terms)
        : acceptProposalAction(token ?? '', pos, name, terms)
    ).catch(() => ({
      ok: false as const,
      message: 'No connection.',
    }));
    setBusy(false);
    if (r.ok) setDone({ option: pos, name: name.trim(), at: new Date().toISOString() });
    else setMsg(r.message);
  };

  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-6 print:max-w-none print:gap-4 print:text-sm">
      <section data-section="cover" className="flex flex-col gap-2">
        <p className="text-sm font-bold uppercase tracking-wide text-muted">{s.company.name}</p>
        <h1 className="font-display text-3xl font-extrabold">
          Solar proposal for {s.customer.name}
        </h1>
        <p>
          {s.customer.place ? `${s.customer.place} · ` : ''}Issued {dateManila(s.issuedOn)} · valid
          until {dateManila(s.validUntil)}
        </p>
        {status === 'expired' ? (
          <p className="font-bold text-bad">
            This proposal has expired. Ask {s.company.name} for a new one.
          </p>
        ) : null}
        {status === 'withdrawn' ? (
          <p className="font-bold text-bad">
            {s.company.name} sent a newer version of this proposal. Use the newest link.
          </p>
        ) : null}
        {s.options.length > 1 ? (
          <div className="flex flex-wrap gap-2 print:hidden" role="radiogroup" aria-label="Package">
            {s.options.map((x) => (
              <Button
                key={x.position}
                role="radio"
                aria-checked={x.position === pos}
                variant={x.position === pos ? 'primary' : 'secondary'}
                onClick={() => setPos(x.position)}
              >
                {x.name}
              </Button>
            ))}
          </div>
        ) : null}
        <Button variant="ghost" className="self-start print:hidden" onClick={() => window.print()}>
          Print or save as PDF
        </Button>
      </section>

      <section data-section="roof" aria-labelledby="roof" className="flex flex-col gap-2">
        <h2 id="roof" className="text-xl font-bold">
          Your roof
        </h2>
        <p>
          {o.panelCount} panels, {o.kwp.toFixed(2)} kWp ({o.systemLabel})
        </p>
        {o.layoutSvg ? (
          // eslint-disable-next-line @next/next/no-img-element -- generated SVG drawing
          <img
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(o.layoutSvg)}`}
            alt={`Roof layout with ${o.panelCount} numbered panels`}
            className="w-full rounded-[10px] border border-line bg-white"
          />
        ) : null}
      </section>

      <section data-section="energy" aria-labelledby="energy" className="flex flex-col gap-2">
        <h2 id="energy" className="text-xl font-bold">
          Your energy
        </h2>
        {o.energy ? (
          <>
            <p>
              About <strong>{n0(o.energy.annualKwh)} kWh a year</strong>
              {o.energy.coveragePct !== null
                ? `, about ${Math.round(o.energy.coveragePct)}% of what you use`
                : ''}
              {o.energy.selfUsePct !== null
                ? `. About ${Math.round(o.energy.selfUsePct)}% is used in your home during the day.`
                : '.'}
            </p>
            <EnergyChart e={o.energy} />
            <table className="w-full text-xs">
              <caption className="sr-only">Monthly kWh</caption>
              <thead>
                <tr>
                  <th scope="col" className="text-left">
                    kWh
                  </th>
                  {MONTHS.map((m) => (
                    <th key={m} scope="col" className="text-right">
                      {m}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" className="text-left font-normal">
                    Solar
                  </th>
                  {o.energy.monthlyKwh.map((v, i) => (
                    <td key={i} className="text-right tabular-nums">
                      {n0(v)}
                    </td>
                  ))}
                </tr>
                {o.energy.usageMonthlyKwh ? (
                  <tr>
                    <th scope="row" className="text-left font-normal">
                      Your use
                    </th>
                    {o.energy.usageMonthlyKwh.map((v, i) => (
                      <td key={i} className="text-right tabular-nums">
                        {n0(v)}
                      </td>
                    ))}
                  </tr>
                ) : null}
              </tbody>
            </table>
          </>
        ) : (
          <p>The energy estimate will be added by {s.company.name}.</p>
        )}
      </section>

      <section data-section="savings" aria-labelledby="savings" className="flex flex-col gap-2">
        <h2 id="savings" className="text-xl font-bold">
          Your savings
        </h2>
        {model && sv ? (
          <>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div>
                <dt className="text-sm text-muted">First year</dt>
                <dd className="text-xl font-extrabold" data-testid="year1">
                  {php(model.year1SavingsPhp)}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Pays for itself in</dt>
                <dd className="text-xl font-extrabold">
                  {model.paybackYears === null
                    ? 'over 25 years'
                    : `${model.paybackYears.toFixed(1)} years`}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Over 25 years</dt>
                <dd className="text-xl font-extrabold">{php(model.totalSavingsPhp)}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Yearly return</dt>
                <dd className="text-xl font-extrabold">
                  {model.irr === null ? '—' : `${(model.irr * 100).toFixed(1)}%`}
                </dd>
              </div>
            </dl>
            <label className="flex flex-col gap-1 print:hidden">
              <span>
                Electricity prices rise {esc}% a year (try other values; the proposal itself does
                not change)
              </span>
              <input
                type="range"
                min={0}
                max={8}
                step={0.5}
                value={esc}
                onChange={(e) => setEsc(Number(e.target.value))}
                className="h-12"
              />
            </label>
            <p className="text-xs text-muted">
              Assumes ₱{sv.ratePhpPerKwh}/kWh for power you use and ₱{sv.exportCreditPhpPerKwh}/kWh
              credit for power sent to the grid, {sv.degradationPct}% less output each year
              {s.assumptionsNotIncluded.length
                ? `. Not included: ${s.assumptionsNotIncluded.join(', ')}`
                : ''}
              . Estimates, not a guarantee.
            </p>
          </>
        ) : (
          <p>Savings need your daytime use; ask {s.company.name} to add it.</p>
        )}
      </section>

      <section data-section="equipment" aria-labelledby="equipment" className="flex flex-col gap-2">
        <h2 id="equipment" className="text-xl font-bold">
          Equipment
        </h2>
        <ul className="flex flex-col gap-1">
          {s.equipment.map((x) => (
            <li key={`${x.kind}${x.name}`}>
              <strong>{x.kind}:</strong> {x.name}, {x.detail}
              {x.datasheetUrl ? (
                <>
                  {' '}
                  <a
                    href={x.datasheetUrl}
                    className="underline underline-offset-4"
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    datasheet
                  </a>
                </>
              ) : null}
            </li>
          ))}
        </ul>
        <ul className="text-sm">
          {s.fields.panelWarrantyYears !== null ? (
            <li>Panel product warranty: {s.fields.panelWarrantyYears} years</li>
          ) : null}
          {s.fields.panelPerformanceWarranty ? (
            <li>Panel performance warranty: {s.fields.panelPerformanceWarranty}</li>
          ) : null}
          {s.fields.inverterWarrantyYears !== null ? (
            <li>Inverter warranty: {s.fields.inverterWarrantyYears} years</li>
          ) : null}
          {s.fields.workmanshipWarrantyYears !== null ? (
            <li>Workmanship warranty: {s.fields.workmanshipWarrantyYears} years</li>
          ) : null}
          {s.fields.mounting ? <li>Mounting: {s.fields.mounting}</li> : null}
          {s.fields.protection ? <li>Protection and wiring: {s.fields.protection}</li> : null}
        </ul>
      </section>

      <section data-section="price" aria-labelledby="price" className="flex flex-col gap-2">
        <h2 id="price" className="text-xl font-bold">
          Price
        </h2>
        <table className="w-full text-sm">
          <caption className="sr-only">Packages</caption>
          <thead>
            <tr className="text-left">
              <th scope="col">Package</th>
              <th scope="col">System</th>
              <th scope="col" className="text-right">
                Total{s.options[0]?.vatIncluded ? ' incl. VAT' : ''}
              </th>
            </tr>
          </thead>
          <tbody>
            {s.options.map((x) => (
              <tr key={x.position} className={x.position === pos ? 'font-bold' : ''}>
                <th scope="row" className="font-inherit text-left">
                  {x.name}
                </th>
                <td>
                  {x.kwp.toFixed(2)} kWp {x.systemLabel.toLowerCase()}
                </td>
                <td className="text-right tabular-nums" data-testid={`price-${x.position}`}>
                  {peso(x.totalCentavos)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {o.batteryCentavos ? (
          <p className="text-sm">Of which battery: {peso(o.batteryCentavos)}</p>
        ) : null}
        <details className="text-sm">
          <summary className="min-h-12 cursor-pointer py-3">What is included in {o.name}</summary>
          <ul>
            {o.included.map((l, i) => (
              <li key={i}>
                {l.qty} {l.unit} {l.item}
              </li>
            ))}
          </ul>
        </details>
        <h3 className="font-bold">Payment</h3>
        <ul className="text-sm">
          {o.milestones.map((m) => (
            <li key={m.label}>
              {m.label}: {m.pct}% ({peso(m.amountCentavos)})
            </li>
          ))}
        </ul>
        {s.fields.labourDays !== null ? (
          <p className="text-sm">Installation: about {s.fields.labourDays} days.</p>
        ) : null}
        {s.fields.permitsIncluded ? (
          <p className="text-sm">
            Permits and net-metering processing:{' '}
            {s.fields.permitsIncluded === 'yes'
              ? `included${s.fields.permitsFiledBy ? `, filed by ${s.fields.permitsFiledBy}` : ''}`
              : 'not included'}
            .
          </p>
        ) : null}
        {s.notes ? <p className="whitespace-pre-wrap text-sm">{s.notes}</p> : null}
      </section>

      <section
        data-section="financing"
        aria-labelledby="fin"
        className="flex flex-col gap-2 print:hidden"
      >
        <h2 id="fin" className="text-xl font-bold">
          Financing
        </h2>
        {loans.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {loans.slice(0, 6).map((l) => (
              <li key={l.lender}>
                {l.lender}: {php(l.monthlyPaymentPhp)} a month, {php(l.downPaymentPhp)} down
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm">
            No lender offers are listed right now. Ask {s.company.name} about payment terms.
          </p>
        )}
        {offers.length ? (
          <p className="text-xs text-muted">
            Lender rates from their published terms, checked on{' '}
            {[...new Set(offers.map((f) => dateManila(f.checkedOn)))].join(', ')}. The lender
            decides.
          </p>
        ) : null}
        <a
          href={`/financing?${new URLSearchParams({
            price: String(Math.round(o.totalCentavos / 100)),
            savings: String(Math.round((model?.year1SavingsPhp ?? 0) / 12)),
            ...(requestProposalId ? { proposal: requestProposalId, option: String(pos) } : {}),
          }).toString()}`}
          className="inline-flex min-h-12 w-fit items-center font-bold underline underline-offset-4"
        >
          How can I pay for this?
        </a>
      </section>

      <section data-section="company" aria-labelledby="co" className="flex flex-col gap-1">
        <h2 id="co" className="text-xl font-bold">
          About {s.company.name}
        </h2>
        <p>{LEVEL[s.company.level] ?? LEVEL.unverified}</p>
        {s.company.engineer ? (
          <p>
            Design signed by {s.company.engineer.name}, PRC Registered Electrical Engineer No.{' '}
            {s.company.engineer.prcNo}.
          </p>
        ) : null}
        <p className="text-sm text-muted">No reviews yet.</p>
        <p className="text-xs text-muted">
          Design estimate. Final design verified on site and signed by a licensed engineer.
        </p>
      </section>

      <section
        data-section="accept"
        aria-labelledby="acc"
        className="flex flex-col gap-3 rounded-[10px] border border-line p-4 print:hidden"
      >
        <h2 id="acc" className="text-xl font-bold">
          Accept
        </h2>
        {done ? (
          <p className="font-bold text-good" data-testid="accepted">
            Accepted by {done.name} on{' '}
            {new Date(done.at).toLocaleString('en-PH', {
              timeZone: 'Asia/Manila',
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
            : {s.options.find((x) => x.position === done.option)?.name}. {s.company.name} will send
            the contract.
          </p>
        ) : open ? (
          <>
            <p>
              You are accepting <strong>{o.name}</strong> for {peso(o.totalCentavos)}. Valid until{' '}
              {dateManila(s.validUntil)}.
            </p>
            <Input
              label="Your full name"
              value={name}
              maxLength={120}
              autoComplete="name"
              onChange={(e) => setName(e.target.value)}
            />
            <label className="flex min-h-12 items-center gap-2">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={terms}
                onChange={(e) => setTerms(e.target.checked)}
              />
              I accept this proposal and its payment terms. The contract follows.
            </label>
            {msg ? (
              <p className="text-bad" role="alert">
                {msg}
              </p>
            ) : null}
            <Button onClick={accept} disabled={busy || !terms || name.trim().length < 3}>
              Accept {o.name}
            </Button>
            <p className="text-xs text-muted">
              We record your name, the time, your device and this exact version of the proposal.
            </p>
          </>
        ) : (
          <p>This proposal can no longer be accepted.</p>
        )}
      </section>
      <p className="text-xs text-muted">Valid until {dateManila(expiresAt.slice(0, 10))}.</p>
    </article>
  );
}
