import { claimEntries } from '@/lib/systems/export';
import { loader, missing, zipResponse } from '@/lib/systems/http';
import { getSystemService } from '@/lib/systems/service';
import { isId, manilaToday } from '@/lib/systems/today';

export const maxDuration = 300;

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const svc = getSystemService();
  const t = isId(id) ? await svc?.ticket(id) : null;
  const s = t ? await svc!.detail(t.recordId) : null;
  if (!t || !s) return missing();
  const on = manilaToday();
  return zipResponse(claimEntries(s, t, on, loader()), `warranty-claim-${on}.zip`);
}
