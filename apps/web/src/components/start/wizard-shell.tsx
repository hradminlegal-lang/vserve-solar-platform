'use client';

import Image, { type StaticImageData } from 'next/image';
import { useSearchParams } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { SunnyTip } from '@/components/site/sunny';
import type { Person } from '@/lib/tools';

const TONE: Record<Person, { soft: string; bar: string }> = {
  customer: { soft: 'bg-sun-soft', bar: 'bg-sun' },
  technician: { soft: 'bg-good-soft', bar: 'bg-good' },
  company: { soft: 'bg-info-soft', bar: 'bg-info' },
};

/**
 * Which screen of a sign-up is showing. It lives in the address (?at=2), so the phone's back button
 * goes back one screen. Nobody can jump ahead of the last screen they reached.
 */
export function useScreens(start: number) {
  const params = useSearchParams();
  const [reached, setReached] = useState(start);
  const asked = params.has('at') ? Number(params.get('at')) : start;
  const at = Number.isInteger(asked) ? Math.max(0, Math.min(asked, reached)) : start;
  const go = useCallback((to: number) => {
    setReached((r) => Math.max(r, to));
    const url = new URL(window.location.href);
    url.searchParams.set('at', String(to));
    window.history.pushState(null, '', url);
  }, []);
  return { at, go };
}

export function WizardShell({
  person,
  photo,
  alt,
  position,
  tip,
  screen,
  step,
  label,
  onBack,
  children,
}: {
  person: Person;
  photo: StaticImageData;
  alt: string;
  position: string;
  tip: string;
  /** Changes with every screen, to move focus and scroll. */
  screen: number | string;
  /** Filled bars, 0 to 4. */
  step: number;
  label: string;
  onBack: (() => void) | null;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    panel.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    const small = window.matchMedia('(max-width: 1023px)').matches;
    if (small) panel.current?.scrollIntoView({ block: 'start' });
    else window.scrollTo({ top: 0 });
  }, [screen]);
  const t = TONE[person];
  return (
    <div className="grid lg:min-h-[calc(100dvh-4rem)] lg:grid-cols-[1fr_1.08fr]">
      <div className="relative flex min-h-44 flex-col justify-end bg-navy p-3 lg:p-8">
        <Image
          src={photo}
          alt={alt}
          fill
          priority
          sizes="(min-width: 1024px) 50vw, 100vw"
          className="object-cover"
          style={{ objectPosition: position }}
        />
        <div className="relative">
          <SunnyTip tone={t.soft}>{tip}</SunnyTip>
        </div>
      </div>
      <div
        ref={panel}
        className="flex min-h-[34rem] max-w-2xl scroll-mt-16 flex-col gap-5 px-4 py-5 lg:px-12 lg:py-10"
      >
        <div className="flex min-h-12 items-center gap-3">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back one step"
              className="inline-flex size-12 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-xl"
            >
              <span aria-hidden>←</span>
            </button>
          ) : null}
          <div className="grid flex-1 grid-cols-4 gap-1.5" aria-hidden>
            {[1, 2, 3, 4].map((n) => (
              <span key={n} className={`h-2 rounded-full ${n <= step ? t.bar : 'bg-line'}`} />
            ))}
          </div>
          <p className="shrink-0 text-sm text-muted">{label}</p>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return (
    <h1
      tabIndex={-1}
      className="font-display text-[clamp(1.8rem,3vw,2.6rem)] leading-tight outline-none"
    >
      {children}
    </h1>
  );
}

/** Three short lines on the welcome screen. */
export function Facts({ items }: { items: [string, string][] }) {
  return (
    <ul className="border-b border-line">
      {items.map(([a, b]) => (
        <li key={a} className="border-t border-line py-3">
          <strong>{a}</strong>
          <br />
          <span className="text-muted">{b}</span>
        </li>
      ))}
    </ul>
  );
}

export function Choice({
  on,
  onPick,
  title,
  text,
  soft = 'aria-pressed:bg-sun-soft',
  center,
}: {
  on: boolean;
  onPick: () => void;
  title: string;
  text?: string;
  soft?: string;
  center?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      className={`min-h-14 rounded-[14px] border-2 border-line bg-surface py-2 aria-pressed:border-navy-muted ${soft} ${center ? 'px-1 text-center' : 'px-4 text-left'}`}
    >
      <strong className="block">{title}</strong>
      {text ? <span className="block">{text}</span> : null}
    </button>
  );
}

export function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="pb-2 font-bold">{legend}</legend>
      {children}
    </fieldset>
  );
}

export const bigButton =
  'inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-[14px] bg-sun px-5 text-lg font-bold text-sun-ink disabled:opacity-60';
export const softButton =
  'inline-flex min-h-14 items-center justify-center rounded-[14px] border-2 border-navy-muted px-5 font-bold';

export function Problem({ text }: { text: string | null }) {
  return (
    <p
      role="alert"
      className={text ? 'rounded-lg bg-bad-soft px-3 py-2 font-bold text-bad' : 'sr-only'}
    >
      {text}
    </p>
  );
}
