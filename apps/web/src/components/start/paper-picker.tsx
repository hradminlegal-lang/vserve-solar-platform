'use client';

import { useId } from 'react';
import { Icon } from '@/components/site/icon';

const MAX_SIDE = 1600;

/**
 * Phone photos are 3 to 12 MB; a 1600 px copy stays readable and uploads on slow data. PDFs and
 * anything the browser cannot draw are sent as they are.
 */
export async function shrinkPhoto(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 900_000) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

/** A big "take a photo" button. Opens the camera or the gallery on phones, files on computers. */
export function PaperPicker({
  title,
  text,
  file,
  saved,
  onPick,
  soft,
}: {
  title: string;
  text: string;
  file: File | null;
  /** Already on file from an earlier visit. */
  saved: boolean;
  onPick: (f: File) => void;
  soft: string;
}) {
  const id = useId();
  const has = Boolean(file) || saved;
  return (
    <div>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,application/pdf"
        className="peer sr-only"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) onPick(await shrinkPhoto(f));
        }}
      />
      <label
        htmlFor={id}
        className={`flex cursor-pointer items-center gap-4 rounded-2xl border-2 border-dashed border-navy-muted px-4 py-3 peer-focus-visible:outline-3 peer-focus-visible:outline-sun ${soft}`}
      >
        <Icon name={has ? 'check' : 'camera'} />
        <span>
          <strong className="block text-lg">{has ? `${title}: added` : title}</strong>
          {has ? 'Tap to change it.' : text}
        </span>
      </label>
    </div>
  );
}
