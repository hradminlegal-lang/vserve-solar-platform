import { ErrorState, formatCentavos, KeyValue, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AnswerForm } from '@/components/board/forms';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { closePostAction, pickAnswerAction, takeBackAction } from '@/lib/board/actions';
import { getBoardService } from '@/lib/board/service';
import {
  type PostAnswer,
  type PostBlock,
  type PostCard,
  postDates,
  postTitle,
} from '@/lib/board/types';
import { WINDOW_TEXT } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';
import { STATUS_TEXT } from '@/lib/services/types';

export const metadata = { title: 'Marketplace post', robots: { index: false } };
export const dynamic = 'force-dynamic';

const link = 'inline-flex min-h-12 items-center font-bold underline underline-offset-4';
const button =
  'inline-flex min-h-14 items-center justify-center rounded-2xl bg-sun px-6 text-lg font-bold text-sun-ink';
const LICENCE: Record<string, string> = {
  'PRC REE': 'PRC electrical engineer',
  'PRC RME': 'PRC master electrician',
  TESDA: 'TESDA certificate',
};

/** For someone who cannot answer: why, and the next step when there is one. */
function Blocked({ why, id }: { why: PostBlock; id: string }) {
  if (why === 'sign_in')
    return (
      <div className="flex flex-col gap-2">
        <Link
          href={`/sign-in?${new URLSearchParams({ next: `/market/${id}` })}`}
          className={button}
        >
          Sign in to answer
        </Link>
        <Link href="/start/technician" className={link}>
          Not a member? Join as a technician
        </Link>
      </div>
    );
  if (why === 'not_technician')
    return (
      <div className="flex flex-col gap-2">
        <p>Only technicians that VServe checked can answer.</p>
        <Link href="/start/technician" className={button}>
          Join as a technician
        </Link>
      </div>
    );
  const text: Record<Exclude<PostBlock, 'sign_in' | 'not_technician'>, string> = {
    own: 'This is your own company’s post.',
    not_checked: 'VServe checks your licence first. You can answer after that.',
    sample: 'This is a sample. It shows how the marketplace looks, so it cannot be answered.',
    closed: 'This post is closed.',
    full: 'Someone is already picked.',
    enough: 'This post has enough prices already.',
  };
  return <WarningBanner title={text[why]} />;
}

