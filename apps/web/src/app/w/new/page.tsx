import { Card } from '@vserve/ui';
import { NewCompanyForm } from '@/components/company/new-company-form';
import { requireSignedIn } from '@/lib/companies/guard';

export const metadata = { title: 'Register your company', robots: { index: false } };

export default async function NewCompanyPage() {
  await requireSignedIn('/w/new');
  return (
    <main id="main" className="mx-auto flex max-w-md flex-col gap-4 px-4 py-6">
      <h1 className="font-display text-2xl font-extrabold">Register your company</h1>
      <p className="text-muted">
        Step 1 of 3. Next you add your details and licensed engineers, then upload documents for
        verification. You become the owner.
      </p>
      <Card>
        <NewCompanyForm />
      </Card>
    </main>
  );
}
