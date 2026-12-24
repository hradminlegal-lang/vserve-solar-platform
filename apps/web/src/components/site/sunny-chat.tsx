'use client';

import Link from 'next/link';
import { type FormEvent, useEffect, useRef, useState, useTransition } from 'react';
import { askSunny } from '@/lib/sunny/actions';

interface Line {
  me: boolean;
  text: string;
  links?: { name: string; href: string }[];
}
const START = [
  'Does solar work in a brownout?',
  'Paano ko malalaman kung sulit ang solar?',
  'What should I ask a solar company?',
];

/** The conversation lives in this window only. Closing the page forgets it. */
export function SunnyChat({ onLeave }: { onLeave: () => void }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Newer browsers return a promise here, and an effect must return nothing.
    void end.current?.scrollIntoView({ block: 'nearest' });
  }, [lines, busy]);

  function send(q: string) {
    const ask = q.trim();
    if (!ask || busy) return;
    const next = [...lines, { me: true, text: ask }];
    setLines(next);
    setText('');
    setProblem(null);
    start(async () => {
      const r = await askSunny(next.map(({ me, text: t }) => ({ me, text: t })));
      if (r.ok) setLines([...next, { me: false, ...r.value }]);
      else {
        // Give the words back, so nothing has to be typed again.
        setLines(lines);
        setText(ask);
        setProblem(r.message);
      }
    });
  }
  return (
    <div className="flex max-h-[70dvh] flex-col gap-3 text-left text-base font-normal text-ink">
      <div
        role="log"
        aria-live="polite"
        aria-label="Conversation with Sunny"
        tabIndex={0}
        className="flex min-h-40 flex-1 flex-col gap-3 overflow-y-auto"
      >
        {lines.length ? null : (
          <>
            <p className="self-start rounded-2xl bg-sun-soft px-4 py-3">
              Kumusta! I’m Sunny. Ask me about solar, your bill or brownouts, in English, Tagalog or
              Taglish.
            </p>
            {START.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => send(q)}
                className="min-h-12 self-start rounded-2xl border-2 border-line px-4 py-2 text-left font-bold"
              >
                {q}
              </button>
            ))}
          </>
        )}
        {lines.map((l, i) => (
          <div
            key={i}
            className={`max-w-[88%] rounded-2xl px-4 py-3 ${l.me ? 'self-end bg-navy text-navy-ink' : 'self-start bg-sun-soft'}`}
          >
            <span className="sr-only">{l.me ? 'You: ' : 'Sunny: '}</span>
            <p className="whitespace-pre-line">{l.text}</p>
            {l.links?.length ? (
              <ul className="flex flex-wrap gap-x-4 pt-1">
                {l.links.map((x) => (
                  <li key={x.href}>
                    <Link
                      href={x.href}
                      onClick={onLeave}
                      className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                    >
                      {x.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ))}
        {busy ? <p className="self-start text-muted">Sunny is thinking…</p> : null}
        <div ref={end} />
      </div>
      {problem ? (
        <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2">
          {problem}
        </p>
      ) : null}
      <form
        className="flex gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          send(text);
        }}
      >
        <label className="flex-1">
          <span className="sr-only">Your question for Sunny</span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={600}
            placeholder="Ask about solar"
            autoComplete="off"
            className="min-h-12 w-full rounded-lg border border-line bg-bg px-3 text-base focus-visible:outline-3 focus-visible:outline-sun"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="min-h-12 rounded-[14px] bg-sun px-5 font-bold text-sun-ink disabled:opacity-60"
        >
          Send
        </button>
      </form>
      <p className="text-sm text-muted">
        Sunny is an AI by Google and can be wrong. Do not type your name, address or account number.
        For people 18 and older.
      </p>
    </div>
  );
}
