import Link from 'next/link';
import type { ReactNode } from 'react';

export type Tint = 'good' | 'sun' | 'info' | 'plain';
const TINT: Record<Tint, string> = {
  good: 'bg-good-soft font-bold',
  sun: 'bg-sun-soft font-bold',
  info: 'bg-info-soft font-bold',
  plain: 'bg-sunken',
};

/** One line of a marketplace list: what, who, and one big fact beside the button. */
export function Row({
  title,
  text,
  chips,
  big,
  small,
  href,
  go,
  goLabel,
  sample = false,
}: {
  title: string;
  text: ReactNode;
  chips: { label: string; tint: Tint }[];
  big: string;
  small: string;
  href: string;
  go: string;
  /** Said by screen readers, because every row has the same button text. */
  goLabel: string;
  sample?: boolean;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line py-5">
      <div className="flex min-w-0 flex-[1_1_17rem] flex-col gap-1">
        <h3 className="font-display text-2xl leading-tight">
          <Link href={href} className="hover:underline">
            {title}
          </Link>
        </h3>
        <div className="line-clamp-3">{text}</div>
        <ul className="flex flex-wrap gap-2 pt-1 text-sm">
          {chips.map((c) => (
            <li key={c.label} className={`rounded-full px-3 py-0.5 ${TINT[c.tint]}`}>
              {c.label}
            </li>
          ))}
          {sample ? (
            <li className="rounded-full bg-warn-soft px-3 py-0.5 font-bold">Sample</li>
          ) : null}
        </ul>
      </div>
      <div className="flex flex-[1_1_18rem] flex-wrap items-center justify-between gap-x-5 gap-y-2 sm:flex-[0_1_auto]">
        <p className="min-w-28">
          <strong className="block font-display text-2xl leading-tight">{big}</strong>
          <span className="text-sm text-muted">{small}</span>
        </p>
        <Link
          href={href}
          aria-label={goLabel}
          className="inline-flex min-h-12 min-w-36 items-center justify-center rounded-[14px] border-2 border-navy-muted px-4 font-bold"
        >
          {go}
        </Link>
      </div>
    </li>
  );
}

export const starsText = (avg: number | null, count: number) =>
  avg !== null && count
    ? { big: `${avg.toFixed(1)} of 5`, small: `${count} ${count === 1 ? 'review' : 'reviews'}` }
    : { big: 'No reviews', small: 'yet' };

/** "Cabuyao, Biñan and San Pedro", with "and 4 more" when the list is long. */
export function placeList(cities: string[], max = 4): string {
  if (!cities.length) return 'cities not listed yet';
  const shown = cities.slice(0, max);
  const rest = cities.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
  return shown.length === 1 ? shown[0]! : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}
