'use client';

import { Sheet } from '@vserve/ui';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';

/** Sunny, the helper. For now every door to Sunny says "Coming soon" (owner, 2026-12-24). */
export function SunnyFace({ className = 'size-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={`shrink-0 ${className}`} aria-hidden="true">
      <circle cx="18" cy="18" r="18" fill="#f7a11a" />
      <path
        d="M11 19c1.8 4 5 5.4 7 5.4s5.2-1.4 7-5.4M13 13.5v1.5M23 13.5v1.5"
        fill="none"
        stroke="#0f2a43"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

const linkStyle =
  'inline-flex min-h-12 items-center justify-center rounded-[10px] border border-line px-4 font-bold';

const TOPICS = {
  chat: {
    title: 'Sunny is coming soon',
    body: 'Soon you can ask anything about solar in English, Tagalog or Taglish. For now, these can help:',
  },
  bill: {
    title: 'Reading bills: coming soon',
    body: 'You will take a photo of your bill, and Sunny fills in the kWh and the amount. For now, slide to your usual bill.',
  },
  licence: {
    title: 'Reading licences: coming soon',
    body: 'You will take one photo, and Sunny fills in the type, number and date. For now, type them in.',
  },
  certificate: {
    title: 'Reading certificates: coming soon',
    body: 'You will scan your DTI or SEC paper, and Sunny fills in the name and number. For now, type them in.',
  },
} as const;

export function SunnyButton({
  topic,
  className,
  label,
  children,
}: {
  topic: keyof typeof TOPICS;
  className?: string;
  label?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const t = TOPICS[topic];
  return (
    <>
      <button type="button" className={className} aria-label={label} onClick={() => setOpen(true)}>
        {children}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t.title}>
        <div className="flex flex-col gap-4 text-left text-base font-normal text-ink">
          <div className="flex items-start gap-3">
            <SunnyFace className="size-12" />
            <p>{t.body}</p>
          </div>
          {topic === 'chat' ? (
            <div className="grid gap-2">
              <Link href="/tools" className={linkStyle} onClick={() => setOpen(false)}>
                Open the tools
              </Link>
              <a href="tel:+639175001691" className={linkStyle}>
                Call VServe Solar, 0917 500 1691
              </a>
            </div>
          ) : (
            <button type="button" className={linkStyle} onClick={() => setOpen(false)}>
              OK
            </button>
          )}
        </div>
      </Sheet>
    </>
  );
}

/** A tip from Sunny, shown on the photo in every sign-up step. */
export function SunnyTip({ children, tone }: { children: ReactNode; tone: string }) {
  return (
    <div className={`flex max-w-md items-start gap-3 rounded-2xl px-4 py-3 text-ink ${tone}`}>
      <SunnyFace />
      <p className="self-center">{children}</p>
    </div>
  );
}
