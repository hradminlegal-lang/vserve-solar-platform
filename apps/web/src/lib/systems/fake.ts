/** In-memory system records (AUTH_DRIVER=fake). The full rules are in the database and its tests. */
import { randomUUID } from 'node:crypto';
import { FakeAccountService, fakeState } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeLeads } from '../crm/fake-service';
import { FILE_TYPES, fakeProjects } from '../delivery/service';
import { fakeCustomerOf, type OR } from '../market/orders';
import { fakeQuotes } from '../quotes/service';
import { fakeMarket } from '../services/service';
import { fail, type SystemService } from './service';
import type {
  Asset,
  AssetKind,
  Category,
  DocKind,
  NewSystem,
  RecordDoc,
  SerialFlag,
  SystemDetail,
  Ticket,
  TicketDetail,
} from './types';
import { addYears } from './warranty';

type FTicket = Omit<Ticket, 'side' | 'companyName'> & { companyId: string | null };
type FRecord = Omit<
  SystemDetail,
  'side' | 'shares' | 'tickets' | 'installerOnPlatform' | 'payments'
> & {
  ownerId: string;
  projectId: string | null;
  installerId: string | null;
  shares: { companyId: string; expiresAt: string | null }[];
  tickets: FTicket[];
};
interface FFlag {
  id: string;
  assetId: string;
  otherId: string | null;
  reason: SerialFlag['reason'];
  status: 'open' | 'cleared' | 'confirmed';
  note: string | null;
  at: string;
}
interface Store {
  records: Map<string, FRecord>;
  flags: FFlag[];
  files: Map<string, Uint8Array>;
}
const g = globalThis as unknown as { __vsFakeSystems?: Store };
const store: Store = (g.__vsFakeSystems ??= {
  records: new Map(),
  flags: [],
  files: new Map(),
});
const done: OR = { ok: true, value: undefined };
const now = () => new Date().toISOString();
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
const norm = (s: string) => s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const okSerial = (s: string) =>
  /^[A-Za-z0-9][A-Za-z0-9 ./_-]{3,59}$/.test(s.trim()) && /[0-9]/.test(s);
const companyName = (id: string | null) => {
  const c = id ? fakeCompanies.companies.get(id) : undefined;
  return c ? c.tradeName || c.legalName : null;
};

