import { notFound, redirect } from 'next/navigation';
import {
  AssetList,
  DocList,
  ProductionTable,
  Section,
  SystemHeader,
  TicketList,
  WarrantyList,
} from '@/components/systems/views';
import { requireSignedIn } from '@/lib/companies/guard';
import { getSystemService } from '@/lib/systems/service';
import { isId, manilaToday } from '@/lib/systems/today';
import { warrantyLines } from '@/lib/systems/warranty';

export const metadata = { title: 'System record', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** Read-only, for a company or technician the owner shared the record with. */
export default async function SharedSystemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireSignedIn(`/systems/${id}`);
  const svc = getSystemService();
  const s = isId(id) ? await svc?.detail(id) : null;
  if (!svc || !s) notFound();
  if (s.side === 'owner') redirect(`/me/system/${id}`);
  const urls = await svc.urls(s.documents);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <SystemHeader s={s} />
      <p className="text-sm text-muted">
        The owner shared this record with you and can stop sharing at any time. Use it only for
        service on this system.
      </p>
      <Section id="e-h" title="Equipment">
        <AssetList s={s} back="" />
      </Section>
      <Section id="w-h" title="Warranties">
        <WarrantyList
          lines={warrantyLines(s, manilaToday())}
          performance={s.warranties.panel_performance}
        />
      </Section>
      <Section id="d-h" title="Documents">
        <DocList docs={s.documents} urls={urls} />
      </Section>
      <Section id="p-h" title="Energy made">
        <ProductionTable s={s} />
      </Section>
      {s.tickets.length ? (
        <Section id="s-h" title="Your service requests">
          <TicketList tickets={s.tickets} />
        </Section>
      ) : null}
    </div>
  );
}
