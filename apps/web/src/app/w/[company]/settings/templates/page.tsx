import { Card, EmptyState, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { TemplateForm } from '@/components/crm/template-form';
import { requireCompany } from '@/lib/companies/guard';
import { getLeadService } from '@/lib/crm';
import { deleteTemplateAction } from '@/lib/crm/template-actions';

export const metadata = { title: 'Message templates', robots: { index: false } };

const CHANNEL = { sms: 'SMS', email: 'Email', viber: 'Viber', messenger: 'Messenger' } as const;

export default async function TemplatesPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/settings/templates`);
  const templates = await getLeadService()!.templates(company.id);
  const manager = company.myRole === 'owner' || company.myRole === 'admin';
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <Link
        href={`/w/${slug}/settings`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Company settings
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Message templates</h1>
      <p className="text-muted">Your team picks these on a lead to write messages faster.</p>
      {!manager ? (
        <WarningBanner title="View only">
          Only the owner or an admin can change templates.
        </WarningBanner>
      ) : null}

      {templates.length === 0 ? (
        <EmptyState
          title="No templates yet"
          body="Add a first reply, a site visit reminder and a follow-up."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {templates.map((t) => (
            <li key={t.id}>
              <Card className="flex flex-col gap-3">
                <h2 className="font-bold">
                  {t.name} <span className="font-normal text-muted">· {CHANNEL[t.channel]}</span>
                </h2>
                {manager ? (
                  <>
                    <TemplateForm slug={slug} companyId={company.id} template={t} />
                    <form action={deleteTemplateAction}>
                      <input type="hidden" name="slug" value={slug} />
                      <input type="hidden" name="companyId" value={company.id} />
                      <input type="hidden" name="id" value={t.id} />
                      <button
                        type="submit"
                        className="min-h-12 rounded-[10px] px-4 font-bold text-bad underline underline-offset-4"
                        aria-label={`Delete ${t.name}`}
                      >
                        Delete
                      </button>
                    </form>
                  </>
                ) : (
                  <p className="whitespace-pre-wrap">{t.body}</p>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      {manager ? (
        <Card as="section">
          <h2 className="mb-3 text-lg font-bold">New template</h2>
          <TemplateForm slug={slug} companyId={company.id} />
        </Card>
      ) : null}
    </div>
  );
}
