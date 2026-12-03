import { redirect } from 'next/navigation';
import { DEMO_SLUG } from '@/lib/companies/guard';

export default async function WorkspaceHome({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  // Real companies start on settings until the CRM (prompt 07) gives them a pipeline.
  redirect(company === DEMO_SLUG ? `/w/${company}/pipeline` : `/w/${company}/settings`);
}
