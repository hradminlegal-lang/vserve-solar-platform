'use server';

import { getAccountService } from '@/lib/auth';
import { saveCalculationCore, type SaveState } from '@/lib/save-calculation';
import { loadCalcSettings } from '@/lib/settings';

/** Recomputes the submitted calculation on the server and saves it to the customer's profile. */
export async function saveCalculation(_prev: SaveState, form: FormData): Promise<SaveState> {
  const accounts = getAccountService();
  return saveCalculationCore(form, {
    settings: await loadCalcSettings(),
    userId: (await accounts?.currentUserId()) ?? null,
    store: accounts
      ? {
          saveCalculation: async (_userId, record, columns) => {
            const res = await accounts.saveCalculation(record, columns);
            if (!res.ok) throw new Error(`save failed: ${res.reason}`);
          },
        }
      : null,
    now: new Date(),
  });
}
