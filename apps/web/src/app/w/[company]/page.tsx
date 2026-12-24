import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextStep, Numbers } from '@/components/home/parts';
import { AllTools, BestTools } from '@/components/site/tools-board';
import mounting from '@/images/mounting.webp';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { getCrmService } from '@/lib/crm';
import { OPEN_STAGES } from '@/lib/crm/dashboard';
import { slaState } from '@/lib/crm/stages';
import { companyBest, companyRoad } from '@/lib/home/road';
import { getQuoteService } from '@/lib/quotes/service';
import { getRequestService } from '@/lib/requests/service';
import { FIRST_GOAL_COOKIE } from '@/lib/start/cookies';
import { TOOLS } from '@/lib/tools';
import { getVerificationService } from '@/lib/verification';
import { LEVEL_DOCS, LEVEL_LABELS } from '@/lib/verification/rules';

export const metadata = { title: 'Today', robots: { index: false } };

/** The company dashboard: one next step, today's numbers, and every tool. */
export default async function WorkspaceHome({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG) redirect(`/w/${slug}/pipeline`);
  const { svc, company } = await requireCompany(slug);
  const manages = ['owner', 'admin'].includes(company.myRole);
  const sells = manages || company.myRole === 'sales';
  const crm = getCrmService()!;
  const [leads, pipeline, quotes, team, cards, docs] = await Promise.all([
    crm.board(company.id, {}),
    crm.settings(company.id),
    getQuoteService()?.forCompany(company.id) ?? [],
    svc.team(company.id),
    getRequestService()?.cards(company.id) ?? [],
    manages ? (getVerificationService()?.documents(company.id) ?? []) : [],
  ]);
  const now = new Date();
  const open = leads.filter((l) => OPEN_STAGES.includes(l.stage));
  const late = open.filter(
    (l) =>
      slaState(l.stage, new Date(l.stageChangedAt), now, pipeline.slaHours, pipeline.workingHours)
        .overdue,
  );
  const waiting = cards.filter((c) => c.status === 'offered').length;
  const sent = new Set(
    docs.filter((d) => d.status === 'pending' || d.status === 'approved').map((d) => d.docType),
  );
  const road = companyRoad(slug, {
    papers:
      company.verificationLevel !== 'unverified' || LEVEL_DOCS.basic.every((d) => sent.has(d)),
    leads: leads.length,
    quotes: quotes.length,
    team: team.length,
    requests: waiting,
    manages,
    sells,
  });
  const first = (await cookies()).get(FIRST_GOAL_COOKIE)?.value;
  const w = `/w/${slug}`;
  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-10 py-2">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h1 className="font-display text-4xl">Today</h1>
          <p className="text-muted">
            Level: <strong className="text-ink">{LEVEL_LABELS[company.verificationLevel]}</strong>
          </p>
        </div>
        <NextStep
          person="company"
          road={road}
          photo={mounting}
          alt="Installers in harnesses fixing solar rails to a metal frame"
          position="45% 50%"
        />
        <Numbers
          items={[
            { value: String(waiting), label: 'customer requests waiting', href: `${w}/requests` },
            { value: String(open.length), label: 'open leads', href: `${w}/pipeline` },
            { value: String(late.length), label: 'leads overdue', href: `${w}/pipeline` },
            {
              value: String(quotes.filter((q) => q.status === 'sent').length),
              label: 'proposals waiting for a yes',
              href: `${w}/quotes`,
            },
          ]}
        />
      </div>
      <BestTools
        person="company"
        company={slug}
        tools={companyBest(TOOLS, first)}
        title="Best tools for you"
        note={
          first ? 'What you asked for first comes first.' : 'Picked for solar companies like yours.'
        }
      />
      <AllTools person="company" company={slug} heading="All tools" />
    </div>
  );
}
