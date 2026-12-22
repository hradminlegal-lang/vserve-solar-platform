import { Card, EmptyState, ErrorState, Input, Select } from '@vserve/ui';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { TextArea } from '@/components/crm/lead/text-area';
import { grantCreditsAction, moderateReviewAction } from '@/lib/requests/actions';
import { getRequestService } from '@/lib/requests/service';
import { setVserveCompanyAction } from '@/lib/market/actions';
import { getMarketService } from '@/lib/market/service';

export const metadata = { title: 'Marketplace' };
export const dynamic = 'force-dynamic';

const FLAG: Record<string, string> = {
  contact_or_link: 'contact details or a link',
  profanity: 'bad language',
  duplicate_text: 'same text as another review',
  new_account: 'account under 7 days old',
  open_dispute: 'a dispute on this project is open',
};

export default async function MarketplaceAdminPage() {
  const svc = getRequestService();
  if (!svc) return <ErrorState body="The marketplace is not switched on." />;
  const [companies, queue, vserveId] = await Promise.all([
    svc.creditOverview(),
    svc.reviewQueue(),
    getMarketService()?.vserveCompanyId() ?? Promise.resolve(null),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-2xl font-extrabold">Marketplace</h1>

      <section aria-labelledby="q-h" className="flex flex-col gap-2">
        <h2 id="q-h" className="font-display text-lg font-bold">
          Reviews to check ({queue.length})
        </h2>
        {queue.length === 0 ? (
          <EmptyState
            title="Nothing to check"
            body="Reviews that were flagged automatically appear here."
          />
        ) : (
          queue.map((v) => (
            <Card key={v.id} className="flex flex-col gap-2">
              <p className="font-bold">
                {v.companyName} · {v.rating} of 5 stars
              </p>
              <p>{v.body}</p>
              <p className="text-sm text-muted">
                Flagged for: {v.flags.map((f) => FLAG[f] ?? f).join(', ')}
              </p>
              <ActionForm
                action={moderateReviewAction}
                hidden={{ reviewId: v.id }}
                label={`Check review for ${v.companyName}`}
              >
                <Select
                  name="decision"
                  label="Decision"
                  options={[
                    { value: 'publish', label: 'Publish' },
                    { value: 'hide', label: 'Remove (counts as removed on the company page)' },
                  ]}
                />
                <TextArea name="note" label="Reason (needed to remove)" maxLength={500} />
                <SubmitButton>Save</SubmitButton>
              </ActionForm>
            </Card>
          ))
        )}
      </section>

      <section aria-labelledby="c-h" className="flex flex-col gap-2">
        <h2 id="c-h" className="font-display text-lg font-bold">
          Lead credits
        </h2>
        <p className="text-sm text-muted">
          Companies get 5 credits once when they reach Basic. Add more here; use a negative number
          to correct.
        </p>
        {companies.length === 0 ? (
          <EmptyState title="No installers yet" body="Installer and EPC companies appear here." />
        ) : (
          companies.map((c) => (
            <Card key={c.companyId} className="flex flex-col gap-2">
              <p className="font-bold">
                {c.name} · {c.level} · {c.balance} {c.balance === 1 ? 'credit' : 'credits'}
              </p>
              <ActionForm
                action={grantCreditsAction}
                hidden={{ companyId: c.companyId }}
                label={`Credits for ${c.name}`}
              >
                <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
                  <Input name="delta" label="Credits" inputMode="numeric" required />
                  <Input name="note" label="Note" required />
                </div>
                <SubmitButton variant="secondary">Add credits</SubmitButton>
              </ActionForm>
            </Card>
          ))
        )}
      </section>

      <section aria-labelledby="v-h" className="flex flex-col gap-2">
        <h2 id="v-h" className="font-display text-lg font-bold">
          VServe’s own store
        </h2>
        <p className="text-sm text-muted">
          Listings of this company show “Sold by VServe” and sync with Odoo. They rank by the same
          rules as everyone else. {vserveId ? 'A company is set.' : 'No company is set yet.'}
        </p>
        <ActionForm action={setVserveCompanyAction} label="VServe company">
          <Input name="slug" label="Company web address (blank to clear)" autoComplete="off" />
          <SubmitButton variant="secondary">Save</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}
