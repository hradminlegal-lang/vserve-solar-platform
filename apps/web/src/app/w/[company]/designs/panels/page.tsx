import { Card, EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { EquipmentForm } from '@/components/studio/equipment-form';
import { PanelForm } from '@/components/studio/panel-form';
import { requireCompany } from '@/lib/companies/guard';
import { getStudioService } from '@/lib/studio/service';

export const metadata = { title: 'Equipment', robots: { index: false } };

const mine = (companyId: string | null) => (companyId ? 'yours' : 'catalogue');

export default async function EquipmentPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/designs/panels`);
  const eq = await getStudioService()!.equipment(company.id);
  const canAdd = ['owner', 'admin', 'sales', 'engineer'].includes(company.myRole);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link
        href={`/w/${slug}/designs`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Designs
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Equipment</h1>
      <p className="text-muted">
        VServe Solar&rsquo;s catalogue plus your own models. Enter values from the datasheet.
      </p>

      <section aria-labelledby="h-panels" className="flex flex-col gap-2">
        <h2 id="h-panels" className="text-lg font-bold">
          Panel models
        </h2>
        {eq.panels.length === 0 ? (
          <EmptyState
            title="No panel models yet"
            body="Add the panels you install, with their datasheet values."
          />
        ) : (
          <ul className="flex flex-col gap-1">
            {eq.panels.map((p) => (
              <li key={p.id}>
                <strong>
                  {p.brand} {p.model}
                </strong>{' '}
                <span className="text-sm text-muted">
                  {p.watts} W · {Math.round(p.widthM * 1000)} × {Math.round(p.heightM * 1000)} mm ·{' '}
                  {mine(p.companyId)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {canAdd ? (
          <Card as="section" aria-label="Add a panel model">
            <PanelForm slug={slug} />
          </Card>
        ) : null}
      </section>

      <section aria-labelledby="h-inverters" className="flex flex-col gap-2">
        <h2 id="h-inverters" className="text-lg font-bold">
          Inverters
        </h2>
        {eq.inverters.length === 0 ? (
          <p className="text-sm text-muted">No inverters yet.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {eq.inverters.map((x) => (
              <li key={x.id}>
                <strong>
                  {x.brand} {x.model}
                </strong>{' '}
                <span className="text-sm text-muted">
                  {x.specs.ac_kw} kW · {x.specs.type === 'hybrid' ? 'hybrid' : 'grid-tied'} ·{' '}
                  {x.specs.phases === 3 ? 'three phase' : 'single phase'} · {x.specs.mppt_count}{' '}
                  MPPT, {x.specs.mppt_low_v}–{x.specs.mppt_high_v} V · {mine(x.companyId)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {canAdd ? (
          <Card as="section" aria-label="Add an inverter">
            <EquipmentForm slug={slug} category="inverter" />
          </Card>
        ) : null}
      </section>

      <section aria-labelledby="h-batteries" className="flex flex-col gap-2">
        <h2 id="h-batteries" className="text-lg font-bold">
          Batteries
        </h2>
        {eq.batteries.length === 0 ? (
          <p className="text-sm text-muted">No batteries yet.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {eq.batteries.map((b) => (
              <li key={b.id}>
                <strong>
                  {b.brand} {b.model}
                </strong>{' '}
                <span className="text-sm text-muted">
                  {b.specs.usable_kwh} kWh usable · {b.specs.nominal_v} V · {mine(b.companyId)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {canAdd ? (
          <Card as="section" aria-label="Add a battery">
            <EquipmentForm slug={slug} category="battery" />
          </Card>
        ) : null}
      </section>
    </div>
  );
}
