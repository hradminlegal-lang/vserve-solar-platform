import { MISSING_TEXT, type RequestSummary, type SolarProfile } from '../requests/types';
import type { Technician } from '../services/types';
import { bestFor, type Person, type Tool } from '../tools';
import type { FirstGoal } from '../start/draft';

/** What each dashboard shows first: a short road, and the one thing to do next. */
export interface Step {
  name: string;
  done: boolean;
}
export interface Next {
  title: string;
  text: string;
  button: string;
  href: string;
}
export interface Road {
  steps: Step[];
  next: Next;
}

export function customerRoad(
  profile: Pick<SolarProfile, 'monthlyKwh' | 'missing'> | null,
  requests: Pick<RequestSummary, 'id' | 'status' | 'accepted' | 'invites'>[],
): Road {
  const open = requests.find((r) => r.status === 'open');
  const chosen = requests.some((r) => r.status === 'accepted');
  const asked = Boolean(open) || chosen;
  const ready = asked || Boolean(profile && !profile.missing.length);
  const steps = [
    { name: 'My estimate', done: asked || Boolean(profile?.monthlyKwh) },
    { name: 'My solar profile', done: ready },
    { name: 'Ask for offers', done: asked },
    { name: 'Choose a company', done: chosen },
  ];
  const next: Next = open
    ? {
        title: open.accepted ? 'See your offers' : 'Companies are looking at your request',
        text: open.accepted
          ? `${open.accepted} of ${open.invites} companies said yes. Compare their offers side by side.`
          : 'We asked checked companies near you. Their offers show on your request page.',
        button: 'Open my request',
        href: `/me/requests/${open.id}`,
      }
    : chosen
      ? {
          title: 'Follow your project',
          text: 'Checklists, permits, photos and payments in one place.',
          button: 'Open my projects',
          href: '/me/projects',
        }
      : !profile?.monthlyKwh
        ? {
            title: 'Start with your electric bill',
            text: 'Four short questions. You see the size, the price and the savings.',
            button: 'Start',
            href: '/start/customer',
          }
        : profile.missing.length
          ? {
              title: 'Finish your solar profile',
              text: `Companies need this to make an offer: ${profile.missing.map((m) => (MISSING_TEXT[m] ?? m).replace('(on Me)', '(lower on this page)')).join(', ')}.`,
              button: 'Finish it',
              href: '/me/solar-profile',
            }
          : {
              title: 'Ask for offers',
              text: 'One request goes to up to 3 checked companies near you. It is free.',
              button: 'Ask for offers',
              href: '/me/requests',
            };
  return { steps, next };
}

export function technicianRoad(
  t: Pick<Technician, 'status' | 'statusReason' | 'listing'>,
  jobs: { open: number; asked: number; mine: number },
): Road {
  const approved = t.status === 'approved';
  const steps = [
    { name: 'Send my papers', done: t.status !== 'not_submitted' },
    { name: 'VServe checks them', done: approved },
    { name: 'Public profile on', done: approved && t.listing.listed },
    { name: 'First job', done: jobs.mine > 0 },
  ];
  const next: Next =
    t.status === 'not_submitted'
      ? {
          title: 'Finish your application',
          text: 'We kept what you typed. Add what is missing and send it.',
          button: 'Continue',
          href: '/start/technician',
        }
      : t.status === 'pending_review'
        ? {
            title: 'We’re checking your papers',
            text: 'This takes up to 2 working days. Try the tools below while you wait.',
            button: 'See what I sent',
            href: '/technicians/apply',
          }
        : !approved
          ? {
              title: t.status === 'rejected' ? 'Your papers need a fix' : 'Your account is on hold',
              text: t.statusReason ?? 'Open your profile to see why.',
              button: 'Open my profile',
              href: '/technicians/apply',
            }
          : jobs.asked
            ? {
                title: 'You were picked for a job',
                text: `${jobs.asked} ${jobs.asked === 1 ? 'request is' : 'requests are'} waiting. Answer within 24 hours.`,
                button: 'Answer now',
                href: '/technicians/jobs',
              }
            : !t.listing.listed
              ? {
                  title: 'Let customers pick you',
                  text: 'Turn on your public profile. Your phone number stays private.',
                  button: 'Turn it on',
                  href: '/technicians/apply',
                }
              : {
                  title: jobs.open
                    ? `${jobs.open} open ${jobs.open === 1 ? 'job' : 'jobs'} near you`
                    : 'No open jobs right now',
                  text: 'You see your pay before you accept.',
                  button: 'See jobs',
                  href: '/technicians/jobs',
                };
  return { steps, next };
}

