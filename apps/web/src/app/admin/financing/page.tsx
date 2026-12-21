import { Card, Chip, EmptyState, ErrorState, formatCentavos, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { markCheckedAction } from '@/lib/financing/actions';
import { isVisible, manilaDate } from '@/lib/financing/offers';
import { getFinanceService } from '@/lib/financing/service';
import { LOAN_STATUS, PENDING, STALE_DAYS } from '@/lib/financing/types';

export const metadata = { title: 'Financing' };
export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' });
const day = (iso: string) => when(`${iso}T12:00:00+08:00`);
const link = 'font-bold underline underline-offset-4';

export default async function FinancingAdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { saved } = await searchParams;
  const svc = getFinanceService();
  if (!svc) return <ErrorState body="Financing is not switched on." />;
  const [products, queue] = await Promise.all([svc.allProducts(), svc.queue()]);
  const today = manilaDate(new Date());
  const open = queue.filter((a) => PENDING.includes(a.status));
  const closed = queue.filter((a) => !PENDING.includes(a.status));
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-2xl font-extrabold">Financing</h1>
      {saved ? <WarningBanner tone="good" title="Product saved." /> : null}

      <section aria-labelledby="apps-h" className="flex flex-col gap-2">
        <h2 id="apps-h" className="font-display text-lg font-bold">
          Applications to handle ({open.length})
        </h2>
        <p className="text-sm text-muted">
          Open the lender package, send it the lender’s way, then set the status. The customer gets
          an email at each step.
        </p>
        {open.length === 0 ? (
          <EmptyState title="Nothing to handle" body="New loan applications appear here." />
        ) : (
          <ul className="flex flex-col gap-2">
            {open.map((a) => (
              <li key={a.id}>
                <Card className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Link href={`/admin/financing/applications/${a.id}`} className={link}>
                      {a.customer}: {a.lender}, {a.productName}
                    </Link>
                    <p className="text-sm text-muted">
                      {formatCentavos(a.loanCentavos)} over {a.termYears} years · sent{' '}
                      {when(a.createdAt)}
                      {a.hasLead ? ' · linked to a company’s proposal' : ''}
                    </p>
                  </div>
                  <Chip tone="sun">{LOAN_STATUS[a.status]}</Chip>
                </Card>
              </li>
            ))}
          </ul>
        )}
        {closed.length ? (
          <details>
            <summary className="min-h-12 cursor-pointer py-3 font-bold">
              Closed applications ({closed.length})
            </summary>
            <ul className="flex flex-col gap-1">
              {closed.map((a) => (
                <li key={a.id}>
                  <Link href={`/admin/financing/applications/${a.id}`} className="underline">
                    {a.customer}: {a.lender}
                  </Link>{' '}
                  <span className="text-sm text-muted">
                    {LOAN_STATUS[a.status]} · {when(a.statusChangedAt)}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="prod-h" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="prod-h" className="font-display text-lg font-bold">
            Lender products
          </h2>
          <Link
            href="/admin/financing/products/new"
            className="inline-flex min-h-12 items-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
          >
            Add a product
          </Link>
        </div>
        <p className="text-sm text-muted">
          Copy each product from the lender’s published terms. Customers see a product only while it
          is switched on and was checked in the last {STALE_DAYS} days.
        </p>
        {products.length === 0 ? (
          <EmptyState title="No products yet" body="Add the loans customers can compare." />
        ) : (
          <ul className="flex flex-col gap-2">
            {products.map((p) => {
              const shown = isVisible(p, today);
              return (
                <li key={p.id}>
                  <Card className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <Link href={`/admin/financing/products/${p.id}`} className={link}>
                        {p.lender}, {p.productName}
                      </Link>
                      <Chip tone={shown ? 'good' : 'neutral'}>
                        {shown
                          ? 'Shown'
                          : p.active
                            ? `Hidden: checked over ${STALE_DAYS} days ago`
                            : 'Switched off'}
                      </Chip>
                    </div>
                    <p className="text-sm">
                      {p.annualRatePct}% · {p.termYears.join(', ')} years · up to{' '}
                      {formatCentavos(p.maxLoanCentavos)} · checked {day(p.checkedOn)}
                    </p>
                    {p.adminNote ? <p className="text-sm text-muted">{p.adminNote}</p> : null}
                    {p.active ? (
                      <ActionForm
                        action={markCheckedAction}
                        hidden={{ id: p.id }}
                        label={`Mark ${p.lender} checked`}
                        className="flex flex-col gap-2"
                      >
                        <SubmitButton variant="secondary">Checked today, no change</SubmitButton>
                      </ActionForm>
                    ) : null}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
