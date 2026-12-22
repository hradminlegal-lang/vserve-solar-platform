import {
  noteCancelled,
  type OdooRpc,
  odooRpc,
  type OrderPayload,
  pushOrder,
  syncOdoo,
} from '@fn/_shared/odoo';
import { describe, expect, it, vi } from 'vitest';

const order: OrderPayload = {
  number: 'VS-000012',
  status: 'paid',
  fulfilment: 'delivery',
  buyerId: 'u1',
  buyerName: 'Rosa Santos',
  email: 'rosa@example.com',
  phone: '+639171234567',
  address: '12 Mabini St, Cabuyao',
  note: null,
  deliveryFeeCentavos: 50000,
  totalCentavos: 1050000,
  items: [{ sku: 'TR-600', name: 'Trina 600', qty: 2, unitPriceCentavos: 500000 }],
};

/** A small in-memory Odoo: products by SKU, partners and quotations. */
function fakeOdoo(products: Record<string, unknown>[]) {
  const db: Record<string, Record<string, unknown>[]> = {
    'product.product': products,
    'res.partner': [],
    'sale.order': [],
  };
  const calls: string[] = [];
  const rpc: OdooRpc = {
    async call(model, method, ids, args) {
      calls.push(`${model}.${method}`);
      const a = Object.fromEntries(args) as Record<string, never>;
      if (method === 'search_read') {
        const [[field, op, value]] = a.domain as unknown as [[string, string, unknown]];
        return db[model]!.filter((r) =>
          op === 'in' ? (value as unknown[]).includes(r[field]) : r[field] === value,
        );
      }
      if (method === 'create') {
        const [vals] = a.vals_list as unknown as Record<string, unknown>[];
        db[model]!.push({ id: db[model]!.length + 100, ...vals });
        return [db[model]!.at(-1)!.id];
      }
      if (method === 'message_post') return ids![0];
      throw new Error(`unexpected ${method}`);
    },
  };
  return { rpc, db, calls };
}
const TRINA = { id: 7, default_code: 'TR-600', free_qty: 12 };

describe('Odoo sync', () => {
  it('makes one draft quotation, and a retry finds it again', async () => {
    const o = fakeOdoo([TRINA]);
    expect(await pushOrder(o.rpc, order)).toBe(100);
    expect(await pushOrder(o.rpc, order)).toBe(100);
    expect(o.db['sale.order']).toHaveLength(1);
    expect(o.db['sale.order']![0]).toMatchObject({
      client_order_ref: 'VS-000012',
      order_line: [[0, 0, { product_id: 7, product_uom_qty: 2, price_unit: 5000 }]],
    });
    expect(o.db['sale.order']![0]!.note).toContain('Delivery fee paid: PHP 500.00');
    // Never confirms, cancels or deletes.
    expect(new Set(o.calls.map((c) => c.split('.').at(-1)))).toEqual(
      new Set(['search_read', 'create']),
    );
  });
  it('reuses the customer for a second order', async () => {
    const o = fakeOdoo([TRINA]);
    await pushOrder(o.rpc, order);
    await pushOrder(o.rpc, { ...order, number: 'VS-000013' });
    expect(o.db['res.partner']).toHaveLength(1);
  });
  it('says which SKU is missing or doubled, and creates nothing', async () => {
    const none = fakeOdoo([]);
    await expect(pushOrder(none.rpc, order)).rejects.toThrow('Odoo has no product with SKU TR-600');
    const two = fakeOdoo([TRINA, { ...TRINA, id: 8 }]);
    await expect(pushOrder(two.rpc, order)).rejects.toThrow('Two Odoo products share the SKU');
    const blank = { ...order, items: [{ ...order.items[0]!, sku: null }] };
    await expect(pushOrder(two.rpc, blank)).rejects.toThrow('No Odoo SKU on the listing');
    expect(none.db['res.partner']!.length + two.db['sale.order']!.length).toBe(0);
  });
  it('does not create an order that was cancelled first; notes one that exists', async () => {
    const o = fakeOdoo([TRINA]);
    expect(await pushOrder(o.rpc, { ...order, status: 'cancelled' })).toBeNull();
    expect(await noteCancelled(o.rpc, order.number)).toBeNull();
    await pushOrder(o.rpc, order);
    expect(await noteCancelled(o.rpc, order.number)).toBe(100);
    expect(o.calls.at(-1)).toBe('sale.order.message_post');
  });
  it('one failed job does not stop the next, and unclear stock is left alone', async () => {
    const o = fakeOdoo([
      TRINA,
      { id: 8, default_code: 'X', free_qty: 1 },
      { id: 9, default_code: 'X', free_qty: 5 },
    ]);
    const finish = vi.fn(async () => {});
    const applyStock = vi.fn(async () => 1);
    const out = await syncOdoo({
      rpc: o.rpc,
      claim: async () => [
        {
          id: 'j1',
          kind: 'order',
          payload: { ...order, items: [{ ...order.items[0]!, sku: 'NO' }] },
        },
        { id: 'j2', kind: 'order', payload: { ...order, number: 'VS-000014' } },
      ],
      finish,
      skus: async () => ['TR-600', 'X', 'GONE'],
      applyStock,
      log: () => {},
    });
    expect(out).toEqual({ done: 1, failed: 1, stock: 1 });
    expect(finish).toHaveBeenCalledWith('j1', false, null, 'Odoo has no product with SKU NO');
    expect(applyStock).toHaveBeenCalledWith({ 'TR-600': 12 });
  });
  it('speaks JSON-2 on Odoo 19 and JSON-RPC below it', async () => {
    const f = vi.fn(async (url: string) =>
      url.endsWith('/jsonrpc') ? Response.json({ result: 5 }) : Response.json([101]),
    );
    const cfg = { url: 'https://odoo.example/', db: 'main', key: 'k' };
    const args: [string, unknown][] = [['vals_list', [{ name: 'A' }]]];
    await odooRpc(cfg, f as unknown as typeof fetch).call('res.partner', 'create', null, args);
    expect(f.mock.calls[0]![0]).toBe('https://odoo.example/json/2/res.partner/create');
    const old = odooRpc({ ...cfg, login: 'api@vserve' }, f as unknown as typeof fetch);
    await old.call('sale.order', 'message_post', [3], [['body', 'x']]);
    const calls = f.mock.calls as unknown as [string, { body: string }][];
    expect(JSON.parse(calls[2]![1].body).params.args.slice(1)).toEqual([
      5,
      'k',
      'sale.order',
      'message_post',
      [[3]],
      { body: 'x' },
    ]);
    expect(() => odooRpc({ ...cfg, url: 'http://odoo.example' })).toThrow('https');
  });
});
