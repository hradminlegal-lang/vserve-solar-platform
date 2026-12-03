import { EmptyState } from '@vserve/ui';
import { DEMO_SLUG } from '@/lib/companies/guard';
import { PipelineBoard } from './pipeline-board';

export const metadata = { title: 'Pipeline' };

export default async function PipelinePage({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  if (company === DEMO_SLUG) return <PipelineBoard />;
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Pipeline</h1>
      <EmptyState
        title="No leads yet"
        body="Your lead pipeline arrives with the CRM in prompt 07."
      />
    </div>
  );
}
