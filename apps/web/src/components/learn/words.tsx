'use client';

import { useState } from 'react';

/** Solar words, in English or Tagalog. */
export function Words({ words }: { words: { word: string; en: string; tl: string }[] }) {
  const [tl, setTl] = useState(false);
  return (
    <section aria-labelledby="words-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="words-h" className="font-display text-3xl">
          Solar words, made simple
        </h2>
        <button
          type="button"
          onClick={() => setTl(!tl)}
          className="min-h-12 rounded-[14px] border-2 border-navy-muted px-4 font-bold"
        >
          {tl ? 'Show in English' : 'Ipakita sa Tagalog'}
        </button>
      </div>
      <dl className="grid gap-x-10 sm:grid-cols-2 lg:grid-cols-4">
        {words.map((w) => (
          <div key={w.word} className="border-t border-line py-4">
            <dt className="text-lg font-bold">{w.word}</dt>
            <dd lang={tl ? 'tl' : 'en'}>{tl ? w.tl : w.en}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
