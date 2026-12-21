import { Card, EmptyState, KeyValue, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { RfqForm } from '@/components/parts/rfq-form';
import { SendForm } from '@/components/parts/send-form';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { awardAction, cancelRfqAction, requestHoldAction } from '@/lib/parts/actions';
import { cheapestSplit, compareQuotes, lineTotal, type CompareQuote } from '@/lib/parts/compare';
import { getPartsService } from '@/lib/parts/service';
import {
  HOLD_TEXT,
  INVITE_STATUS_TEXT,
  PO_STATUS_TEXT,
  POLICY_TEXT,
  RFQ_STATUS_TEXT,
  regionLabel,
  type SupplierQuote,
} from '@/lib/parts/types';
import { dateManila, peso } from '@/lib/quotes/format';

export const metadata = { title: 'Parts request', robots: { index: false } };
export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
const manilaLocal = (ms: number) => new Date(ms + 8 * 3_600_000).toISOString().slice(0, 16);

export default async function PartsRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string; id: string }>;
  searchParams: Promise<{ ordered?: string }>;
}) {
  const { company: slug, id } = await params;
  const ordered = Number((await searchParams).ordered) || 0;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to request parts prices." />;
  const { company } = await requireCompany(slug, `/w/${slug}/parts/${id}`);
  const svc = getPartsService()!;
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await svc.get(id) : null;
  if (!r || r.companyId !== company.id) notFound();
  const buyer = ['owner', 'admin', 'engineer'].includes(company.myRole);
  const names = new Map(r.invites.map((i) => [i.supplierId, i.supplierName]));
  const quoteBySupplier = new Map(r.quotes.map((q) => [q.supplierId, q]));
  const quoted = r.invites
    .filter((i) => i.status === 'quoted')
    .map((i) => quoteBySupplier.get(i.supplierId))
    .filter(Boolean) as SupplierQuote[];
  const cmpQuotes: CompareQuote[] = quoted.map((q) => ({
    quoteId: q.id,
    supplierId: q.supplierId,
    deliveryFeeCentavos: q.deliveryFeeCentavos,
    deliveryDate: q.deliveryDate,
    lines: Object.fromEntries(
      q.lines.map((l) => [
        l.rfqLineId,
        {
          quoteLineId: l.id,
          unitPriceCentavos: l.unitPriceCentavos,
          qtyAvailable: l.qtyAvailable,
          leadTimeDays: l.leadTimeDays,
          alternative: l.alternative,
          authorised: l.authorised,
        },
      ]),
    ),
  }));
  const summary = compareQuotes(r.lines, cmpQuotes);
  const suggested = cheapestSplit(r.lines, cmpQuotes);
  const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
  const holdsFor = (quoteId: string) => r.holds.filter((h) => h.quoteId === quoteId);
  const holdState = (quoteId: string) => {
    const hs = holdsFor(quoteId);
    const active = hs.find((h) => h.status === 'confirmed' || h.status === 'requested');
    return active ?? hs.at(-1) ?? null;
  };

  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <Link
        href={`/w/${slug}/parts`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Parts
      </Link>
      <h1 className="font-display text-2xl font-extrabold">{r.title}</h1>
      <p role="status" className="rounded-lg bg-surface px-3 py-2 font-bold">
        {RFQ_STATUS_TEXT[r.status]}
        {r.deadline && r.status === 'open' ? ` · answers due ${when(r.deadline)}` : ''}
      </p>

      {ordered && r.status !== 'open' ? (
        <WarningBanner
          tone="good"
          title={`${ordered} purchase ${ordered === 1 ? 'order' : 'orders'} sent.`}
        >
          Each supplier gets its order by email. Suppliers that were not chosen are told.
        </WarningBanner>
      ) : null}
      {r.status === 'draft' ? (
        buyer ? (
          <>
            <Card>
              <RfqForm
                company={slug}
                companyId={company.id}
                rfqId={r.id}
                source={null}
                draft={{
                  title: r.title,
                  leadId: r.leadId,
                  designId: r.designId,
                  designVersion: r.designVersion,
                  deliveryAddress: r.deliveryAddress,
                  deliveryRegion: r.deliveryRegion as never,
                  neededBy: r.neededBy,
                  notes: r.notes ?? '',
                  lines: r.lines,
                }}
              />
            </Card>
            <Card className="flex flex-col gap-3">
              <h2 className="font-bold">Send to suppliers</h2>
              <SupplierChoice slug={slug} rfqId={r.id} />
            </Card>
          </>
        ) : (
          <p>Only the owner, an admin or an engineer can edit and send this request.</p>
        )
      ) : (
        <>
          <Card>
            <KeyValue
              items={[
                {
                  label: 'Deliver to',
                  value: `${r.deliveryAddress} (${regionLabel(r.deliveryRegion)})`,
                },
                { label: 'Needed by', value: dateManila(r.neededBy) },
                { label: 'Lines', value: String(r.lines.length) },
              ]}
            />
          </Card>

          <section aria-labelledby="sup-h" className="flex flex-col gap-2">
            <h2 id="sup-h" className="font-bold">
              Suppliers
            </h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {r.invites.map((i) => {
                const m = r.metrics[i.supplierId];
                return (
                  <li key={i.id} className="rounded-[10px] border border-line p-3 text-sm">
                    <p className="font-bold">{i.supplierName}</p>
                    <p>
                      {INVITE_STATUS_TEXT[i.status]}
                      {i.declineReason ? `: ${i.declineReason}` : ''}
                    </p>
                    {m && m.invites > 1 ? (
                      <p className="text-muted">
                        {[
                          m.responseHours !== null ? `answers in ${m.responseHours} h` : null,
                          m.awardPct !== null ? `${m.awardPct}% won` : null,
                          m.onTimePct !== null ? `${m.onTimePct}% on time` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>

          {quoted.length === 0 ? (
            <EmptyState
              title="No prices yet"
              body="Suppliers answer by the deadline. You get an email for each quote."
            />
          ) : (
            <>
              <section aria-labelledby="cmp-h" className="flex flex-col gap-2">
                <h2 id="cmp-h" className="font-bold">
                  Compare
                </h2>
                <ul className="grid gap-2 md:grid-cols-2">
                  {summary.map((s) => {
                    const q = quoted.find((x) => x.id === s.quoteId)!;
                    const hold = holdState(q.id);
                    return (
                      <li key={s.quoteId}>
                        <Card className="flex flex-col gap-2">
                          <h3 className="font-bold">{names.get(s.supplierId)}</h3>
                          <p className="text-2xl font-extrabold tabular-nums">
                            {peso(s.landedCentavos, true)}
                          </p>
                          <p className="text-sm text-muted">
                            landed: items {peso(s.itemsCentavos, true)} + delivery{' '}
                            {peso(q.deliveryFeeCentavos, true)}
                          </p>
                          <KeyValue
                            items={[
                              {
                                label: 'Lines priced',
                                value: `${s.pricedLines} of ${r.lines.length}`,
                              },
                              { label: 'In stock now', value: `${s.inStockLines} lines` },
                              {
                                label: 'Everything delivered by',
                                value: s.fullDeliveryDate
                                  ? dateManila(s.fullDeliveryDate)
                                  : 'Not every line',
                              },
                              {
                                label: 'Alternatives',
                                value: s.alternatives ? `${s.alternatives} (check them)` : 'None',
                              },
                              {
                                label: 'Authorised channel',
                                value: s.allAuthorised ? 'Yes, all lines' : 'Not for every line',
                              },
                              { label: 'Prices valid until', value: dateManila(q.validUntil) },
                            ]}
                          />
                          {q.notes ? <p className="text-sm">Notes: {q.notes}</p> : null}
                          {hold ? (
                            <p className="text-sm font-bold">
                              {HOLD_TEXT[hold.status]}
                              {hold.status === 'confirmed' || hold.status === 'requested'
                                ? ` until ${when(hold.expiresAt)}`
                                : ''}
                            </p>
                          ) : null}
                          {r.status === 'open' &&
                          buyer &&
                          !(hold && ['requested', 'confirmed'].includes(hold.status)) &&
                          q.validUntil >= today ? (
                            <ActionForm
                              action={requestHoldAction}
                              hidden={{ company: slug, rfqId: r.id, quoteId: q.id }}
                            >
                              <SubmitButton variant="secondary">
                                Ask {names.get(s.supplierId)} to hold stock (72 h)
                              </SubmitButton>
                            </ActionForm>
                          ) : null}
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              </section>

              <section aria-labelledby="lines-h" className="flex flex-col gap-2">
                <h2 id="lines-h" className="font-bold">
                  {r.status === 'open' && buyer
                    ? 'Choose a supplier for each line'
                    : 'Prices by line'}
                </h2>
                {r.status === 'open' && buyer ? (
                  <p className="text-sm text-muted">
                    The cheapest exact match is picked for you. You can split the order between
                    suppliers; each gets its own purchase order. Payment is arranged directly with
                    each supplier for now.
                  </p>
                ) : null}
                <LinesTable
                  rfq={r}
                  quotes={quoted}
                  names={names}
                  suggested={suggested}
                  slug={slug}
                  award={r.status === 'open' && buyer}
                />
              </section>
            </>
          )}

          {r.pos.length ? (
            <section aria-labelledby="po-h" className="flex flex-col gap-2">
              <h2 id="po-h" className="font-bold">
                Purchase orders
              </h2>
              <ul className="flex flex-col gap-2">
                {r.pos.map((o) => (
                  <li key={o.id} className="rounded-[10px] border border-line p-3">
                    <Link
                      href={`/w/${slug}/parts/po/${o.id}`}
                      className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                    >
                      {o.number} · {o.supplierName}
                    </Link>
                    <p className="text-sm text-muted">
                      {PO_STATUS_TEXT[o.status]} · {peso(o.totalCentavos, true)} · delivery{' '}
                      {dateManila(o.deliveryDate)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {(r.status === 'draft' || r.status === 'open') && buyer ? (
        <details className="rounded-[10px] border border-line p-3">
          <summary className="min-h-12 cursor-pointer content-center font-bold">
            Cancel this request
          </summary>
          <ActionForm action={cancelRfqAction} hidden={{ company: slug, rfqId: r.id }}>
            <p className="text-sm">Suppliers are told and any stock holds end.</p>
            <SubmitButton variant="secondary">Cancel request</SubmitButton>
          </ActionForm>
        </details>
      ) : null}
    </div>
  );

  async function SupplierChoice({ slug: s, rfqId }: { slug: string; rfqId: string }) {
    const directory = await svc.directory(rfqId);
    if (directory.length < 2)
      return (
        <WarningBanner title="Not enough suppliers yet">
          At least 2 suppliers are needed. Suppliers join by turning on “Selling parts” in their
          settings.
        </WarningBanner>
      );
    const now = Date.now();
    return (
      <SendForm
        company={s}
        rfqId={rfqId}
        directory={directory}
        defaultDeadline={manilaLocal(now + 48 * 3_600_000)}
        minDeadline={manilaLocal(now + 2 * 3_600_000 + 60_000)}
      />
    );
  }
}

function LinesTable({
  rfq,
  quotes,
  names,
  suggested,
  slug,
  award,
}: {
  rfq: NonNullable<Awaited<ReturnType<NonNullable<ReturnType<typeof getPartsService>>['get']>>>;
  quotes: SupplierQuote[];
  names: Map<string, string>;
  suggested: Record<string, string>;
  slug: string;
  award: boolean;
}) {
  const table = (
    <div className="overflow-x-auto rounded-[10px] border border-line">
      <table className="w-full text-sm [overflow-wrap:anywhere]">
        <caption className="sr-only">Supplier prices for each line</caption>
        <thead>
          <tr className="bg-surface text-left">
            <th scope="col" className="p-2">
              Line
            </th>
            {quotes.map((q) => (
              <th key={q.id} scope="col" className="p-2">
                {names.get(q.supplierId)}
              </th>
            ))}
            {award ? (
              <th scope="col" className="p-2">
                Skip
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rfq.lines.map((l) => (
            <tr key={l.id} className="border-t border-line align-top">
              <th scope="row" className="p-2 text-left font-normal">
                <span className="font-bold">
                  {l.position}. {l.item}
                </span>
                <br />
                {l.qty} {l.unit} · {POLICY_TEXT[l.alternativesPolicy]}
              </th>
              {quotes.map((q) => {
                const o = q.lines.find((x) => x.rfqLineId === l.id);
                if (!o || o.unitPriceCentavos === null)
                  return (
                    <td key={q.id} className="p-2 text-muted">
                      Not offered
                    </td>
                  );
                const short = o.qtyAvailable < l.qty;
                return (
                  <td key={q.id} className="p-2">
                    {award ? (
                      <label className="flex min-h-12 items-center gap-2">
                        <input
                          type="radio"
                          name={`pick:${l.id}`}
                          value={o.id}
                          defaultChecked={suggested[l.id] === o.id}
                          className="size-5 accent-[var(--vs-sun)]"
                        />
                        <span className="font-bold tabular-nums">
                          {peso(o.unitPriceCentavos, true)}
                          <span className="sr-only">
                            {' '}
                            each from {names.get(q.supplierId)} for line {l.position}
                          </span>
                        </span>
                      </label>
                    ) : (
                      <p className="font-bold tabular-nums">{peso(o.unitPriceCentavos, true)}</p>
                    )}
                    <p className="tabular-nums">
                      = {peso(lineTotal(l.qty, o.unitPriceCentavos), true)}
                    </p>
                    <p>
                      {short
                        ? `${o.qtyAvailable} in stock${o.leadTimeDays !== null ? `, rest in ${o.leadTimeDays} days` : ', no date for the rest'}`
                        : 'In stock'}
                    </p>
                    {o.authorised ? <p>Authorised channel</p> : null}
                    {o.warrantyTerms ? (
                      <p className="text-muted">Warranty: {o.warrantyTerms}</p>
                    ) : null}
                    {o.alternative ? (
                      <div className="mt-1 rounded-md bg-warn-soft p-1">
                        <p>
                          <strong>Alternative:</strong> {o.alternative}
                          {o.alternativeChangesSpecs ? ' (different electrical specs)' : ''}
                        </p>
                        {award ? (
                          <label className="flex min-h-12 items-center gap-2">
                            <input
                              type="checkbox"
                              name={`alt:${l.id}:${o.id}`}
                              className="size-5 accent-[var(--vs-sun)]"
                            />
                            I accept this alternative
                          </label>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                );
              })}
              {award ? (
                <td className="p-2">
                  <label className="flex min-h-12 items-center gap-2">
                    <input
                      type="radio"
                      name={`pick:${l.id}`}
                      value=""
                      defaultChecked={!suggested[l.id]}
                      className="size-5 accent-[var(--vs-sun)]"
                    />
                    <span>
                      Don’t order<span className="sr-only"> line {l.position}</span>
                    </span>
                  </label>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  if (!award) return table;
  return (
    <ActionForm action={awardAction} hidden={{ company: slug, rfqId: rfq.id }} label="Award">
      {table}
      <SubmitButton>Send purchase orders</SubmitButton>
    </ActionForm>
  );
}
