import { Card, EmptyState, ErrorState, Input } from '@vserve/ui';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { day } from '@/lib/delivery/types';
import { flagAction } from '@/lib/systems/actions';
import { getSystemService } from '@/lib/systems/service';

export const metadata = { title: 'Serial checks' };
export const dynamic = 'force-dynamic';

const line = (x: {
  item: string;
  supplier: string | null;
  city: string | null;
  installer: string | null;
}) =>
  [x.item, x.city, x.installer && `installed by ${x.installer}`, x.supplier && `from ${x.supplier}`]
    .filter(Boolean)
    .join(' · ');

export default async function SerialsPage() {
  const flags = await getSystemService()?.flags();
  if (!flags) return <ErrorState body="System records are not switched on." />;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Serial checks ({flags.length})</h1>
      <p className="text-sm">
        A repeated serial can be a typing mistake, a moved part, or a grey-market or fake item. The
        homeowner hears nothing until you confirm a problem.
      </p>
      {flags.length === 0 ? (
        <EmptyState title="Nothing to check" body="Repeated or odd serial numbers show here." />
      ) : (
        flags.map((f) => (
          <Card key={f.id} className="flex flex-col gap-2 [overflow-wrap:anywhere]">
            <p className="font-bold">
              {f.reason === 'duplicate' ? 'On two systems' : 'Odd format'}:{' '}
              <span className="font-mono">{f.serial}</span>
            </p>
            <p className="text-sm">
              This system: {line(f)} · added {day(f.createdAt)} by{' '}
              {
                { owner: 'the homeowner', handover: 'the installer', service: 'a service visit' }[
                  f.addedBy
                ]
              }
            </p>
            {f.other ? (
              <p className="text-sm">
                Already on: {line(f.other)} · added {day(f.other.addedAt)}
              </p>
            ) : null}
            <ActionForm
              action={flagAction}
              hidden={{ id: f.id, confirm: 'no', back: '/admin/serials' }}
              label={`Clear ${f.serial}`}
            >
              <SubmitButton variant="secondary">No problem</SubmitButton>
            </ActionForm>
            <ActionForm
              action={flagAction}
              hidden={{ id: f.id, confirm: 'yes', back: '/admin/serials' }}
              label={`Confirm ${f.serial}`}
            >
              <Input
                name="note"
                label="What the homeowner should know and do"
                required
                minLength={5}
                maxLength={500}
              />
              <SubmitButton variant="secondary">Confirm and tell the homeowner</SubmitButton>
            </ActionForm>
          </Card>
        ))
      )}
    </div>
  );
}
