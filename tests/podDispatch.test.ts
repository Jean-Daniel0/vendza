import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { dispatchPodOrders } from '../server/podDispatch';
import { loadOAuthClients } from '../server/sellerexOAuth';

const SECRET = 's'.repeat(40);
const clients = loadOAuthClients({ DPRINTING_OAUTH_SECRET: SECRET, DPRINTING_REDIRECT_URIS: 'https://dprinting.example/auth/vendza/callback' });
const T: Record<string, any[]> = {
  products: [{ id: 'p1', pod_provider: 'dprinting', pod_listing_id: 'L1' }, { id: 'p2', pod_provider: null }],
  orders: [
    { id: 'o1', product_id: 'p1', vendor_id: 'v1', status: 'payee', quantity: 2, client_name: 'Marie', client_tel: '3700', delivery_commune: 'Delmas', departement: 'Ouest', delivery_address: 'Rue 2', payment_reference: 'R1', items: [{ productId: 'p1', size: 'M' }], created_at: '1' },
    { id: 'o2', product_id: 'p1', vendor_id: 'v1', status: 'payee', quantity: 1, payment_reference: 'R2-non-verifie', items: [], created_at: '2' },
    { id: 'o3', product_id: 'p2', vendor_id: 'v1', status: 'payee', quantity: 1, payment_reference: 'R3', items: [], created_at: '3' },
  ],
  verified_payments: [{ reference: 'R1', amount: null, payment_method: 'moncash' }, { reference: 'R3', amount: null, payment_method: 'moncash' }],
  order_delivery_codes: [], pod_dispatches: [],
};
function from(t: string) {
  let rows = [...(T[t] || [])]; let pending: any = null;
  const q: any = {
    select: () => q, eq: (k: string, v: any) => { rows = rows.filter(r => r[k] === v); return q; },
    in: (k: string, vs: any[]) => { rows = rows.filter(r => vs.includes(r[k])); return q; },
    or: () => q, order: () => q, limit: (n: number) => { rows = rows.slice(0, n); return q; },
    maybeSingle: async () => ({ data: rows[0] ?? null }),
    insert: async (r: any) => { T[t].push(...[].concat(r)); return { error: null }; },
    upsert: async (r: any) => { T[t] = T[t].filter(x => x.order_id !== r.order_id); T[t].push(r); return { error: null }; },
    then: (res: any) => res({ data: rows, error: null }),
  };
  void pending; return q;
}
const db = { from };
const calls: any[] = [];
const fetchFn = (async (url: string, init: any) => {
  calls.push({ url, init, body: JSON.parse(init.body) });
  const expected = crypto.createHmac('sha256', SECRET).update(`${init.headers['x-vendza-timestamp']}.${init.body}`).digest('hex');
  assert.equal(init.headers['x-vendza-signature'], expected);
  return new Response(JSON.stringify({ orderId: 'D-1', number: 1 }), { status: 201 });
}) as any;

(async () => {
  const r1 = await dispatchPodOrders({ db, clients, fetchFn });
  assert.deepEqual(r1, { sent: 1, failed: 0 }, 'seule la commande payée et vérifiée part');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://dprinting.example/api/partner/orders');
  assert.equal(calls[0].body.orderId, 'o1'); assert.equal(calls[0].body.listingId, 'L1'); assert.equal(calls[0].body.quantity, 2);
  assert.equal(calls[0].body.sizeId, 'M'); assert.equal(calls[0].body.customer.commune, 'Delmas');
  assert.match(calls[0].body.deliveryCode, /^[A-Z0-9]{8}$/);
  const r2 = await dispatchPodOrders({ db, clients, fetchFn });
  assert.deepEqual(r2, { sent: 0, failed: 0 }, 'jamais deux fois');
  assert.equal(calls.length, 1);
  assert.deepEqual(await dispatchPodOrders({ db, clients: {}, fetchFn }), { sent: 0, failed: 0 }, 'inactif sans configuration');
  console.log('Envoi des commandes à Dprinting : OK');
})().catch(e => { console.error(e); process.exit(1); });
