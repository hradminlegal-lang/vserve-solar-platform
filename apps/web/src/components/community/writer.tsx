import type { Writer } from '@/lib/community/types';

const TONE: Record<Writer['badge'], string> = {
  customer: 'bg-sun-soft text-sun-text',
  technician: 'bg-good-soft text-good',
  company: 'bg-info-soft text-info',
  vserve: 'bg-navy text-navy-ink',
};
const NAME: Record<Writer['badge'], string> = {
  customer: 'Customer',
  technician: 'Technician, licence checked',
  company: 'Company',
  vserve: 'VServe staff',
};
export const postDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

export function WriterLine({ by, at }: { by: Writer; at: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <strong>{by.name}</strong>
      <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${TONE[by.badge]}`}>
        {NAME[by.badge]}
        {by.company ? `: ${by.company}` : ''}
      </span>
      {by.sample ? (
        <span className="rounded-full bg-sunken px-2 py-0.5 text-xs font-bold">Sample</span>
      ) : null}
      <span className="text-muted">{postDay(at)}</span>
    </p>
  );
}
