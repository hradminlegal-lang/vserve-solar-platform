import { notFound } from 'next/navigation';
import { SurveyApp } from '@/components/survey/survey-app';
import { requireCompany } from '@/lib/companies/guard';
import { getLeadService } from '@/lib/crm';
import { getSurveyService } from '@/lib/survey/service';

export const metadata = { title: 'Site survey', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** Screen W5: site survey on a phone, works offline after the first visit. */
export default async function SurveyPage({
  params,
}: {
  params: Promise<{ company: string; leadId: string }>;
}) {
  const { company: slug, leadId } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/survey/${leadId}`);
  const lead = /^[0-9a-f-]{36}$/i.test(leadId) ? await getLeadService()!.lead(leadId) : null;
  if (!lead || lead.companyId !== company.id) notFound();
  const survey = await getSurveyService()!.get(leadId);
  return (
    <SurveyApp
      slug={slug}
      leadId={leadId}
      leadName={lead.fullName}
      initial={survey}
      canEdit={company.myRole !== 'viewer'}
    />
  );
}
