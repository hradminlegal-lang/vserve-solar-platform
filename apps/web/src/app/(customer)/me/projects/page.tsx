import { Card, Chip, EmptyState, ErrorState, formatCentavos, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { SalePanel } from '@/components/market/sale-panel';
import { requireSignedIn } from '@/lib/companies/guard';
import { payMilestoneAction } from '@/lib/market/order-actions';
import { getDeliveryService } from '@/lib/delivery/service';
import { getOrderService, type MilestoneRow } from '@/lib/market/orders';

export const metadata = { title: 'My projects', robots: { index: false } };
export const dynamic = 'force-dynamic';

const STATUS: Record<MilestoneRow['status'], string> = {
  not_requested: 'Not due yet',
  requested: 'Due',
  paid: 'Paid, held by VServe',
  confirmed: 'Confirmed',
  released: 'Paid to the installer',
  cancelled: 'Cancelled',
  disputed: 'In dispute',
  refunded: 'Refunded',
};

/** The customer's installed-system projects and their payment milestones. */
export default async function MyProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireSignedIn('/me/projects');
  const { paid } = await searchParams;
  const svc = getOrderService();
  if (!svc) return <ErrorState body="Payments are not switched on yet." />;
  const projects = await svc.myProjects();
  const plans = await Promise.all(projects.map((p) => svc.projectPayments(p.contractId)));
  const delivery = getDeliveryService();
  const ids = await Promise.all(
    projects.map((p) => delivery?.forContract(p.contractId) ?? Promise.resolve(null)),
  );
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">My projects</h1>
      {paid ? (
        <WarningBanner tone="good" title="Thank you">
          The payment shows as paid as soon as PayMongo confirms it to VServe. VServe holds it until
          you confirm the stage is done.
        </WarningBanner>
      ) : null}
      {projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          body="When you accept a proposal, its payment plan shows here."
        />
      ) : (
        projects.map((p, i) => (
          <Card
            key={p.contractId}
            as="section"
            aria-label={`${p.companyName}: ${p.optionName}`}
            className="flex flex-col gap-2"
          >
            <h2 className="text-lg font-bold">
              {p.companyName}: {p.optionName}
            </h2>
            {ids[i] ? (
              <Link
                href={`/me/projects/${ids[i]}`}
                className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
              >
                Installation, permits and documents
              </Link>
            ) : null}
            <ul className="flex flex-col gap-2">
              {plans[i]!.map((m) => (
                <li key={m.pos} className="flex flex-col gap-1 border-t border-line pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {m.label} ({m.pct}%):{' '}
                      <span className="font-bold">{formatCentavos(m.amountCentavos)}</span>
                    </span>
                    <Chip
                      tone={
                        m.status === 'requested'
                          ? 'sun'
                          : m.status === 'not_requested'
                            ? 'neutral'
                            : 'good'
                      }
                    >
                      {STATUS[m.status]}
                    </Chip>
                  </div>
                  {m.status === 'requested' && m.milestoneId ? (
                    <ActionForm
                      action={payMilestoneAction}
                      hidden={{ milestoneId: m.milestoneId }}
                      label={`Pay ${m.label}`}
                    >
                      <SubmitButton>Pay {formatCentavos(m.amountCentavos)}</SubmitButton>
                    </ActionForm>
                  ) : null}
                  {m.milestoneId ? (
                    <SalePanel
                      kind="milestone"
                      id={m.milestoneId}
                      back="/me/projects"
                      title={`${m.label}: payment`}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        ))
      )}
    </div>
  );
}
