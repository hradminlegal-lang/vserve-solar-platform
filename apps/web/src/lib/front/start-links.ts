import type { Person } from '../tools';

/** The sign-up for each kind of person. */
export const START_LINKS: Record<Person, string> = {
  customer: '/start/customer',
  technician: '/start/technician',
  company: '/start/company',
};