export class FakeSystems implements SystemService {
  private auth = new FakeAccountService();
  private uid() {
    return this.auth.currentUserId();
  }
  /** Customers who never filled in their profile are still known to their installer. */
  private lead(r: FRecord) {
    return fakeLeads.get(fakeProjects.get(r.projectId ?? '')?.leadId ?? '');
  }
  private role(companyId: string | null, uid: string) {
    return fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)
      ?.role;
  }
  private add(r: FRecord, a: Partial<Asset> & Pick<Asset, 'kind' | 'item' | 'serial' | 'addedBy'>) {
    const asset: Asset = {
      id: randomUUID(),
      supplier: null,
      purchasedOn: null,
      warrantyYears: null,
      warrantyText: null,
      warrantyUntil: null,
      replacedAt: null,
      replacedBy: null,
      warning: null,
      ...a,
    };
    const flag = (reason: FFlag['reason'], otherId: string | null) =>
      store.flags.push({
        id: randomUUID(),
        assetId: asset.id,
        otherId,
        reason,
        status: 'open',
        note: null,
        at: now(),
      });
    if (!okSerial(asset.serial)) flag('format', null);
    const other = [...store.records.values()]
      .filter((x) => x !== r)
      .flatMap((x) => x.assets)
      .find((x) => norm(x.serial) === norm(asset.serial));
    if (other) flag('duplicate', other.id);
    r.assets.push(asset);
    return asset;
  }
  /** The database makes records at handover; here they appear when first looked at. */
  private sync() {
    for (const p of fakeProjects.values()) {
      const owner = p.handedOverAt ? fakeCustomerOf(p.leadId ?? undefined) : null;
      if (!owner) continue;
      let r = [...store.records.values()].find((x) => x.projectId === p.id);
      if (!r) {
        const prop = [...fakeQuotes.proposals.values()].find(
          (x) => x.contract?.id === p.contractId,
        );
        const f = prop?.snapshot.fields;
        const lead = fakeLeads.get(p.leadId!);
        const start = p.commissioning!.tested_on;
        r = {
          id: randomUUID(),
          ownerId: owner,
          projectId: p.id,
          installerId: p.companyId,
          source: 'platform',
          name: p.name,
          address: lead?.address ?? null,
          city: lead?.city ?? null,
          systemType: p.systemType,
          kwp: p.kwp,
          startedOn: start,
          installer: {
            name: companyName(p.companyId) ?? 'Installer',
            contact: p.pack?.serviceContact || null,
            engineer: p.commissioning!.engineer,
          },
          warranties: {
            ...(f?.panelWarrantyYears ? { panel_years: f.panelWarrantyYears } : {}),
            ...(f?.panelPerformanceWarranty
              ? { panel_performance: f.panelPerformanceWarranty }
              : {}),
            ...(f?.inverterWarrantyYears ? { inverter_years: f.inverterWarrantyYears } : {}),
            ...(f?.workmanshipWarrantyYears
              ? { workmanship_years: f.workmanshipWarrantyYears }
              : {}),
          },
          expectedKwh:
            prop?.snapshot.options.find((o) => o.position === prop.accepted?.option)?.energy
              ?.monthlyKwh ?? null,
          pack: p.pack,
          confirmedAt: null,
          createdAt: now(),
          assets: [],
          documents: [],
          production: [],
          shares: [{ companyId: p.companyId, expiresAt: null }],
          tickets: [],
        };
        store.records.set(r.id, r);
        for (const s of p.pack?.serials ?? []) {
          const e = p.pack!.equipment.find(
            (x) =>
              s.item.toLowerCase().includes(x.name.toLowerCase()) ||
              x.name.toLowerCase().includes(s.item.toLowerCase()),
          );
          const kind = (
            { Panels: 'panel', Inverter: 'inverter', Battery: 'battery' } as Record<
              string,
              AssetKind
            >
          )[e?.kind ?? ''];
          const years =
            kind === 'panel'
              ? r.warranties.panel_years
              : kind === 'inverter'
                ? r.warranties.inverter_years
                : undefined;
          this.add(r, {
            kind: kind ?? 'other',
            item: s.item,
            serial: s.serial,
            addedBy: 'handover',
            warrantyYears: years ?? null,
            warrantyUntil: years ? addYears(start, years) : null,
          });
        }
      }
      for (const x of p.files) {
        if (!x.customerVisible || r.documents.some((d) => d.path === x.path)) continue;
        const permit = p.permits.find((m) => m.id === x.permitId)?.label ?? '';
        r.documents.push({
          id: randomUUID(),
          ticketId: null,
          kind: /CFEI/.test(permit)
            ? 'cfei'
            : /electrical permit/.test(permit)
              ? 'permit'
              : permit
                ? 'utility'
                : 'photo',
          bucket: 'company-files',
          path: x.path,
          name: x.name,
          mime: x.mime,
          at: now(),
        });
      }
    }
    // Bookings move their request (a trigger in the database).
    for (const r of store.records.values())
      for (const t of r.tickets) {
        const b = t.bookingId ? fakeMarket.bookings.get(t.bookingId) : undefined;
        if (!b || t.status === 'closed') continue;
        if (b.technicianId && t.status === 'open') {
          t.status = 'assigned';
          this.event(
            t,
            'technician',
            'accepted',
            fakeMarket.techs.get(b.technicianId)?.displayName,
          );
        }
        if (['payment_expired', 'no_technician', 'cancelled'].includes(b.status)) {
          Object.assign(t, {
            status: 'open',
            routedTo: 'none',
            bookingId: null,
            shareWithTechnician: false,
          });
          this.event(t, 'system', 'booking', 'The booking ended.');
        } else if (b.status === 'completed' && t.status !== 'resolved') {
          t.status = 'closed';
          this.event(t, 'system', 'closed', 'The booking was completed.');
        }
      }
  }
  private event(t: FTicket, actor: string, kind: string, note: string | null = null) {
    t.events.push({ actor, kind, note, at: now() });
  }
  private shared(r: FRecord, companyId: string | null) {
    return r.shares.some((s) => s.companyId === companyId && (!s.expiresAt || s.expiresAt > now()));
  }
  private techOn(t: FTicket, uid: string) {
    const b = t.bookingId ? fakeMarket.bookings.get(t.bookingId) : undefined;
    const tech = b?.technicianId ? fakeMarket.techs.get(b.technicianId) : undefined;
    return Boolean(
      b &&
        tech?.profileId === uid &&
        ['accepted', 'en_route', 'in_progress', 'awaiting_approval', 'disputed'].includes(b.status),
    );
  }
  private side(r: FRecord, uid: string | null): SystemDetail['side'] | null {
    if (!uid) return null;
    if (r.ownerId === uid) return 'owner';
    const mine = r.shares.filter((s) => this.shared(r, s.companyId) && this.role(s.companyId, uid));
    if (mine.some((s) => s.companyId === r.installerId)) return 'installer';
    if (mine.length) return 'shared';
    return r.tickets.some(
      (t) => t.shareWithTechnician && t.status !== 'closed' && this.techOn(t, uid),
    )
      ? 'technician'
      : null;
  }
  private tside(r: FRecord, t: FTicket, uid: string | null): Ticket['side'] | null {
    if (!uid) return null;
    if (r.ownerId === uid) return 'owner';
    const role = this.role(t.companyId, uid);
    if (t.routedTo === 'installer' && role && role !== 'viewer' && this.shared(r, t.companyId))
      return 'installer';
    return t.routedTo === 'technicians' && this.techOn(t, uid) ? 'technician' : null;
  }
  private tjson(t: FTicket, side: Ticket['side']): Ticket {
    const { companyId, ...rest } = t;
    return { ...rest, side, companyName: companyName(companyId) };
  }
  private async own(id: string): Promise<OR<FRecord>> {
    this.sync();
    const r = store.records.get(id);
    return r && r.ownerId === (await this.uid())
      ? { ok: true, value: r }
      : fail('system not found');
  }
  private findTicket(id: string) {
    this.sync();
    for (const r of store.records.values()) {
      const t = r.tickets.find((x) => x.id === id);
      if (t) return { r, t };
    }
    return null;
  }
  private async ownTicket(id: string): Promise<OR<{ r: FRecord; t: FTicket }>> {
    const f = this.findTicket(id);
    return f && f.r.ownerId === (await this.uid())
      ? { ok: true, value: f }
      : fail('request not found');
  }
  async mine() {
    this.sync();
    const uid = await this.uid();
    return [...store.records.values()]
      .filter((r) => r.ownerId === uid)
      .map((r) => ({
        id: r.id,
        name: r.name,
        kwp: r.kwp,
        city: r.city,
        source: r.source,
        confirmedAt: r.confirmedAt,
        openTickets: r.tickets.filter((t) => t.status !== 'closed').length,
      }));
  }
  async detail(id: string): Promise<SystemDetail | null> {
    this.sync();
    const r = store.records.get(id);
    const uid = await this.uid();
    const side = r && this.side(r, uid);
    if (!r || !side) return null;
    const owner = side === 'owner';
    const order: AssetKind[] = ['panel', 'optimiser', 'inverter', 'battery', 'other'];
    return {
      ...r,
      side,
      installerOnPlatform: Boolean(r.installerId),
      payments: [],
      assets: [...r.assets]
        .sort(
          (a, b) =>
            order.indexOf(a.kind) - order.indexOf(b.kind) || a.serial.localeCompare(b.serial),
        )
        .map((a) => ({
          ...a,
          warning: owner
            ? (store.flags.find((f) => f.assetId === a.id && f.status === 'confirmed')?.note ??
              null)
            : null,
        })),
      documents: r.documents.filter((d) => {
        if (owner) return true;
        const t = r.tickets.find((x) => x.id === d.ticketId);
        return t ? Boolean(this.tside(r, t, uid)) : !['contract', 'receipt'].includes(d.kind);
      }),
      shares: owner
        ? r.shares
            .filter((s) => this.shared(r, s.companyId))
            .map((s) => ({
              ...s,
              name: companyName(s.companyId) ?? 'Company',
              installer: s.companyId === r.installerId,
            }))
        : [],
      tickets: [...r.tickets].reverse().flatMap((t) => {
        const s = this.tside(r, t, uid);
        return s ? [this.tjson(t, s)] : [];
      }),
    };
  }
  async confirm(id: string) {
    const r = await this.own(id);
    if (!r.ok) return r;
    r.value.confirmedAt ??= now();
    return done;
  }
  async create(n: NewSystem): Promise<OR<string>> {
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    if (n.name.length < 2) return fail('name the system');
    if (!(Number(n.kwp) > 0)) return fail('enter the system size');
    if (n.started_on > today()) return fail('check the install date');
    const id = randomUUID();
    store.records.set(id, {
      id,
      ownerId: uid,
      projectId: null,
      installerId: null,
      source: 'owner_entered',
      name: n.name,
      address: n.address || null,
      city: n.city || null,
      systemType: (n.system_type || null) as SystemDetail['systemType'],
      kwp: Number(n.kwp),
      startedOn: n.started_on || null,
      installer: { name: n.installer || undefined, contact: n.contact || null },
      warranties: n.workmanship_years ? { workmanship_years: Number(n.workmanship_years) } : {},
      expectedKwh: null,
      pack: null,
      confirmedAt: now(),
      createdAt: now(),
      assets: [],
      documents: [],
      production: [],
      shares: [],
      tickets: [],
    });
    return { ok: true, value: id };
  }
  async addAssets(id: string, a: Parameters<SystemService['addAssets']>[1]) {
    const r = await this.own(id);
    if (!r.ok) return r;
    if (a.item.length < 2) return fail('write the brand and model');
    if (!a.serials.length) return fail('enter at least one serial number');
    if (a.serials.some((s) => !okSerial(s))) return fail('check the serial numbers');
    const all = [...r.value.assets.map((x) => norm(x.serial)), ...a.serials.map(norm)];
    if (new Set(all).size < all.length)
      return fail('one of these serial numbers is already on this system');
    const from = r.value.startedOn ?? a.purchased;
    for (const serial of a.serials)
      this.add(r.value, {
        kind: a.kind,
        item: a.item,
        serial: serial.trim(),
        addedBy: 'owner',
        supplier: a.supplier || null,
        purchasedOn: a.purchased,
        warrantyYears: a.years,
        warrantyUntil: from && a.years !== null ? addYears(from, a.years) : null,
      });
    return done;
  }
  async removeAsset(assetId: string) {
    this.sync();
    const rec = [...store.records.values()].find((x) => x.assets.some((a) => a.id === assetId));
    const r = await this.own(rec?.id ?? '');
    if (!r.ok) return r;
    if (r.value.assets.find((a) => a.id === assetId)!.addedBy !== 'owner')
      return fail('this came from the installer and stays on the record');
    if (
      store.flags.some(
        (f) => (f.assetId === assetId || f.otherId === assetId) && f.status !== 'cleared',
      )
    )
      return fail('VServe is checking this serial number, so it stays for now');
    r.value.assets = r.value.assets.filter((a) => a.id !== assetId);
    return done;
  }
  async logProduction(id: string, month: string, kwh: number) {
    const r = await this.own(id);
    if (!r.ok) return r;
    if (month > today() || month.slice(0, 7) < (r.value.startedOn ?? '2000-01').slice(0, 7))
      return fail('choose a month since the system started');
    if (!(kwh >= 0) || kwh > r.value.kwp * 744) return fail('check the kWh');
    r.value.production = [
      ...r.value.production.filter((p) => p.month !== month),
      { month, kwh },
    ].sort((a, b) => a.month.localeCompare(b.month));
    return done;
  }
  async share(id: string, slug: string, days: number) {
    const r = await this.own(id);
    if (!r.ok) return r;
    const c = [...fakeCompanies.companies.values()].find((x) => x.slug === slug);
    if (!c) return fail('choose a company');
    if (!(days >= 1 && days <= 366)) return fail('choose how long');
    r.value.shares = [
      ...r.value.shares.filter((s) => s.companyId !== c.id),
      { companyId: c.id, expiresAt: new Date(Date.now() + days * 86_400_000).toISOString() },
    ];
    return done;
  }
  async unshare(id: string, companyId: string) {
    const r = await this.own(id);
    if (!r.ok) return r;
    r.value.shares = r.value.shares.filter((s) => s.companyId !== companyId);
    for (const t of r.value.tickets)
      if (t.companyId === companyId && t.status !== 'closed') {
        Object.assign(t, { companyId: null, routedTo: 'none', status: 'open', respondBy: null });
        this.event(t, 'owner', 'access_removed', 'The company no longer has access.');
      }
    return done;
  }
  async stopTechnician(ticketId: string) {
    const f = await this.ownTicket(ticketId);
    if (!f.ok) return f;
    f.value.t.shareWithTechnician = false;
    return done;
  }
  async addDocument(id: string, ticketId: string | null, kind: DocKind, file: File) {
    if (!FILE_TYPES.includes(file.type)) return fail('file type');
    const r = store.records.get(id);
    const uid = await this.uid();
    const t = r?.tickets.find((x) => x.id === ticketId && x.status !== 'closed');
    if (!r || !(ticketId ? t && this.tside(r, t, uid) : r.ownerId === uid))
      return fail('system not found');
    const doc: RecordDoc = {
      id: randomUUID(),
      ticketId,
      kind: ticketId ? 'photo' : kind,
      bucket: 'record-files',
      path: `${id}/${randomUUID()}`,
      name: file.name,
      mime: file.type,
      at: now(),
    };
    store.files.set(doc.path, new Uint8Array(await file.arrayBuffer()));
    r.documents.push(doc);
    return done;
  }
  async urls() {
    return new Map<string, string>();
  }
  async download(doc: RecordDoc) {
    return store.files.get(doc.path) ?? new TextEncoder().encode(`Test copy of ${doc.name}`);
  }
  async openTicket(
    id: string,
    category: Category,
    description: string,
    code: string,
  ): Promise<OR<string>> {
    const r = await this.own(id);
    if (!r.ok) return r;
    if (description.length < 10) return fail('describe it in 10 to 2,000 characters');
    const t: FTicket = {
      id: randomUUID(),
      recordId: id,
      category,
      description,
      errorCode: code || null,
      status: 'open',
      routedTo: 'none',
      companyId: null,
      bookingId: null,
      shareWithTechnician: false,
      respondBy: null,
      createdAt: now(),
      events: [],
      parts: [],
    };
    this.event(t, 'owner', 'created');
    r.value.tickets.push(t);
    return { ok: true, value: t.id };
  }
  async ticket(id: string): Promise<TicketDetail | null> {
    const f = this.findTicket(id);
    const uid = await this.uid();
    const side = f && this.tside(f.r, f.t, uid);
    if (!f || !side) return null;
    const o = fakeState.accounts.get(f.r.ownerId);
    return {
      ...this.tjson(f.t, side),
      systemName: f.r.name,
      kwp: f.r.kwp,
      city: f.r.city,
      canSeeRecord: Boolean(this.side(f.r, uid)),
      contact:
        side === 'installer'
          ? {
              name: o?.fullName ?? this.lead(f.r)?.fullName ?? null,
              phone: o?.phone ?? this.lead(f.r)?.phone ?? null,
              email: o?.email ?? null,
              address: f.r.address,
            }
          : null,
      documents: f.r.documents.filter((d) => d.ticketId === id),
    };
  }
  async sendToInstaller(ticketId: string) {
    const f = await this.ownTicket(ticketId);
    if (!f.ok) return f;
    const { r, t } = f.value;
    if (t.status !== 'open' || t.routedTo !== 'none')
      return fail('this request is already with someone');
    if (!r.installerId) return fail('the installer is not on VServe');
    r.shares = [
      ...r.shares.filter((s) => s.companyId !== r.installerId),
      { companyId: r.installerId, expiresAt: null },
    ];
    Object.assign(t, {
      routedTo: 'installer',
      companyId: r.installerId,
      respondBy: new Date(Date.now() + 48 * 3_600_000).toISOString(),
    });
    this.event(t, 'owner', 'routed', `Sent to ${companyName(r.installerId)}`);
    return done;
  }
  async takeBack(ticketId: string) {
    const f = await this.ownTicket(ticketId);
    if (!f.ok) return f;
    const { t } = f.value;
    if (t.routedTo !== 'installer' || !['open', 'assigned', 'visited'].includes(t.status))
      return fail('this cannot be taken back now');
    this.event(t, 'owner', 'routed', `Taken back from ${companyName(t.companyId)}`);
    Object.assign(t, { routedTo: 'none', companyId: null, respondBy: null, status: 'open' });
    return done;
  }
  async answer(ticketId: string, accept: boolean, note: string) {
    const f = this.findTicket(ticketId);
    if (!f || this.tside(f.r, f.t, await this.uid()) !== 'installer')
      return fail('request not found');
    if (f.t.status !== 'open') return fail('this request is already answered');
    if (note.length < 5) return fail('tell the customer when you can come, or why you cannot');
    this.event(f.t, 'installer', accept ? 'accepted' : 'declined', note);
    Object.assign(
      f.t,
      accept
        ? { status: 'assigned', respondBy: null }
        : { routedTo: 'none', companyId: null, respondBy: null },
    );
    return done;
  }
  async linkBooking(ticketId: string, bookingId: string, share: boolean) {
    const f = await this.ownTicket(ticketId);
    if (!f.ok) return f;
    Object.assign(f.value.t, {
      routedTo: 'technicians',
      companyId: null,
      bookingId,
      shareWithTechnician: share,
      respondBy: null,
    });
    this.event(f.value.t, 'owner', 'routed', 'Sent to verified technicians');
    return done;
  }
  async recordWork(
    ticketId: string,
    findings: string,
    fixed: boolean,
    parts: { old: string; item: string; serial: string }[],
  ) {
    const f = this.findTicket(ticketId);
    const side = f && this.tside(f.r, f.t, await this.uid());
    if (!f || !side || side === 'owner') return fail('request not found');
    if (!['assigned', 'visited'].includes(f.t.status)) return fail('accept the request first');
    if (findings.length < 10) return fail('write what you found and did in 10 to 2,000 characters');
    for (const p of parts) {
      if (!okSerial(p.serial) || p.item.length < 2) return fail('check the parts');
      if (p.old && !f.r.assets.some((a) => !a.replacedAt && norm(a.serial) === norm(p.old)))
        return fail('an old serial number is not on this system');
      if (f.r.assets.some((a) => norm(a.serial) === norm(p.serial)))
        return fail('a new serial number is already on this system');
    }
    f.t.parts.push(...parts.map((p) => ({ ...p, old: p.old || null, applied: false })));
    f.t.status = fixed ? 'resolved' : 'visited';
    this.event(f.t, side, 'work', findings);
    return done;
  }
  async approve(ticketId: string, fixed: boolean, note: string) {
    const f = await this.ownTicket(ticketId);
    if (!f.ok) return f;
    const { r, t } = f.value;
    if (t.status !== 'resolved') return fail('there is no finished work to check');
    if (!fixed) {
      if (note.length < 5) return fail('say what is still wrong');
      t.status = 'visited';
      this.event(t, 'owner', 'not_fixed', note);
      return done;
    }
    for (const p of t.parts.filter((x) => !x.applied)) {
      const old = r.assets.find((a) => p.old && !a.replacedAt && norm(a.serial) === norm(p.old));
      this.add(r, {
        kind: old?.kind ?? 'other',
        item: p.item,
        serial: p.serial,
        addedBy: 'service',
        purchasedOn: today(),
      });
      if (old) Object.assign(old, { replacedAt: now(), replacedBy: p.serial });
      p.applied = true;
    }
    t.status = 'closed';
    this.event(t, 'owner', 'approved');
    return done;
  }
  async close(ticketId: string) {
    const f = await this.ownTicket(ticketId);
    if (!f.ok) return f;
    if (f.value.t.status !== 'open' || f.value.t.routedTo !== 'none')
      return fail('take the request back first');
    f.value.t.status = 'closed';
    this.event(f.value.t, 'owner', 'closed');
    return done;
  }
  async ticketForBooking(bookingId: string) {
    this.sync();
    const uid = await this.uid();
    for (const r of store.records.values())
      for (const t of r.tickets)
        if (t.bookingId === bookingId && this.tside(r, t, uid)) return t.id;
    return null;
  }
  async company(companyId: string) {
    this.sync();
    const uid = await this.uid();
    if (!uid || !this.role(companyId, uid)) return null;
    const recs = [...store.records.values()].filter((r) => this.shared(r, companyId));
    return {
      tickets: recs.flatMap((r) =>
        r.tickets
          .filter((t) => t.companyId === companyId && this.tside(r, t, uid) === 'installer')
          .map((t) => ({
            id: t.id,
            category: t.category,
            status: t.status,
            respondBy: t.respondBy,
            createdAt: t.createdAt,
            systemName: r.name,
            city: r.city,
            customer: fakeState.accounts.get(r.ownerId)?.fullName ?? this.lead(r)?.fullName ?? null,
          })),
      ),
      systems: recs.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        kwp: r.kwp,
        expiresAt: r.shares.find((s) => s.companyId === companyId)!.expiresAt,
      })),
    };
  }
  async flags(): Promise<SerialFlag[] | null> {
    if (!(await this.auth.getAccount())?.isAdmin) return null;
    this.sync();
    const find = (id: string | null) => {
      for (const r of store.records.values()) {
        const a = r.assets.find((x) => x.id === id);
        if (a)
          return {
            item: a.item,
            serial: a.serial,
            supplier: a.supplier,
            city: r.city,
            installer: r.installer.name ?? null,
            addedBy: a.addedBy,
            addedAt: r.createdAt,
          };
      }
      return null;
    };
    return store.flags
      .filter((f) => f.status === 'open')
      .map((f) => ({
        ...find(f.assetId)!,
        id: f.id,
        reason: f.reason,
        createdAt: f.at,
        other: find(f.otherId),
      }));
  }
  async decideFlag(id: string, confirm: boolean, note: string) {
    if (!(await this.auth.getAccount())?.isAdmin) return fail('admins only');
    const f = store.flags.find((x) => x.id === id && x.status === 'open');
    if (!f) return fail('already decided');
    if (confirm && note.length < 5) return fail('write what the homeowner should know');
    Object.assign(f, { status: confirm ? 'confirmed' : 'cleared', note: note || null });
    return done;
  }
}
