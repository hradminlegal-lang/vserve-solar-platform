// Odoo: VServe's own shop orders become draft quotations, and Odoo's free stock updates VServe's
// listings. Shared by the odoo-sync Edge Function and the web app's tests. No imports.
//
// Odoo 19+ uses the JSON-2 API (/json/2/<model>/<method>, bearer key). Older versions use JSON-RPC,
// chosen by setting ODOO_LOGIN. Records are never deleted and quotations are never confirmed here.

type J = Record<string, unknown>;
export type Domain = [string, string, unknown][];

/** One model call with named arguments. JSON-RPC needs create()'s list by position. */
export interface OdooRpc {
  call(
    model: string,
    method: string,
    ids: number[] | null,
    args: [string, unknown][],
  ): Promise<unknown>;
}
export interface OdooConfig {
  url: string;
  db: string;
  key: string;
  /** Set for Odoo 18 and older only. */
  login?: string;
}

export function odooRpc(c: OdooConfig, f: typeof fetch = fetch): OdooRpc {
  const base = c.url.replace(/\/+$/, '');
  if (!base.startsWith('https://')) throw new Error('odoo url must use https');
  const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
    const res = await f(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`odoo ${res.status}`);
    return res.json();
  };
  if (!c.login)
    return {
      call: (model, method, ids, args) =>
        post(
          `/json/2/${model}/${method}`,
          { ...(ids ? { ids } : {}), ...Object.fromEntries(args) },
          { authorization: `bearer ${c.key}`, 'x-odoo-database': c.db },
        ),
    };
  const rpc = async (service: string, method: string, args: unknown[]) => {
    const out = (await post('/jsonrpc', {
      jsonrpc: '2.0',
      method: 'call',
      id: 1,
      params: { service, method, args },
    })) as { result?: unknown; error?: { data?: { name?: string } } };
    // The exception's name only: its message can hold customer details.
    if (out.error) throw new Error(`odoo ${out.error.data?.name ?? 'error'}`);
    return out.result;
  };
  let uid: Promise<unknown> | null = null;
  return {
    async call(model, method, ids, args) {
      uid ??= rpc('common', 'login', [c.db, c.login, c.key]);
      const u = await uid;
      if (!u) throw new Error('odoo login refused');
      const byPosition = method === 'create';
      const positional = [...(ids ? [ids] : []), ...(byPosition ? args.map(([, v]) => v) : [])];
      const named = byPosition ? {} : Object.fromEntries(args);
      return rpc('object', 'execute_kw', [c.db, u, c.key, model, method, positional, named]);
    },
  };
}

export interface OrderPayload {
  number: string;
  status: string;
  fulfilment: 'delivery' | 'pickup';
  buyerId: string;
  buyerName: string;
  email: string | null;
  phone: string;
  address: string | null;
  note: string | null;
  deliveryFeeCentavos: number;
  totalCentavos: number;
  items: { sku: string | null; name: string; qty: number; unitPriceCentavos: number }[];
}

/** An error whose text is safe to show staff (no customer details). */
export class SyncError extends Error {}

