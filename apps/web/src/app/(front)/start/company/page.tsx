import { CompanyStart } from '@/components/start/company-start';
import { visitor } from '@/lib/start/visitor';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Set up your solar company',
  description: 'Leads, roof designs, quotes and projects in one workspace. 4 short steps.',
  alternates: { canonical: '/start/company' },
};

export default async function CompanyStartPage() {
  return <CompanyStart visitor={await visitor()} />;
}
