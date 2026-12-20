import { Card, EmptyState, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { BASIS_LABEL, CATEGORY_LABEL } from '@/components/studio/bom-labels';
import { BomRuleForm } from '@/components/studio/bom-rule-form';
import { requireCompany } from '@/lib/companies/guard';
import { ROOF_TYPE_LABEL } from '@/lib/studio/content';
import { deleteBomRuleAction } from '@/lib/studio/parts-actions';
import { getStudioService } from '@/lib/studio/service';

export const metadata = { title: 'Parts rules', robots: { index: false } };

/** Company parts rules: how many of each mounting, cable, protection and labour item a design needs. */
export default async function PartsRulesPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/settings/parts`);
  const rules = await getStudioService()!.bomRules(company.id);
  const manager = company.myRole === 'owner' || company.myRole === 'admin';
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <Link
        href={`/w/${slug}/settings`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Company settings
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Parts rules</h1>
      <p className="text-muted">
        The parts list of every design uses these. Panels, inverters, batteries and string fuses
        come from the design itself. Add your mounting kit, cables, protection devices and labour
        here, for example &ldquo;Mid clamp, 2 for each panel, metal roofs&rdquo; or &ldquo;PV cable
        4 mm², 2.2 m for each metre of DC run&rdquo;.
      </p>
      {!manager ? (
        <WarningBanner title="View only">
          Only the owner or an admin can change parts rules.
        </WarningBanner>
      ) : null}
      {rules.length === 0 ? (
        <EmptyState
          title="No parts rules yet"
          body="Designs list only the equipment until you add rules."
        />
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Parts rules">
          {rules.map((r) => (
            <li
              key={r.id}
              className="flex items-center justify-between gap-2 rounded-[10px] border border-line p-3"
            >
              <span>
                <strong>{r.item}</strong>: {r.qtyPer} {r.unit} for each {BASIS_LABEL[r.basis]}
                <span className="text-sm text-muted">
                  {' '}
                  · {CATEGORY_LABEL[r.category]} ·{' '}
                  {r.roofType
                    ? ROOF_TYPE_LABEL[r.roofType as keyof typeof ROOF_TYPE_LABEL]
                    : 'any roof'}
                  {r.roundUp ? ' · rounded up' : ''}
                </span>
              </span>
              {manager ? (
                <form action={deleteBomRuleAction}>
                  <input type="hidden" name="slug" value={slug} />
                  <input type="hidden" name="id" value={r.id} />
                  <button
                    type="submit"
                    className="min-h-12 px-2 font-bold text-bad underline underline-offset-4"
                    aria-label={`Delete ${r.item}`}
                  >
                    Delete
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {manager ? (
        <Card as="section" aria-label="Add a parts rule">
          <BomRuleForm slug={slug} />
        </Card>
      ) : null}
    </div>
  );
}
