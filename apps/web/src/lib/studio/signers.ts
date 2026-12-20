import { getAccountService } from '../auth';
import type { CompanyService } from '../companies/types';

export interface Signer {
  licenceId: string;
  fullName: string;
  licenceNo: string;
}

const todayManila = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

/** The signed-in person's own PRC REE licences that are still valid (they may sign off). */
export async function mySignerLicences(svc: CompanyService, companyId: string): Promise<Signer[]> {
  const uid = await getAccountService()?.currentUserId();
  if (!uid) return [];
  const [team, licences] = await Promise.all([svc.team(companyId), svc.licences(companyId)]);
  const me = team.find((m) => m.profileId === uid);
  if (!me) return [];
  return licences
    .filter(
      (l) =>
        l.memberId === me.memberId &&
        l.licenceType === 'PRC REE' &&
        !!l.expiry &&
        l.expiry >= todayManila(),
    )
    .map((l) => ({ licenceId: l.id, fullName: l.fullName, licenceNo: l.licenceNo }));
}
