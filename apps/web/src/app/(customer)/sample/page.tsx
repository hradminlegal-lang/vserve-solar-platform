import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import electrician from '@/images/electrician.webp';
import house from '@/images/house.webp';
import mounting from '@/images/mounting.webp';
import { SAMPLE_PEOPLE } from '@/lib/sample/data';
import { PEOPLE, type Person } from '@/lib/tools';

export const metadata = {
  title: 'Sample accounts',
  description: 'Look inside a customer, technician and company account. No sign-up needed.',
  alternates: { canonical: '/sample' },
  robots: { index: false },
};

const CARD: Record<Person, { photo: StaticImageData; tone: string; text: string }> = {
  customer: {
    photo: house,
    tone: 'bg-sun-soft',
    text: 'Three offers side by side, scored. One of them is risky. Can you see why?',
  },
  technician: {
    photo: electrician,
    tone: 'bg-good-soft',
    text: 'A job today, a crew offer to answer, open jobs nearby, and what he earned.',
  },
  company: {
    photo: mounting,
    tone: 'bg-info-soft',
    text: 'Who to call first, quotes waiting for a yes, and the crew he hired.',
  },
};

export default function SamplesPage() {
  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="font-display text-4xl sm:text-5xl">Look inside first</h1>
        <p className="max-w-[62ch] pt-2 text-lg text-muted">
          Open a sample account and tap around. The people, quotes and jobs are made up, and nothing
          you do here is saved.
        </p>
      </header>
      <ul className="grid gap-5 md:grid-cols-3">
        {PEOPLE.map((p) => (
          <li key={p}>
            <Link
              href={`/sample/${p}`}
              className={`group flex h-full flex-col overflow-hidden rounded-3xl ${CARD[p].tone}`}
            >
              <Image
                src={CARD[p].photo}
                alt=""
                sizes="(min-width: 768px) 360px, 100vw"
                className="h-40 w-full object-cover"
              />
              <span className="flex flex-1 flex-col gap-2 p-5">
                <strong className="font-display text-3xl leading-tight font-normal">
                  {SAMPLE_PEOPLE[p].name}’s account
                </strong>
                <span className="font-bold">{SAMPLE_PEOPLE[p].full}</span>
                <span>{CARD[p].text}</span>
                <strong className="mt-auto pt-2 group-hover:underline">Open it</strong>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
