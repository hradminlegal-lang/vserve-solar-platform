import type { Visitor } from '@/components/start/account-step';
import { getAccountService } from '../auth';

export async function visitor(): Promise<Visitor> {
  const account = await getAccountService()?.getAccount();
  return { signedIn: Boolean(account), agreed: Boolean(account?.privacyConsentAt) };
}
