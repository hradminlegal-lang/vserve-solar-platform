'use client';

import { Input } from '@vserve/ui';
import Link from 'next/link';
import { type FormEvent, useState, useTransition } from 'react';
import { startAgree, startSendCode, startVerifyCode } from '@/lib/start/actions';
import { bigButton, Problem, Title } from './wizard-shell';

/** Who is here when the sign-up opens: nobody, or someone who may still have to agree. */
export interface Visitor {
  signedIn: boolean;
  agreed: boolean;
}

/**
 * Email, consent and the 6-digit code on one screen. `onIn` runs once the person is signed in and
 * has agreed; it returns a problem to show, or null when all is saved.
 */
export function AccountStep({
  visitor,
  title,
  text,
  consent,
  onIn,
}: {
  visitor: Visitor;
  title: string;
  text: string;
  consent: string;
  onIn: () => Promise<string | null>;
}) {
  const [email, setEmail] = useState('');
  const [agree, setAgree] = useState(visitor.agreed);
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'email' | 'code' | 'in'>(visitor.signedIn ? 'in' : 'email');
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, start] = useTransition();

  async function finish() {
    setStage('in');
    setProblem(await onIn());
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    setNote('');
    start(async () => {
      if (stage === 'email') {
        const r = await startSendCode(email, agree);
        if (r.ok) setStage('code');
        else setProblem(r.message);
      } else {
        const r = stage === 'code' ? await startVerifyCode(code, agree) : await startAgree(agree);
        if (r.ok) await finish();
        else setProblem(r.message);
      }
    });
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4">
      <Title>{title}</Title>
      <p className="text-lg text-muted">{text}</p>
      {stage === 'email' ? (
        <Input
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      ) : null}
      {stage === 'code' ? (
        <>
          <p>
            We sent a 6-digit code to <strong>{email}</strong>. It works for one hour.
          </p>
          <Input
            label="Code from the email"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={9}
            value={code}
            autoFocus
            onChange={(e) => setCode(e.target.value)}
            className="text-2xl tracking-[0.2em]"
          />
        </>
      ) : null}
      {stage !== 'code' && !visitor.agreed ? (
        <label className="flex min-h-12 items-start gap-3 py-2">
          <input
            type="checkbox"
            checked={agree}
            onChange={(e) => setAgree(e.target.checked)}
            className="size-6 shrink-0 accent-[var(--vs-sun)]"
          />
          <span>{consent}</span>
        </label>
      ) : null}
      {stage !== 'code' && !visitor.agreed ? (
        <Link
          href="/privacy"
          target="_blank"
          className="inline-flex min-h-12 items-center self-start underline underline-offset-4"
        >
          Read the privacy notice
        </Link>
      ) : null}
      <Problem text={problem} />
      <p role="status" className={note ? 'text-good font-bold' : 'sr-only'}>
        {note}
      </p>
      <div className="mt-auto flex flex-col gap-2 pt-2">
        <button type="submit" disabled={busy} aria-busy={busy} className={bigButton}>
          {busy
            ? 'One moment…'
            : stage === 'email'
              ? 'Email me a code'
              : stage === 'code'
                ? 'Continue'
                : problem
                  ? 'Try again'
                  : 'Save and continue'}
        </button>
        {stage === 'code' ? (
          <div className="flex flex-wrap justify-between gap-x-6">
            <button
              type="button"
              disabled={busy}
              className="min-h-12 underline underline-offset-4"
              onClick={() =>
                start(async () => {
                  const r = await startSendCode(email, agree);
                  setProblem(r.ok ? null : r.message);
                  setNote(r.ok ? 'New code sent.' : '');
                })
              }
            >
              Send a new code
            </button>
            <button
              type="button"
              className="min-h-12 underline underline-offset-4"
              onClick={() => {
                setCode('');
                setProblem(null);
                setNote('');
                setStage('email');
              }}
            >
              Use a different email
            </button>
          </div>
        ) : null}
      </div>
    </form>
  );
}

export const CONSENT =
  'I agree to VServe Solar processing my data as described in the privacy notice, under the Data Privacy Act of 2012.';
