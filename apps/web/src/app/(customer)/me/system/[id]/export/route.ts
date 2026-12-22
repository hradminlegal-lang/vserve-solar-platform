import { recordEntries } from '@/lib/systems/export';
import { loader, missing, zipResponse } from '@/lib/systems/http';
import { getSystemService } from '@/lib/systems/service';
import { isId, manilaToday } from '@/lib/systems/today';

export const maxDuration = 300;

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = isId(id) ? await getSystemService()?.detail(id) : null;
  if (!s || s.side !== 'owner') return missing();
  const on = manilaToday();
  return zipResponse(recordEntries(s, on, loader()), `solar-system-record-${on}.zip`);
}
