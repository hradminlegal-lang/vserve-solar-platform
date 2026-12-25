import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import type { ProfileColumns, SavedRecord } from '../save-calculation';
import type { Person } from '../tools';
import type { Account, AccountService, AuthResult } from './types';

/**
 * In-memory stand-in for local development and browser tests, never for a deployment.
 * Any email works; the code is always 123456. Data lives until the server restarts.
 */
export const FAKE_CODE = '123456';
/** The fake's private link to the sample accounts. */
export const FAKE_SAMPLE_KEY = 'sample-link-for-tests-only-0000000000000000';
const COOKIE = 'vs_fake_uid';

interface FakeState {
  accounts: Map<string, Account>;
  calculators: Map<string, Record<string, SavedRecord>>;
  columns: Map<string, ProfileColumns>;
}
const g = globalThis as unknown as { __vsFakeAuth?: FakeState };
export const fakeState: FakeState = (g.__vsFakeAuth ??= {
  accounts: new Map(),
  calculators: new Map(),
  columns: new Map(),
});

export function fakeUserId(email: string): string {
  const h = createHash('sha256').update(email).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export class FakeAccountService implements AccountService {
  async sendCode(): Promise<AuthResult> {
    return { ok: true };
  }

  async verifyCode(email: string, code: string): Promise<AuthResult> {
    if (code !== FAKE_CODE) return { ok: false, reason: 'invalid_code' };
    const id = fakeUserId(email);
    if (!fakeState.accounts.has(id)) {
      fakeState.accounts.set(id, {
        id,
        email,
        fullName: null,
        phone: null,
        privacyConsentAt: null,
        // Fake only: addresses at admin.vserve.test act as VServe staff.
        isAdmin: email.endsWith('@admin.vserve.test'),
      });
    }
    (await cookies()).set(COOKIE, id, { httpOnly: true, sameSite: 'lax', path: '/' });
    return { ok: true };
  }

  async signOut() {
    (await cookies()).delete(COOKIE);
  }

  async sampleLinkOpen(key: string) {
    return key === FAKE_SAMPLE_KEY;
  }

  async openSample(key: string, person: Person): Promise<AuthResult> {
    if (key !== FAKE_SAMPLE_KEY) return { ok: false, reason: 'invalid_code' };
    const email = `sample-${person}@vserve.test`;
    const res = await this.verifyCode(email, FAKE_CODE);
    const a = fakeState.accounts.get(fakeUserId(email));
    if (a) fakeState.accounts.set(a.id, { ...a, privacyConsentAt: new Date().toISOString() });
    return res;
  }

  async currentUserId() {
    const id = (await cookies()).get(COOKIE)?.value ?? null;
    return id && fakeState.accounts.has(id) ? id : null;
  }

  async getAccount() {
    const id = await this.currentUserId();
    return id ? (fakeState.accounts.get(id) ?? null) : null;
  }

  async updateAccount(patch: {
    fullName: string | null;
    phone: string | null;
  }): Promise<AuthResult> {
    const a = await this.getAccount();
    if (!a) return { ok: false, reason: 'signed_out' };
    fakeState.accounts.set(a.id, { ...a, fullName: patch.fullName, phone: patch.phone });
    return { ok: true };
  }

  async recordConsent(): Promise<AuthResult> {
    const a = await this.getAccount();
    if (!a) return { ok: false, reason: 'signed_out' };
    fakeState.accounts.set(a.id, { ...a, privacyConsentAt: new Date().toISOString() });
    return { ok: true };
  }

  async saveCalculation(record: SavedRecord, columns: ProfileColumns): Promise<AuthResult> {
    const id = await this.currentUserId();
    if (!id) return { ok: false, reason: 'signed_out' };
    fakeState.calculators.set(id, { ...fakeState.calculators.get(id), [record.kind]: record });
    fakeState.columns.set(id, { ...fakeState.columns.get(id), ...columns });
    return { ok: true };
  }

  async savedCalculations() {
    const id = await this.currentUserId();
    if (!id) return [];
    return Object.values(fakeState.calculators.get(id) ?? {}).sort((a, b) =>
      b.savedAt.localeCompare(a.savedAt),
    );
  }
}