const php = (c: number) =>
  `PHP ${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const search = (rpc: OdooRpc, model: string, domain: Domain, fields: string[]) =>
  rpc.call(model, 'search_read', null, [
    ['domain', domain],
    ['fields', fields],
  ]) as Promise<J[]>;
async function create(rpc: OdooRpc, model: string, vals: J): Promise<number> {
  const out = await rpc.call(model, 'create', null, [['vals_list', [vals]]]);
  const id = Array.isArray(out) ? out[0] : out;
  if (typeof id !== 'number') throw new SyncError(`Odoo did not return the new ${model}`);
  return id;
}

/** The quotation for one of our order numbers, if Odoo already has it. */
const findOrder = async (rpc: OdooRpc, number: string) =>
  (await search(rpc, 'sale.order', [['client_order_ref', '=', number]], ['id']))[0]?.id as
    | number
    | undefined;

/** Creates the draft quotation once: a retry finds the first one by our order number. */
export async function pushOrder(rpc: OdooRpc, o: OrderPayload): Promise<number | null> {
  const existing = await findOrder(rpc, o.number);
  if (existing) return existing;
  if (o.status === 'cancelled' || o.status === 'refunded') return null;
  const missing = o.items.find((i) => !i.sku);
  if (missing) throw new SyncError(`No Odoo SKU on the listing for ${missing.name}`);
  const skus = [...new Set(o.items.map((i) => i.sku!))];
  const products = await search(
    rpc,
    'product.product',
    [['default_code', 'in', skus]],
    ['id', 'default_code'],
  );
  const bySku = new Map<string, number>();
  for (const p of products) {
    const sku = String(p.default_code);
    if (bySku.has(sku)) throw new SyncError(`Two Odoo products share the SKU ${sku}`);
    bySku.set(sku, p.id as number);
  }
  const unknown = skus.find((s) => !bySku.has(s));
  if (unknown) throw new SyncError(`Odoo has no product with SKU ${unknown}`);

  const ref = `VSOLAR-${o.buyerId}`;
  const partner =
    ((await search(rpc, 'res.partner', [['ref', '=', ref]], ['id']))[0]?.id as
      | number
      | undefined) ??
    (await create(rpc, 'res.partner', {
      name: o.buyerName,
      ref,
      phone: o.phone,
      ...(o.email ? { email: o.email } : {}),
      ...(o.address ? { street: o.address } : {}),
    }));
  const note = [
    `VServe Solar shop order ${o.number}. Paid online: ${php(o.totalCentavos)}, VAT included.`,
    o.fulfilment === 'pickup' ? 'Pickup by the buyer.' : `Deliver to: ${o.address ?? ''}`,
    `Mobile: ${o.phone}`,
    o.deliveryFeeCentavos ? `Delivery fee paid: ${php(o.deliveryFeeCentavos)} (add a line).` : '',
    o.note ? `Buyer's note: ${o.note}` : '',
    'Unit prices include VAT. Check the taxes before confirming.',
  ]
    .filter(Boolean)
    .join('\n');
  return create(rpc, 'sale.order', {
    partner_id: partner,
    client_order_ref: o.number,
    note,
    order_line: o.items.map((i) => [
      0,
      0,
      {
        product_id: bySku.get(i.sku!)!,
        product_uom_qty: i.qty,
        price_unit: i.unitPriceCentavos / 100,
      },
    ]),
  });
}

/** Tells staff on the quotation itself. Nothing is cancelled or deleted in Odoo by the platform. */
export async function noteCancelled(rpc: OdooRpc, number: string): Promise<number | null> {
  const id = await findOrder(rpc, number);
  if (!id) return null;
  await rpc.call(
    'sale.order',
    'message_post',
    [id],
    [['body', `Shop order ${number} was cancelled or refunded on VServe Solar. Do not ship it.`]],
  );
  return id;
}

export interface OdooSyncDeps {
  rpc: OdooRpc;
  claim(): Promise<{ id: string; kind: 'order' | 'cancel'; payload: OrderPayload }[]>;
  finish(id: string, ok: boolean, odooId: number | null, error: string | null): Promise<void>;
  skus(): Promise<string[]>;
  applyStock(stock: Record<string, number>): Promise<number>;
  log(msg: string): void;
}

const reason = (e: unknown) =>
  e instanceof SyncError || (e instanceof Error && e.message.startsWith('odoo '))
    ? e.message
    : 'No answer from Odoo';

export async function syncOdoo(
  d: OdooSyncDeps,
): Promise<{ done: number; failed: number; stock: number | null }> {
  let done = 0;
  let failed = 0;
  for (const j of await d.claim()) {
    try {
      const id =
        j.kind === 'order'
          ? await pushOrder(d.rpc, j.payload)
          : await noteCancelled(d.rpc, j.payload.number);
      await d.finish(j.id, true, id, null);
      done++;
    } catch (e) {
      await d.finish(j.id, false, null, reason(e));
      failed++;
    }
  }
  // Stock: a SKU that Odoo does not return (or returns twice) keeps its last stock.
  let stock: number | null = null;
  const skus = await d.skus();
  if (skus.length) {
    try {
      const rows = await search(
        d.rpc,
        'product.product',
        [['default_code', 'in', skus]],
        ['default_code', 'free_qty'],
      );
      const seen = new Map<string, number | null>();
      for (const r of rows) {
        const sku = String(r.default_code);
        seen.set(sku, seen.has(sku) || typeof r.free_qty !== 'number' ? null : r.free_qty);
      }
      stock = await d.applyStock(
        Object.fromEntries([...seen].filter((x): x is [string, number] => x[1] !== null)),
      );
    } catch (e) {
      d.log(`odoo-sync: stock ${reason(e)}`);
    }
  }
  return { done, failed, stock };
}
