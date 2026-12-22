import { recordHtml } from '@/lib/systems/export';
import { htmlResponse, missing } from '@/lib/systems/http';
import { getSystemService } from '@/lib/systems/service';
import { isId, manilaToday } from '@/lib/systems/today';

/** The whole record on one page, to print or save as PDF. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = isId(id) ? await getSystemService()?.detail(id) : null;
  if (!s || s.side !== 'owner') return missing();
  return htmlResponse(recordHtml(s, manilaToday(), `/me/system/${id}`));
}
