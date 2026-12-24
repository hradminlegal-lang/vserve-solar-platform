import type { Person } from '../tools';

/** Where each door on the home page leads. */
export const START_LINKS: Record<Person, string> = {
  customer: '/calculators/bill-to-system',
  technician: '/technicians/apply',
  company: '/w/new',
};
