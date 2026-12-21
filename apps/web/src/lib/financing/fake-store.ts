/** In-memory financing data for the fake driver (tests, local dev). No imports, so the CRM fake can use it. */
import type { LenderProduct, LoanApplication } from './types';

export interface FakeLoan extends LoanApplication {
  ownerId: string;
  productId: string;
  leadId: string | null;
  requiredDocuments: string[];
  consentAt: string;
  closedAt: string | null;
}
interface LStore {
  products: Map<string, LenderProduct>;
  apps: Map<string, FakeLoan>;
}
const g = globalThis as unknown as { __vsFakeLoans?: LStore };
export const fakeLoans: LStore = (g.__vsFakeLoans ??= { products: new Map(), apps: new Map() });

/** Mirrors the loan_contract_gate trigger. */
export function loanBlocksContract(leadId: string): boolean {
  return [...fakeLoans.apps.values()].some(
    (a) =>
      a.leadId === leadId &&
      ['submitted', 'sent', 'contacted'].includes(a.status) &&
      !a.proceedWithoutLoan,
  );
}

export const LOAN_PENDING_MESSAGE =
  'A loan application is still pending. Wait for the lender, or the customer can choose to go ahead without it.';
