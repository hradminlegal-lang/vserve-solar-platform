import { describe, expect, it } from 'vitest';
import { TOOLS } from '../tools';
import { companyBest, companyRoad, customerRoad, dashboardFor, technicianRoad } from './road';

const listing = (listed: boolean) => ({ listed }) as never;
const req = { id: 'r1', invites: 3 };

describe('customer road', () => {
  it('goes from the bill to a chosen company', () => {
    expect(customerRoad(null, []).next.href).toBe('/start/customer');
    const half = customerRoad({ monthlyKwh: 400, missing: ['address'] }, []);
    expect(half.next.href).toBe('/me/solar-profile');
    expect(half.steps.map((s) => s.done)).toEqual([true, false, false, false]);
    expect(customerRoad({ monthlyKwh: 400, missing: [] }, []).next.href).toBe('/me/requests');
    const open = customerRoad({ monthlyKwh: 400, missing: [] }, [
      { ...req, status: 'open', accepted: 2 },
    ]);
    expect(open.next).toMatchObject({ title: 'See your offers', href: '/me/requests/r1' });
    expect(open.next.text).toContain('2 of 3');
    const won = customerRoad({ monthlyKwh: 400, missing: [] }, [
      { ...req, status: 'accepted', accepted: 3 },
    ]);
    expect(won.steps.every((s) => s.done)).toBe(true);
    expect(won.next.href).toBe('/me/projects');
  });
  it('starts again after a cancelled request', () => {
    const r = customerRoad({ monthlyKwh: 400, missing: [] }, [
      { ...req, status: 'cancelled', accepted: 0 },
    ]);
    expect(r.next.href).toBe('/me/requests');
    expect(r.steps[2]!.done).toBe(false);
  });
});

describe('technician road', () => {
  const none = { open: 0, asked: 0, mine: 0 };
  const t = (status: string, listed = false, statusReason: string | null = null) =>
    ({ status, statusReason, listing: listing(listed) }) as never;
  it('follows the application', () => {
    expect(technicianRoad(t('not_submitted'), none).next.href).toBe('/start/technician');
    expect(technicianRoad(t('pending_review'), none).next.title).toMatch(/checking/);
    expect(technicianRoad(t('rejected', false, 'Photo is blurred'), none).next.text).toBe(
      'Photo is blurred',
    );
    expect(technicianRoad(t('suspended'), none).next.title).toMatch(/on hold/);
  });
  it('puts a waiting customer before everything else', () => {
    expect(technicianRoad(t('approved'), { ...none, asked: 1 }).next.text).toMatch(/^1 request is/);
    expect(technicianRoad(t('approved'), none).next.title).toBe('Let customers pick you');
    expect(technicianRoad(t('approved', true), { ...none, open: 3 }).next.title).toBe(
      '3 open jobs near you',
    );
  });
});

describe('company road', () => {
  const c = {
    papers: false,
    leads: 0,
    quotes: 0,
    team: 1,
    requests: 0,
    manages: true,
    sells: true,
  };
  it('shows the next thing for an owner', () => {
    expect(companyRoad('sun', c).next.href).toBe('/w/sun/settings');
    expect(companyRoad('sun', { ...c, papers: true }).next.href).toBe('/w/sun/leads/new');
    expect(companyRoad('sun', { ...c, papers: true, leads: 1 }).next.href).toBe('/w/sun/pipeline');
    expect(companyRoad('sun', { ...c, papers: true, leads: 1, quotes: 1 }).next.href).toBe(
      '/w/sun/team',
    );
    expect(companyRoad('sun', { ...c, requests: 2 }).next.title).toMatch(/^2 customers are/);
  });
  it('never sends a role to a page it cannot use', () => {
    const viewer = { ...c, manages: false, sells: false, requests: 2 };
    expect(companyRoad('sun', viewer).next.href).toBe('/w/sun/pipeline');
  });
});

describe('dashboards', () => {
  it('puts what the company asked for first', () => {
    const ids = (g?: string) => companyBest(TOOLS, g).map((t) => t.id);
    expect(ids('parts').slice(0, 3)).toEqual(['parts', 'store', 'shop']);
    expect(ids('projects')[0]).toBe('projects');
    expect(ids('nonsense')).toEqual(ids());
    for (const g of ['customers', 'quotes', 'projects', 'parts', undefined]) {
      expect(ids(g)).toHaveLength(8);
      expect(new Set(ids(g)).size).toBe(8);
    }
  });
  it('opens the kind of account the person made', () => {
    const none = { technician: false, company: false, profile: false };
    expect(dashboardFor(undefined, none)).toEqual({ person: 'customer', kinds: ['customer'] });
    expect(dashboardFor(undefined, { ...none, technician: true }).person).toBe('technician');
    expect(dashboardFor(undefined, { ...none, company: true }).person).toBe('company');
    expect(dashboardFor(undefined, { ...none, company: true, profile: true }).person).toBe(
      'customer',
    );
    expect(dashboardFor('technician', none).person).toBe('customer');
    expect(dashboardFor('company', { ...none, company: true, profile: true }).person).toBe(
      'company',
    );
  });
});
