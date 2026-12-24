'use server';

import {
  type BillValues,
  type CertificateValues,
  MAX_PHOTO,
  type PhotoKind,
  readTurns,
  type Reply,
  type Turn,
} from '@fn/sunny/sunny';
import { cookies, headers } from 'next/headers';
import { accountDriver } from '../auth';
import { clientIp, hashIp } from '../landing/lead-form';
import { guide } from '../learn/guides';
import { createSupabaseServerClient } from '../supabase/server';
import { toolHref, TOOLS } from '../tools';

/** What Sunny can do now. Everything is off until the key is set as a Supabase secret. */
export interface SunnyStatus {
  chat: boolean;
  photos: boolean;
}
export type SunnyResult<T> = { ok: true; value: T } | { ok: false; message: string };
export interface SunnyAnswer {
  text: string;
  links: { name: string; href: string }[];
}
const withLinks = (r: Reply): SunnyAnswer => ({
  text: r.text,
  links: [
    ...r.tools.flatMap((id) => {
      const t = TOOLS.find((x) => x.id === id);
      return t ? [{ name: t.name, href: toolHref(t) }] : [];
    }),
    ...r.guides.flatMap((id) => {
      const g = guide(id);
      return g ? [{ name: g.title, href: `/learn/${g.id}` }] : [];
    }),
  ],
});
const OFF: SunnyStatus = { chat: false, photos: false };
const no = (message: string) => ({ ok: false, message }) as const;

const TEXT: Record<string, string> = {
  daily_limit: 'That is enough for today. Try again tomorrow, or call VServe Solar.',
  site_limit: 'Sunny is very busy today. Try again tomorrow, or call VServe Solar.',
  busy: 'Sunny is busy right now. Try again in a minute.',
  not_configured: 'Sunny is coming soon.',
};

/** Local browser tests only: the cookie vs_sunny=on stands in for the key. */
async function fake(): Promise<SunnyStatus | null> {
  if (accountDriver() !== 'fake') return null;
  const on = (await cookies()).get('vs_sunny')?.value === 'on';
  return { chat: on, photos: on };
}

async function connection(): Promise<string> {
  return hashIp(
    `sunny:${clientIp(await headers())}`,
    process.env.LEAD_IP_SALT ?? 'local-development-only',
  );
}

async function call<T>(body: Record<string, unknown>): Promise<SunnyResult<T>> {
  try {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.functions.invoke('sunny', { body });
    if (!error) return { ok: true, value: data as T };
    const res = (error as { context?: Response }).context;
    const code = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
    return no(TEXT[code?.error ?? ''] ?? 'Sunny could not answer. Please try again.');
  } catch {
    return no('Sunny could not answer. Please try again.');
  }
}

export async function sunnyStatus(): Promise<SunnyStatus> {
  const f = await fake();
  if (f) return f;
  if (accountDriver() !== 'supabase') return OFF;
  const r = await call<SunnyStatus>({ do: 'status' });
  return r.ok ? { chat: r.value.chat === true, photos: r.value.photos === true } : OFF;
}

export async function askSunny(turns: Turn[]): Promise<SunnyResult<SunnyAnswer>> {
  const clean = readTurns(turns);
  if (!clean) return no('Type a question first.');
  const f = await fake();
  if (f)
    return f.chat
      ? {
          ok: true,
          value: withLinks({
            text: `Sample answer to: ${clean.at(-1)!.text}`,
            tools: ['battery'],
            guides: ['solar-in-a-brownout'],
          }),
        }
      : no(TEXT.not_configured!);
  const r = await call<{ reply: Reply }>({ do: 'chat', conn: await connection(), turns: clean });
  return r.ok ? { ok: true, value: withLinks(r.value.reply) } : r;
}

export async function readPhoto(
  kind: PhotoKind,
  form: FormData,
): Promise<SunnyResult<BillValues & CertificateValues>> {
  const file = form.get('photo');
  if (!(file instanceof File) || !file.size) return no('Choose a photo first.');
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') return no('Use a JPG or PNG photo.');
  const empty = { kwh: null, amountPhp: null, legalName: null, regNo: null };
  const f = await fake();
  if (f)
    return f.photos
      ? {
          ok: true,
          value: { ...empty, kwh: 398, amountPhp: 5994, legalName: 'Araw Solar', regNo: '1234567' },
        }
      : no(TEXT.not_configured!);
  const data = Buffer.from(await file.arrayBuffer()).toString('base64');
  if (data.length > MAX_PHOTO) return no('That photo is too big. Take it again from closer.');
  const r = await call<{ values: Partial<BillValues & CertificateValues> }>({
    do: 'photo',
    kind,
    conn: await connection(),
    mime: file.type,
    data,
  });
  return r.ok ? { ok: true, value: { ...empty, ...r.value.values } } : r;
}
