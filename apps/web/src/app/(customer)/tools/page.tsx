import { AllTools } from '@/components/site/tools-board';
import { TOOLS } from '@/lib/tools';

export const metadata = {
  title: 'Solar tools',
  description:
    'Free solar tools for homeowners, technicians and solar companies in the Philippines: calculators, roof check, quote checker, jobs, designs and quotes.',
  alternates: { canonical: '/tools' },
};

export default function ToolsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-4xl">Solar tools</h1>
        <p className="text-lg text-muted">
          {TOOLS.length} tools for homeowners, technicians and companies. The labels show who uses
          each one most.
        </p>
      </div>
      <AllTools />
    </div>
  );
}
