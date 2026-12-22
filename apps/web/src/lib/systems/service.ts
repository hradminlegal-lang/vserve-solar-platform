import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FILE_TYPES } from '../delivery/service';
import type { OR } from '../market/orders';
import { createSupabaseServerClient } from '../supabase/server';
import { FakeSystems } from './fake';
import type {
  AssetKind,
  Category,
  CompanyService,
  DocKind,
  NewSystem,
  RecordDoc,
  SerialFlag,
  SystemDetail,
  SystemSummary,
  TicketDetail,
} from './types';

export interface SystemService {
  mine(): Promise<SystemSummary[]>;
  detail(id: string): Promise<SystemDetail | null>;
  confirm(id: string): Promise<OR>;
  create(n: NewSystem): Promise<OR<string>>;
  addAssets(
    id: string,
    a: {
      kind: AssetKind;
      item: string;
      serials: string[];
      supplier: string;
      purchased: string | null;
      years: number | null;
    },
  ): Promise<OR>;
  removeAsset(assetId: string): Promise<OR>;
  /** month is the first day, YYYY-MM-01. */
  logProduction(id: string, month: string, kwh: number): Promise<OR>;
  share(id: string, companySlug: string, days: number): Promise<OR>;
  unshare(id: string, companyId: string): Promise<OR>;
  stopTechnician(ticketId: string): Promise<OR>;
  addDocument(id: string, ticketId: string | null, kind: DocKind, file: File): Promise<OR>;
  /** Links that work for 10 minutes, by document id. */
  urls(docs: RecordDoc[]): Promise<Map<string, string>>;
  download(doc: RecordDoc): Promise<Uint8Array | null>;
  openTicket(
    id: string,
    category: Category,
    description: string,
    code: string,
  ): Promise<OR<string>>;
  ticket(id: string): Promise<TicketDetail | null>;
  sendToInstaller(ticketId: string): Promise<OR>;
  takeBack(ticketId: string): Promise<OR>;
  answer(ticketId: string, accept: boolean, note: string): Promise<OR>;
  linkBooking(ticketId: string, bookingId: string, share: boolean): Promise<OR>;
  recordWork(
    ticketId: string,
    findings: string,
    fixed: boolean,
    parts: { old: string; item: string; serial: string }[],
  ): Promise<OR>;
  approve(ticketId: string, fixed: boolean, note: string): Promise<OR>;
  close(ticketId: string): Promise<OR>;
  ticketForBooking(bookingId: string): Promise<string | null>;
  company(companyId: string): Promise<CompanyService | null>;
  flags(): Promise<SerialFlag[] | null>;
  decideFlag(id: string, confirm: boolean, note: string): Promise<OR>;
}

/** Messages the database may raise; all are written to be shown, with a capital and a full stop. */
const KNOWN = new Set([
  'system not found',
  'request not found',
  'sign in first',
  'name the system',
  'enter the system size',
  'check the install date',
  'you can keep 20 systems',
  'write the brand and model',
  'enter at least one serial number',
  'check the serial numbers',
  'check the purchase date',
  'check the warranty years',
  'one of these serial numbers is already on this system',
  'this came from the installer and stays on the record',
  'VServe is checking this serial number, so it stays for now',
  'choose a month since the system started',
  'check the kWh',
  'choose a company',
  'choose how long',
  'this company has no access',
  'choose what is wrong',
  'describe it in 10 to 2,000 characters',
  'close an older request first',
  'this request is already with someone',
  'the installer is not on VServe',
  'this cannot be taken back now',
  'this request is already answered',
  'tell the customer when you can come, or why you cannot',
  'booking not found',
  'accept the request first',
  'write what you found and did in 10 to 2,000 characters',
  'check the parts',
  'an old serial number is not on this system',
  'a new serial number is already on this system',
  'there is no finished work to check',
  'say what is still wrong',
  'take the request back first',
  'a system can have 500 files',
  'write what the homeowner should know',
  'already decided',
  'admins only',
]);
const TEXT: Record<string, string> = {
  'check the serial numbers':
    'Check the serial numbers. Each needs 4 to 60 letters and numbers, with at least one number.',
  'check the kWh': 'Check the kWh. It is more than this system can make in a month.',
  'check the parts':
    'Check the parts. Write each on its own line: old serial, new item, new serial.',
  'file type': 'Use a PDF or a photo.',
};
export const fail = (m?: string): OR<never> => ({
  ok: false,
  message:
    (m && TEXT[m]) ||
    (m && KNOWN.has(m)
      ? `${m[0]!.toUpperCase()}${m.slice(1)}.`
      : 'Something went wrong. Try again.'),
});
const done: OR = { ok: true, value: undefined };

