import { Card, EmptyState, Select } from '@vserve/ui';
import { InviteForm } from '@/components/company/invite-form';
import { SubmitButton } from '@/components/submit-button';
import { changeRoleAction, removeMemberAction, revokeInviteAction } from '@/lib/companies/actions';
import { requireCompany } from '@/lib/companies/guard';
import { can, INVITABLE_ROLES, ROLE_LABELS } from '@/lib/companies/rules';
import type { Invite } from '@/lib/companies/types';

export const metadata = { title: 'Team', robots: { index: false } };

function manila(iso: string) {
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function inviteStatus(i: Invite): string {
  if (i.acceptedAt) return `Joined ${manila(i.acceptedAt)}`;
  if (i.revokedAt) return 'Cancelled';
  if (new Date(i.expiresAt).getTime() <= Date.now()) return 'Expired';
  return `Waiting · expires ${manila(i.expiresAt)}`;
}

export default async function TeamPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  const { svc, company } = await requireCompany(slug, `/w/${slug}/team`);
  const manages = can(company.myRole, 'manage_team');
  const [team, invites] = await Promise.all([
    svc.team(company.id),
    manages ? svc.invites(company.id) : [],
  ]);
  const hidden = (
    <>
      <input type="hidden" name="companyId" value={company.id} />
      <input type="hidden" name="slug" value={slug} />
    </>
  );

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Team</h1>
      <Card className="flex flex-col gap-2">
        <h2 className="font-bold">Members</h2>
        <ul className="flex flex-col divide-y divide-line">
          {team.map((m) => (
            <li key={m.memberId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-bold">{m.fullName ?? m.email}</p>
                {m.fullName ? <p className="text-sm text-muted">{m.email}</p> : null}
              </div>
              {manages && m.role !== 'owner' ? (
                <div className="flex flex-wrap items-end gap-2">
                  <form
                    action={changeRoleAction}
                    className="flex items-end gap-2"
                    key={`${m.memberId}-${m.role}`}
                  >
                    {hidden}
                    <input type="hidden" name="memberId" value={m.memberId} />
                    <Select
                      name="role"
                      label={`Role for ${m.fullName ?? m.email}`}
                      defaultValue={m.role}
                      options={INVITABLE_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                    />
                    <SubmitButton variant="secondary">Change</SubmitButton>
                  </form>
                  <form action={removeMemberAction}>
                    {hidden}
                    <input type="hidden" name="memberId" value={m.memberId} />
                    <SubmitButton variant="ghost" aria-label={`Remove ${m.fullName ?? m.email}`}>
                      Remove
                    </SubmitButton>
                  </form>
                </div>
              ) : (
                <span className="text-sm font-bold">{ROLE_LABELS[m.role]}</span>
              )}
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted">
          Owners and admins manage the team and company details. Other roles can view the company;
          their tools arrive with the CRM and design studio.
        </p>
      </Card>

      {manages ? (
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">Invite someone</h2>
          <InviteForm companyId={company.id} slug={slug} />
          <h3 className="font-bold">Invites</h3>
          {invites.length === 0 ? (
            <EmptyState
              title="No invites yet"
              body="Invites you create appear here with their status."
            />
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {invites.map((i) => {
                const open =
                  !i.acceptedAt && !i.revokedAt && new Date(i.expiresAt).getTime() > Date.now();
                return (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <p className="font-bold">
                        {i.email} · {ROLE_LABELS[i.role]}
                      </p>
                      <p className="text-sm text-muted">{inviteStatus(i)}</p>
                    </div>
                    {open ? (
                      <form action={revokeInviteAction}>
                        {hidden}
                        <input type="hidden" name="inviteId" value={i.id} />
                        <SubmitButton variant="ghost" aria-label={`Cancel invite for ${i.email}`}>
                          Cancel
                        </SubmitButton>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      ) : null}
    </div>
  );
}
