import { claimDocs, claimHtml } from '@/lib/systems/export';
import { htmlResponse, missing } from '@/lib/systems/http';
import { getSystemService } from '@/lib/systems/service';
import { isId, manilaToday } from '@/lib/systems/today';

/** Warranty claim packet, for the owner or whoever does the work, to print or save as PDF. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const svc = getSystemService();
  const t = isId(id) ? await svc?.ticket(id) : null;
  const s = t ? await svc!.detail(t.recordId) : null;
  if (!svc || !t || !s) return missing();
  const docs = claimDocs(s, id);
  const urls = await svc.urls(docs);
  return htmlResponse(
    claimHtml(
      s,
      t,
      docs.map((doc) => ({ doc, href: urls.get(doc.id) ?? null })),
      manilaToday(),
      `/service-requests/${id}`,
    ),
  );
}
