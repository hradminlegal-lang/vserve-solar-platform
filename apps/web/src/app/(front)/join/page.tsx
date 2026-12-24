import { Input } from '@vserve/ui';
import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SunnyTip } from '@/components/site/sunny';
import { SubmitButton } from '@/components/submit-button';
import team from '@/images/team.webp';
import { getAccountService } from '@/lib/auth';
import { sendCodeAction } from '@/lib/auth/actions';
import { START_LINKS } from '@/lib/front/start-links';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Join or sign in', robots: { index: false } };

const ROLES = [
  [START_LINKS.customer, 'Get solar', 'For my home or business', 'hover:bg-sun-soft'],
  [
    START_LINKS.technician,
    'Clean and repair solar',
    'Take paid jobs near me',
    'hover:bg-good-soft',
  ],
  [START_LINKS.company, 'Run my solar company', 'Leads, designs, quotes', 'hover:bg-info-soft'],
] as const;

export default async function JoinPage() {
  const svc = getAccountService();
  if (await svc?.currentUserId()) redirect('/me');
  return (
    <div className="grid lg:min-h-[calc(100dvh-4rem)] lg:grid-cols-[1fr_1.08fr]">
      <div className="relative flex min-h-48 flex-col justify-end bg-navy p-3 lg:p-8">
        <Image
          src={team}
          alt="VServe Solar team members with panels"
          fill
          priority
          sizes="(min-width: 1024px) 50vw, 100vw"
          className="object-cover"
        />
        <div className="relative">
          <SunnyTip tone="bg-sun-soft">
            Welcome! I’m Sunny. Pick what you do and I’ll take you to the right place.
          </SunnyTip>
        </div>
      </div>
      <div className="flex max-w-2xl flex-col gap-6 px-4 py-8 lg:px-12 lg:py-14">
        <h1 className="font-display text-4xl">Join or sign in</h1>
        <section aria-labelledby="new-h" className="flex flex-col gap-3">
          <h2 id="new-h" className="font-bold">
            New here? I want to
          </h2>
          <ul className="flex flex-col gap-3">
            {ROLES.map(([href, title, text, tone]) => (
              <li key={href}>
                <Link
                  href={href}
                  className={`flex min-h-18 items-center justify-between gap-4 rounded-2xl border-2 border-line px-5 py-3 hover:border-navy-muted ${tone}`}
                >
                  <span>
                    <strong className="block text-lg">{title}</strong>
                    {text}
                  </span>
                  <span aria-hidden className="text-xl">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href="/sample"
            className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
          >
            Look inside a sample account first
          </Link>
        </section>
        {svc ? (
          <form
            action={sendCodeAction}
            aria-labelledby="back-h"
            className="flex flex-col gap-3 border-t border-line pt-6"
          >
            <h2 id="back-h" className="font-bold">
              Coming back? Sign in
            </h2>
            <input type="hidden" name="next" value="/me" />
            <Input
              name="email"
              type="email"
              label="Email"
              autoComplete="email"
              inputMode="email"
              help="We email you a 6-digit code. No password to remember."
              required
            />
            <SubmitButton variant="secondary">Email me a code</SubmitButton>
          </form>
        ) : null}
      </div>
    </div>
  );
}
