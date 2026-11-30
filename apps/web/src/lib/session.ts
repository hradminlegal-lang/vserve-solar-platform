import { getAccountService } from './auth';

/** The signed-in person's id, or null. */
export async function getSessionUserId(): Promise<string | null> {
  return (await getAccountService()?.currentUserId()) ?? null;
}
