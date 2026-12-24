import { WarningBanner } from '@vserve/ui';
import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import { SubmitButton } from '@/components/submit-button';
import electrician from '@/images/electrician.webp';
import house from '@/images/house.webp';
import mounting from '@/images/mounting.webp';
import { getAccountService } from '@/lib/auth';
import { isSamplePerson } from '@/lib/demo';
import { openSampleAction } from '@/lib/sample/open';
import { PEOPLE, type Person } from '@/lib/tools';

export const metadata = { title: 'Open a sample account', robots: { index: false } };

const CARD: Record<
  Person,
  { photo: StaticImageData; tone: string; title: string; button: string; tries: string[] }
> = {
  customer: {
    photo: house,
    tone: 'bg-sun-soft',
    title: 'Customer',
    button: 'Open as a customer',
    tries: [
      'Compare three offers in “My proposal requests”.',
      'In Market, open “Repair in Biñan” and see two prices.',
    ],
  },
  technician: {
    photo: electrician,
    tone: 'bg-good-soft',
    title: 'Technician',
    button: 'Open as a technician',
    tries: [
      'Answer the customer who is waiting.',
      'In Market, offer to do “Installation crew, 4 people in Biñan”.',
    ],
  },
  company: {
    photo: mounting,
    tone: 'bg-info-soft',
    title: 'Solar company',
    button: 'Open as a company',
    tries: [
      'See who to call first, the quotes and the projects.',
      'In Market, open Customers and take the one in Cabuyao.',
    ],
  },
};

export default async function OpenSamplePage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { key } = await params;
  const svc = getAccountService();
  if (!(await svc?.sampleLinkOpen(key)))
    return (
      <div className="flex max-w-xl flex-col items-start gap-4">
        <h1 className="font-display text-4xl sm:text-5xl">This link has ended</h1>
        <p className="text-lg text-muted">
          Ask the person who sent it for a new one. You can still look inside a sample account
          without signing in.
        </p>
        <Link
          href="/sample"
          className="inline-flex min-h-12 items-center rounded-[10px] bg-sun px-5 font-bold text-sun-ink"
        >
          Look inside
        </Link>
      </div>
    );
  const me = await svc!.getAccount();
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-4xl sm:text-5xl">Open a sample account</h1>
        <p className="max-w-[62ch] text-lg text-muted">
          Tap one. There is no code and no password. To try another, open this link again.
        </p>
        <p className="max-w-[62ch]">
          <strong>What you do is saved, and everyone with this link sees it.</strong> Please do not
          type real names, phone numbers or addresses.
        </p>
      </header>
      {(await searchParams).error ? (
        <WarningBanner tone="bad" title="That did not open. Please try again." />
      ) : null}
      {me && !isSamplePerson(me.id) ? (
        <WarningBanner title="You are signed in with your own account. Opening a sample signs you out of it here." />
      ) : null}
      <ul className="grid gap-5 md:grid-cols-3">
        {PEOPLE.map((p) => (
          <li key={p} className={`flex flex-col overflow-hidden rounded-3xl ${CARD[p].tone}`}>
            <Image
              src={CARD[p].photo}
              alt=""
              sizes="(min-width: 768px) 360px, 100vw"
              className="h-36 w-full object-cover"
            />
            <div className="flex flex-1 flex-col gap-3 p-5">
              <h2 className="font-display text-3xl leading-tight">{CARD[p].title}</h2>
              <ul className="flex list-disc flex-col gap-1 pl-5">
                {CARD[p].tries.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
              <form action={openSampleAction} className="mt-auto pt-2">
                <input type="hidden" name="key" value={key} />
                <input type="hidden" name="person" value={p} />
                <SubmitButton fullWidth>{CARD[p].button}</SubmitButton>
              </form>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