export function companyRoad(
  slug: string,
  c: {
    /** DTI or SEC and the owner's ID are uploaded (waiting or approved). */
    papers: boolean;
    leads: number;
    quotes: number;
    team: number;
    requests: number;
    manages: boolean;
    sells: boolean;
  },
): Road {
  const w = `/w/${slug}`;
  const steps = [
    { name: 'Workspace made', done: true },
    { name: 'Papers sent', done: c.papers },
    { name: 'First lead', done: c.leads > 0 },
    { name: 'First quote', done: c.quotes > 0 },
    { name: 'Team invited', done: c.team > 1 },
  ];
  const next: Next =
    c.requests && c.sells
      ? {
          title: `${c.requests} ${c.requests === 1 ? 'customer is' : 'customers are'} asking for an offer`,
          text: 'Answer before time runs out. Another company may take the place.',
          button: 'See requests',
          href: `${w}/requests`,
        }
      : !c.papers && c.manages
        ? {
            title: 'Add two papers to get customers',
            text: 'Your DTI or SEC registration and the owner’s ID. VServe staff check them.',
            button: 'Add papers',
            href: `${w}/settings`,
          }
        : !c.leads && c.sells
          ? {
              title: 'Add your first lead',
              text: 'Type in a customer you are talking to now. Then design and quote.',
              button: 'Add a lead',
              href: `${w}/leads/new`,
            }
          : !c.quotes && c.sells
            ? {
                title: 'Make your first quote',
                text: 'Open a lead, finish the roof design, then tap “New quote”.',
                button: 'Open my leads',
                href: `${w}/pipeline`,
              }
            : c.team < 2 && c.manages
              ? {
                  title: 'Invite your team',
                  text: 'Sales, engineers and installers each see only what they need.',
                  button: 'Invite people',
                  href: `${w}/team`,
                }
              : {
                  title: 'Keep your leads moving',
                  text: 'See who is waiting for a call, a visit or a price.',
                  button: 'Open the pipeline',
                  href: `${w}/pipeline`,
                };
  return { steps, next };
}

const GOAL_TOOLS: Record<FirstGoal, string[]> = {
  customers: ['requests', 'leads', 'ads'],
  quotes: ['quotes', 'designs', 'parts'],
  projects: ['projects', 'hire', 'reports'],
  parts: ['parts', 'store', 'shop'],
};

/** The eight highlighted tools for a company, with what it asked for first in front. */
export function companyBest(tools: Tool[], first: string | undefined): Tool[] {
  const ids = GOAL_TOOLS[first as FirstGoal] ?? [];
  const front = ids.map((id) => tools.find((t) => t.id === id)!);
  return [...front, ...bestFor('company').filter((t) => !ids.includes(t.id))].slice(0, 8);
}

/**
 * Which dashboard to open: the one asked for (?as=), else the kind of account this person made.
 * A person with a solar profile lands on the customer one.
 */
export function dashboardFor(
  asked: string | undefined,
  has: { technician: boolean; company: boolean; profile: boolean },
): { person: Person; kinds: Person[] } {
  const kinds: Person[] = [
    'customer',
    ...(has.technician ? (['technician'] as const) : []),
    ...(has.company ? (['company'] as const) : []),
  ];
  const wanted = kinds.find((k) => k === asked);
  const person =
    wanted ??
    (has.profile
      ? 'customer'
      : has.company
        ? 'company'
        : has.technician
          ? 'technician'
          : 'customer');
  return { person, kinds };
}
