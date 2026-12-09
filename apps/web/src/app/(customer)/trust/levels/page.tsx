import { Badge, Card } from '@vserve/ui';

export const metadata = {
  title: 'What the company levels mean',
  description: 'How VServe checks solar companies: Registered business, Verified and Pro.',
  alternates: { canonical: '/trust/levels' },
};

/** docs/trust.md, verification levels. Keep this page in step with that table. */
export default function LevelsPage() {
  return (
    <article className="mx-auto flex max-w-prose flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">What the company levels mean</h1>
      <p>VServe staff check documents by hand. Companies cannot set their own level.</p>
      <section id="basic" className="scroll-mt-16">
        <Card className="flex flex-col gap-1">
          <h2 className="font-bold">Registered business</h2>
          <p>
            The company signed in with a verified email and showed the owner&apos;s government ID
            and its DTI or SEC registration.
          </p>
        </Card>
      </section>
      <section id="verified" className="scroll-mt-16">
        <Card className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 font-bold">
            <Badge kind="verified" />
          </h2>
          <p>
            Everything above, plus a valid business permit, a named PRC Registered Electrical
            Engineer or Registered Master Electrician with a licence number, and 3 completed jobs
            with photos.
          </p>
        </Card>
      </section>
      <section id="pro" className="scroll-mt-16">
        <Card className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 font-bold">
            <Badge kind="pro" />
          </h2>
          <p>
            Everything above, plus liability insurance, 20 completed jobs through VServe, a rating
            of 4.5 or more, and a typical reply to new requests within 24 hours.
          </p>
        </Card>
      </section>
      <p className="text-sm text-muted">
        When a permit, licence or insurance expires, the level drops until the company uploads the
        renewed document.
      </p>
    </article>
  );
}
