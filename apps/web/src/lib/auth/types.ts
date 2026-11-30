import type { ProfileColumns, SavedRecord } from '../save-calculation';

export interface Account {
  id: string;
  email: string | null;
  fullName: string | null;
  phone: string | null;
  privacyConsentAt: string | null;
  isAdmin: boolean;
}

export type AuthResult =
  | { ok: true }
  | { ok: false; reason: 'rate_limited' | 'invalid_code' | 'signed_out' | 'failed' };

/**
 * Everything the web app does with sign-in and the signed-in person's own data. One Supabase
 * implementation (acting as the user, so row-level security applies) and one in-memory fake for
 * local tests. Server code only.
 */
export interface AccountService {
  sendCode(email: string): Promise<AuthResult>;
  verifyCode(email: string, code: string): Promise<AuthResult>;
  signOut(): Promise<void>;
  currentUserId(): Promise<string | null>;
  getAccount(): Promise<Account | null>;
  updateAccount(patch: { fullName: string | null; phone: string | null }): Promise<AuthResult>;
  recordConsent(): Promise<AuthResult>;
  saveCalculation(record: SavedRecord, columns: ProfileColumns): Promise<AuthResult>;
  savedCalculations(): Promise<SavedRecord[]>;
}