class SupabaseSystems implements SystemService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async call<T>(fn: string, args: Record<string, unknown>): Promise<OR<T>> {
    const { data, error } = await (await this.db()).rpc(fn, args);
    return error ? fail(error.message) : { ok: true, value: data as T };
  }
  private async run(fn: string, args: Record<string, unknown>): Promise<OR> {
    const r = await this.call(fn, args);
    return r.ok ? done : r;
  }
  private async read<T>(fn: string, args: Record<string, unknown>): Promise<T | null> {
    const r = await this.call<T>(fn, args);
    return r.ok ? (r.value ?? null) : null;
  }
  async mine() {
    return (await this.read<SystemSummary[]>('my_systems', {})) ?? [];
  }
  detail(id: string) {
    return this.read<SystemDetail>('system_detail', { p_record: id });
  }
  confirm(id: string) {
    return this.run('confirm_system', { p_record: id });
  }
  create(n: NewSystem) {
    return this.call<string>('add_system', { p: n });
  }
  addAssets(id: string, a: Parameters<SystemService['addAssets']>[1]) {
    return this.run('add_assets', {
      p_record: id,
      p_kind: a.kind,
      p_item: a.item,
      p_serials: a.serials,
      p_supplier: a.supplier,
      p_purchased: a.purchased,
      p_years: a.years,
    });
  }
  removeAsset(assetId: string) {
    return this.run('remove_asset', { p_asset: assetId });
  }
  logProduction(id: string, month: string, kwh: number) {
    return this.run('log_production', { p_record: id, p_month: month, p_kwh: kwh });
  }
  async share(id: string, slug: string, days: number) {
    const { data } = await (await this.db())
      .from('companies_public')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (!data) return fail('choose a company');
    return this.run('share_system', { p_record: id, p_company: data.id, p_days: days });
  }
  unshare(id: string, companyId: string) {
    return this.run('unshare_system', { p_record: id, p_company: companyId });
  }
  stopTechnician(ticketId: string) {
    return this.run('stop_technician_access', { p_ticket: ticketId });
  }
  async addDocument(id: string, ticketId: string | null, kind: DocKind, file: File) {
    if (!FILE_TYPES.includes(file.type)) return fail('file type');
    const path = `${id}/${randomUUID()}.${file.type.split('/')[1]}`;
    const { error } = await (await this.db()).storage
      .from('record-files')
      .upload(path, file, { contentType: file.type });
    if (error) return { ok: false as const, message: 'Could not upload the file. Try again.' };
    return this.run('add_record_document', {
      p_record: id,
      p_ticket: ticketId,
      p_kind: kind,
      p_path: path,
      p_name: file.name,
      p_mime: file.type,
    });
  }
  async urls(docs: RecordDoc[]) {
    const out = new Map<string, string>();
    for (const bucket of ['company-files', 'record-files'] as const) {
      const list = docs.filter((d) => d.bucket === bucket);
      if (!list.length) continue;
      const { data } = await (await this.db()).storage.from(bucket).createSignedUrls(
        list.map((d) => d.path),
        600,
      );
      for (const u of data ?? []) {
        const d = list.find((x) => x.path === u.path);
        if (d && u.signedUrl) out.set(d.id, u.signedUrl);
      }
    }
    return out;
  }
  async download(doc: RecordDoc) {
    const { data } = await (await this.db()).storage.from(doc.bucket).download(doc.path);
    return data ? new Uint8Array(await data.arrayBuffer()) : null;
  }
  openTicket(id: string, category: Category, description: string, code: string) {
    return this.call<string>('open_ticket', {
      p_record: id,
      p_category: category,
      p_description: description,
      p_error: code,
    });
  }
  ticket(id: string) {
    return this.read<TicketDetail>('service_ticket', { p_ticket: id });
  }
  sendToInstaller(ticketId: string) {
    return this.run('send_ticket_to_installer', { p_ticket: ticketId });
  }
  takeBack(ticketId: string) {
    return this.run('take_back_ticket', { p_ticket: ticketId });
  }
  answer(ticketId: string, accept: boolean, note: string) {
    return this.run('answer_ticket', { p_ticket: ticketId, p_accept: accept, p_note: note });
  }
  linkBooking(ticketId: string, bookingId: string, share: boolean) {
    return this.run('link_ticket_booking', {
      p_ticket: ticketId,
      p_booking: bookingId,
      p_share: share,
    });
  }
  recordWork(
    ticketId: string,
    findings: string,
    fixed: boolean,
    parts: { old: string; item: string; serial: string }[],
  ) {
    return this.run('record_service_work', {
      p_ticket: ticketId,
      p_findings: findings,
      p_fixed: fixed,
      p_parts: parts,
    });
  }
  approve(ticketId: string, fixed: boolean, note: string) {
    return this.run('approve_service', { p_ticket: ticketId, p_fixed: fixed, p_note: note });
  }
  close(ticketId: string) {
    return this.run('close_ticket', { p_ticket: ticketId });
  }
  ticketForBooking(bookingId: string) {
    return this.read<string>('ticket_for_booking', { p_booking: bookingId });
  }
  company(companyId: string) {
    return this.read<CompanyService>('company_service', { p_company: companyId });
  }
  flags() {
    return this.read<SerialFlag[]>('admin_serial_flags', {});
  }
  decideFlag(id: string, confirm: boolean, note: string) {
    return this.run('admin_decide_serial', { p_flag: id, p_confirm: confirm, p_note: note });
  }
}

export function getSystemService(): SystemService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeSystems() : d === 'supabase' ? new SupabaseSystems() : null;
}
