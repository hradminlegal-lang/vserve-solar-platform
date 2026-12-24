import Link from 'next/link';
import { SolarExplainer } from '@/components/front/solar-explainer';
import { GuideList } from '@/components/learn/guide-list';
import { Words } from '@/components/learn/words';
import { GUIDES, WORDS } from '@/lib/learn/guides';

export const metadata = {
  title: 'Learn solar',
  description: 'Short guides, a moving picture of how solar works, and solar words made simple.',
  alternates: { canonical: '/learn' },
};

export default function LearnPage() {
  return (
    <div className="flex flex-col gap-12">
      <header>
        <h1 className="font-display text-4xl sm:text-5xl">Learn solar</h1>
        <p className="pt-2 text-lg text-muted">Short answers first. Details if you want them.</p>
      </header>
      <section aria-labelledby="how-h" className="flex flex-col gap-4">
        <h2 id="how-h" className="font-display text-3xl">
          See how it works
        </h2>
        <SolarExplainer />
      </section>
      <GuideList
        guides={GUIDES.map(({ id, title, text, who, minutes }) => ({
          id,
          title,
          text,
          who,
          minutes,
        }))}
      />
      <Words words={WORDS} />
      <section className="rounded-3xl bg-sun-soft p-5 sm:p-7">
        <h2 className="font-display text-3xl">Loans and rules that make solar cheaper</h2>
        <p className="py-2 text-lg">
          Each one links to its source and shows the day we checked it.
        </p>
        <Link
          href="/promos"
          className="inline-flex min-h-12 items-center rounded-[14px] bg-sun px-5 font-bold text-sun-ink"
        >
          See promos and rules
        </Link>
      </section>
    </div>
  );
}
