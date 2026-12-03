import { describe, expect, it } from 'vitest';
import { reasonFrom } from './supabase-service';

describe('database errors', () => {
  it.each([
    [{ code: '22023', message: 'invite expired' }, 'expired'],
    [{ code: '22023', message: 'invite already used' }, 'used'],
    [{ code: '22023', message: 'invite cancelled' }, 'cancelled'],
    [{ code: '42501', message: 'invite is for another email' }, 'wrong_email'],
    [{ code: 'P0002', message: 'invite not found' }, 'not_found'],
    [{ code: '23505', message: 'already a member' }, 'already_member'],
    [
      {
        code: '23505',
        message: 'duplicate key value violates unique constraint "companies_slug_key"',
      },
      'slug_taken',
    ],
    [{ code: '42501', message: 'only the owner or an admin can invite' }, 'forbidden'],
    [{ code: '42501', message: 'sign in to accept an invite' }, 'signed_out'],
    [{ code: '23514', message: 'check constraint' }, 'invalid'],
    [{ code: 'XX000', message: 'boom' }, 'failed'],
  ])('%o -> %s', (error, reason) => {
    expect(reasonFrom(error)).toBe(reason);
  });
});
