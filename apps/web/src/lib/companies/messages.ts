import type { Fail } from './types';

/** Plain-English text for each failure reason. */
export const FAIL_TEXT: Record<Fail, string> = {
  signed_out: 'You were signed out. Sign in again.',
  forbidden: 'Only the owner or an admin can do that.',
  slug_taken: 'That web address is taken. Try another.',
  already_member: 'That person is already on the team.',
  not_found: 'That invite link is not valid.',
  expired: 'That invite has expired. Ask for a new one.',
  used: 'That invite has already been used.',
  cancelled: 'That invite was cancelled. Ask for a new one.',
  wrong_email: 'This invite was sent to a different email address.',
  invalid: 'Some details are not valid.',
  failed: 'Something went wrong. Please try again.',
};
