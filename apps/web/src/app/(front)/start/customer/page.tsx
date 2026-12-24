import { CustomerStart } from '@/components/start/customer-start';
import { assumptionsLine, billEstimates } from '@/lib/front/estimates';
import { BILL_MAX, BILL_MIN } from '@/lib/front/slider';
import { loadCalcSettings } from '@/lib/settings';
import { visitor } from '@/lib/start/visitor';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Get solar',
  description: 'See the size, price and savings of solar for your home in 4 short steps.',
  alternates: { canonical: '/start/customer' },
};

export default async function CustomerStartPage({
  searchParams,
}: {
  searchParams: Promise<{ bill?: string | string[] }>;
}) {
  const raw = Number((await searchParams).bill);
  const [settings, who] = await Promise.all([loadCalcSettings(), visitor()]);
  return (
    <CustomerStart
      rows={billEstimates(settings)}
      assumptions={assumptionsLine(settings)}
      bill={raw >= BILL_MIN && raw <= BILL_MAX ? raw : null}
      visitor={who}
    />
  );
}