function AnswerRow({ a, p }: { a: PostAnswer; p: PostCard }) {
  const facts = [
    a.ratingAvg !== null && a.ratingCount
      ? `${a.ratingAvg.toFixed(1)} of 5 (${a.ratingCount})`
      : 'No reviews yet',
    `${a.jobsDone} finished ${a.jobsDone === 1 ? 'job' : 'jobs'}`,
    a.licenceType ? LICENCE[a.licenceType] : 'ID checked',
    a.distanceKm !== null ? `about ${a.distanceKm} km away` : null,
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-t border-line py-4">
      <div className="min-w-0 flex-[1_1_14rem]">
        <h3 className="text-xl font-bold">
          {a.listed ? (
            <Link href={`/technicians/${a.technicianId}`} className="underline underline-offset-4">
              {a.name}
            </Link>
          ) : (
            a.name
          )}
        </h3>
        <p className="text-muted">{facts.join(', ')}</p>
        {a.note ? <p className="pt-1">“{a.note}”</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <p>
          <strong className="block font-display text-2xl leading-tight">
            {formatCentavos(a.dayPriceCentavos)}
          </strong>
          {p.days > 1 ? (
            <span className="text-sm text-muted">
              a day, {formatCentavos(a.totalCentavos)} in all
            </span>
          ) : null}
        </p>
        {a.picked && a.bookingId ? (
          <Link
            href={`/me/bookings/${a.bookingId}`}
            className="inline-flex min-h-12 items-center rounded-[14px] bg-good-soft px-4 font-bold"
          >
            {a.bookingStatus === 'pending_payment'
              ? 'Pay to confirm'
              : a.bookingStatus
                ? STATUS_TEXT[a.bookingStatus]
                : 'Picked'}
          </Link>
        ) : p.status === 'open' && p.placesLeft > 0 ? (
          <ActionForm
            action={pickAnswerAction}
            hidden={{ answer: a.id, post: p.id }}
            label={`Pick ${a.name}`}
          >
            <SubmitButton>Pick {a.name}</SubmitButton>
          </ActionForm>
        ) : null}
      </div>
    </li>
  );
}

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const svc = getBoardService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  const p = await svc.post(id);
  if (!p) notFound();
  const answers = p.mine ? await svc.answers(p.id) : [];
  const photo = p.photoPath
    ? (await getMarketService()?.signedUrls([p.photoPath]))?.[p.photoPath]
    : undefined;
  const back = p.home ? 'repairs' : 'jobs';
  const total = p.techDayCentavos !== null ? p.techDayCentavos * p.days : null;
  const picked = p.people - p.placesLeft;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <Link href={`/market?show=${back}`} className={link}>
        Back to {p.home ? 'repairs' : 'jobs'}
      </Link>
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-3xl leading-tight sm:text-4xl">
          {postTitle(p)} in {p.city}
        </h1>
        <p className="text-lg text-muted">
          {p.home ? 'Posted by a homeowner' : `Posted by ${p.company}`}
          {p.distanceKm !== null ? `, about ${p.distanceKm} km from you` : ''}
        </p>
        <ul className="flex flex-wrap gap-2 text-sm">
          {p.sample ? (
            <li className="rounded-full bg-warn-soft px-3 py-0.5 font-bold">Sample</li>
          ) : null}
          {/* Nobody checked a sample company, so the page does not say so. */}
          {p.home || p.sample ? null : (
            <li className="rounded-full bg-good-soft px-3 py-0.5 font-bold">
              Company checked by VServe
            </li>
          )}
          {p.mine && p.home ? (
            <li className="rounded-full bg-sunken px-3 py-0.5">
              {p.onBoard ? 'Shown in the marketplace' : 'Only checked technicians see it'}
            </li>
          ) : null}
        </ul>
      </header>

      {p.status === 'removed' ? (
        <WarningBanner tone="bad" title="VServe took this post down">
          {p.removedNote}
        </WarningBanner>
      ) : p.status === 'closed' ? (
        <WarningBanner title="This post is closed." />
      ) : null}

      {p.techDayCentavos !== null && !p.mine ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-good-soft px-5 py-4">
          <p>
            You get{p.days > 1 ? `, for ${p.days} days` : ''}
            <strong className="block font-display text-4xl leading-tight text-good">
              {formatCentavos(total!)}
            </strong>
          </p>
          {p.days > 1 ? <p>{formatCentavos(p.techDayCentavos)} a day</p> : null}
        </div>
      ) : null}

      {p.details ? (
        <p className="whitespace-pre-line text-lg">{p.details}</p>
      ) : (
        <p className="text-muted">
          Only technicians that VServe checked see what is wrong and the barangay.
        </p>
      )}
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- a private photo with a short-lived link
        <img
          src={photo}
          alt="Photo of the problem, from the owner"
          loading="lazy"
          className="max-h-96 w-full rounded-2xl object-cover"
        />
      ) : null}
      <KeyValue
        items={[
          {
            label: p.days > 1 ? 'Dates' : 'Date',
            value:
              p.days > 1
                ? `${postDates(p.startDate, p.days)}, starts in the ${p.visitWindow}`
                : `${postDates(p.startDate, 1)}, ${WINDOW_TEXT[p.visitWindow].toLowerCase()}`,
          },
          { label: 'Place', value: [p.barangay, p.city, p.province].filter(Boolean).join(', ') },
          { label: 'System size', value: `${p.kwp} kWp` },
          ...(p.home ? [] : [{ label: 'People', value: `${picked} of ${p.people} found` }]),
          ...(p.mine && p.dayPriceCentavos !== null
            ? [
                {
                  label: 'You pay',
                  value: `${formatCentavos(p.dayPriceCentavos)} a day for each person`,
                },
              ]
            : []),
        ]}
      />

      {p.mine ? (
        <section aria-labelledby="ans-h" className="flex flex-col gap-3">
          <h2 id="ans-h" className="font-display text-2xl">
            {answers.length === 0
              ? 'Nobody answered yet'
              : `${answers.length} ${answers.length === 1 ? 'technician' : 'technicians'} answered`}
          </h2>
          {answers.length ? (
            <>
              <ul className="border-b border-line">
                {answers.map((a) => (
                  <AnswerRow key={a.id} a={a} p={p} />
                ))}
              </ul>
              <p className="rounded-2xl bg-good-soft px-5 py-4">
                <strong className="block">You pay only after you pick.</strong>
                VServe holds the money until you approve the work. Lowest price first. Nobody can
                pay to be higher.
              </p>
            </>
          ) : (
            <p className="text-muted">We tell you when a technician answers.</p>
          )}
          {p.status === 'open' ? (
            <ActionForm action={closePostAction} hidden={{ post: p.id }} label="Close this post">
              <SubmitButton variant="secondary">Close this post</SubmitButton>
            </ActionForm>
          ) : null}
        </section>
      ) : p.myAnswer?.picked ? (
        <WarningBanner tone="good" title="They picked you">
          <Link href="/technicians/jobs" className="font-bold underline underline-offset-4">
            See your jobs
          </Link>
        </WarningBanner>
      ) : p.blocked && !(p.myAnswer && p.blocked === 'enough') ? (
        <Blocked why={p.blocked} id={p.id} />
      ) : (
        <section aria-labelledby="your-h" className="flex flex-col gap-4">
          <h2 id="your-h" className="font-display text-2xl">
            {p.myAnswer ? 'Your answer is sent' : 'Can you do it?'}
          </h2>
          <AnswerForm
            post={p.id}
            fixed={p.dayPriceCentavos !== null}
            perDay={p.days > 1}
            mine={p.myAnswer}
          />
          {p.myAnswer ? (
            <ActionForm action={takeBackAction} hidden={{ post: p.id }} label="Take my answer back">
              <SubmitButton variant="secondary">Take my answer back</SubmitButton>
            </ActionForm>
          ) : null}
          <p className="rounded-2xl bg-sun-soft px-5 py-4">
            <strong className="block">What happens next</strong>
            They see your profile and stars. If they pick you, they pay VServe first. Then you see
            the address and phone number. You can take your answer back until they pick you.
          </p>
        </section>
      )}
    </div>
  );
}
