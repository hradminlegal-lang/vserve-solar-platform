import { RoofCheck } from '@/components/roof/roof-check';

export const metadata = {
  title: 'Free roof check',
  description:
    'See how many solar panels fit your roof and how much power they can make, from satellite data. Free, for homes in the Philippines.',
  alternates: { canonical: '/roof-check' },
};

export default function RoofCheckPage() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <div>
        <h1 className="font-display text-2xl font-extrabold">Roof check</h1>
        <p className="text-muted">
          Find your house and see how many panels fit. It is an estimate; a company confirms it on
          site.
        </p>
      </div>
      {/* This key is public by design: Google only accepts it from our own web address. */}
      <RoofCheck mapsKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY?.trim() || null} />
    </div>
  );
}
