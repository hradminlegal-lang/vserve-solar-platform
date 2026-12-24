'use client';

import type { BillValues, CertificateValues, PhotoKind } from '@fn/sunny/sunny';
import { useId, useState, useTransition } from 'react';
import { Icon } from '@/components/site/icon';
import { SunnyButton, useSunny } from '@/components/site/sunny';
import { readPhoto } from '@/lib/sunny/actions';
import { shrinkPhoto } from './paper-picker';

/** Reads a photo with Sunny and fills in the form. Says "Coming soon" until photos are switched on. */
export function SunnyPhoto({
  kind,
  title,
  className,
  onRead,
}: {
  kind: PhotoKind;
  title: string;
  className: string;
  /** Fills in what was read, and returns the sentence to show. */
  onRead: (v: BillValues & CertificateValues) => string;
}) {
  const id = useId();
  const on = useSunny(true)?.photos ?? false;
  const [said, setSaid] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const look = `flex items-center gap-4 rounded-2xl border-2 border-dashed px-4 py-3 text-left ${className}`;
  if (!on)
    return (
      <SunnyButton topic={kind} className={look}>
        <Icon name="camera" />
        <span>
          <strong className="block text-lg">{title}</strong>
          Coming soon
        </span>
      </SunnyButton>
    );
  return (
    <div>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png"
        disabled={busy}
        className="peer sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setSaid(null);
          start(async () => {
            const form = new FormData();
            form.set('photo', await shrinkPhoto(f));
            const r = await readPhoto(kind, form);
            setSaid(r.ok ? onRead(r.value) : r.message);
          });
        }}
      />
      <label
        htmlFor={id}
        className={`cursor-pointer peer-focus-visible:outline-3 peer-focus-visible:outline-sun ${look}`}
      >
        <Icon name="camera" />
        <span>
          <strong className="block text-lg">{busy ? 'Reading your photo…' : title}</strong>
          Google’s AI reads it. VServe does not keep the photo.
        </span>
      </label>
      <p role="status" className={said ? 'pt-2 font-bold' : 'sr-only'}>
        {said}
      </p>
    </div>
  );
}
