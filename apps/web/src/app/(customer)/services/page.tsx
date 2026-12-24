import { Card, formatCentavos } from '@vserve/ui';
import Link from 'next/link';
import { kwpTierText } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';

export const metadata = {
  title: 'Solar panel cleaning and service',
  description:
    'Book panel cleaning by a checked technician near you. Pay online; the technician is paid only after you approve the work.',
};

export default async function ServicesPage() {
  const tiers = (await getMarketService()?.priceTable()) ?? [];
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Solar panel service</h1>
      <p className="text-muted">
        Book a checked technician near you. You pay online first. The technician is paid only after
        you approve the work.
      </p>

      <Card className="flex flex-col gap-3">
        <h2 className="font-bold">Choose your technician</h2>
        <p className="text-sm">
          See who works near you, what they do and how many jobs they finished here. Ask one, and
          pay only after they say yes.
        </p>
        <Link
          href="/technicians"
          className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
        >
          See technicians
        </Link>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="font-bold">Panel cleaning</h2>
        {tiers.length === 0 ? (
          <p className="text-sm text-muted">Prices are not published yet.</p>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">Panel cleaning price by system size</caption>
            <thead>
              <tr className="text-left text-muted">
                <th scope="col" className="py-1 font-normal">
                  System size
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Price
                </th>
              </tr>
            </thead>
            <tbody>
              {tiers.map((t, i) => (
                <tr key={t.maxKwp} className="border-t border-line">
                  <td className="py-2">{kwpTierText(tiers, i)}</td>
                  <td className="py-2 text-right font-bold tabular-nums">
                    {formatCentavos(t.priceCentavos)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-xs text-muted">
          Bigger systems: book anyway and VServe sends you a price.
        </p>
        <Link
          href="/services/book?service=cleaning"
          className="inline-flex min-h-12 items-center justify-center rounded-[10px] border border-sun px-4 font-bold"
        >
          Book with the first one free
        </Link>
      </Card>

      <Card className="flex flex-col gap-2">
        <h2 className="font-bold">Inspection or inverter diagnostics</h2>
        <p className="text-sm text-muted">
          Tell us about the system. VServe sends you a price before you pay.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/services/book?service=inspection"
            className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
          >
            Ask for an inspection price
          </Link>
          <Link
            href="/services/book?service=diagnostics"
            className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
          >
            Ask for a diagnostics price
          </Link>
        </div>
      </Card>

      <Card className="flex flex-col gap-2">
        <h2 className="font-bold">How it works</h2>
        <p className="text-sm">
          <strong>You choose:</strong> ask a technician. They answer within 24 hours. You pay, and
          the job is confirmed.
        </p>
        <p className="text-sm">
          <strong>First one free:</strong> you pay, and the first technician near you to accept gets
          the job.
        </p>
        <ol className="list-decimal pl-5 text-sm leading-6">
          <li>They take photos before and after, and tick a checklist.</li>
          <li>You approve the work, or tell us about a problem.</li>
          <li>Paid already? Cancel for a full refund until a technician accepts.</li>
        </ol>
      </Card>

      <p className="text-sm">
        Are you a technician?{' '}
        <Link
          href="/technicians/apply"
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          Apply to take jobs
        </Link>
      </p>
    </div>
  );
}
