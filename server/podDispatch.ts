import crypto from 'node:crypto';
import { assertPaymentVerified, getOrCreateDeliveryCode } from './delivery';
import { loadOAuthClients } from './sellerexOAuth';

type Deps = { db: any; clients?: ReturnType<typeof loadOAuthClients>; fetchFn?: typeof fetch; limit?: number };

const firstOf = (items: any, keys: string[]): string | null => {
  let list = items; if (typeof list === 'string') { try { list = JSON.parse(list); } catch { list = []; } }
  const it = Array.isArray(list) ? list[0] : null;
  for (const k of keys) if (it && typeof it[k] === 'string' && it[k]) return String(it[k]).slice(0, 10);
  return null;
};

/** Transmet à Dprinting les commandes PAYÉES (paiement vérifié par le serveur) de produits Dprinting. Une seule fois par commande. */
export async function dispatchPodOrders({ db, clients, fetchFn = fetch, limit = 20 }: Deps): Promise<{ sent: number; failed: number }> {
  const client = (clients ?? loadOAuthClients())['dprinting'];
  if (!client) return { sent: 0, failed: 0 };
  let origin = ''; try { origin = new URL(client.redirectUris[0]).origin; } catch { return { sent: 0, failed: 0 }; }

  const { data: prods } = await db.from('products').select('id, pod_listing_id').eq('pod_provider', 'dprinting');
  if (!prods?.length) return { sent: 0, failed: 0 };
  const listingOf = new Map<string, string>(prods.map((p: any) => [p.id, p.pod_listing_id]));
  const { data: orders } = await db.from('orders').select('*').in('product_id', [...listingOf.keys()]).eq('status', 'payee').order('created_at', { ascending: true }).limit(limit * 3);
  if (!orders?.length) return { sent: 0, failed: 0 };
  const { data: done } = await db.from('pod_dispatches').select('order_id').in('order_id', orders.map((o: any) => o.id));
  const already = new Set((done || []).map((d: any) => d.order_id));

  let sent = 0, failed = 0;
  for (const order of orders.filter((o: any) => !already.has(o.id)).slice(0, limit)) {
    try {
      if (await assertPaymentVerified(db, order)) continue; // pas d'argent entré = rien n'est fabriqué
      const code = await getOrCreateDeliveryCode(db, order.id, order.vendor_id);
      if (code.status !== 200) throw new Error('code de livraison');
      const body = JSON.stringify({
        eventId: crypto.randomUUID(), orderId: order.id, listingId: listingOf.get(order.product_id),
        quantity: Math.max(1, Math.min(100, Number(order.quantity) || 1)),
        sizeId: firstOf(order.items, ['sizeId', 'size', 'taille']),
        colorHex: ((c: string | null) => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : null))(firstOf(order.items, ['couleur', 'color', 'colorHex'])),
        customer: { name: order.client_name || 'Client Vendza', phone: order.client_tel || '', commune: order.delivery_commune || '', department: order.departement || '', address: order.delivery_address || '' },
        deliveryCode: code.body.code,
      });
      const ts = String(Date.now());
      const sig = crypto.createHmac('sha256', client.secret).update(`${ts}.${body}`).digest('hex');
      const r = await fetchFn(`${origin}/api/partner/orders`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-vendza-timestamp': ts, 'x-vendza-signature': sig }, body, signal: AbortSignal.timeout(20_000),
      });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || !j.orderId) throw new Error(`Dprinting a répondu ${r.status}`);
      await db.from('pod_dispatches').upsert({ order_id: order.id, provider: 'dprinting', external_order_id: String(j.orderId), status: 'sent' }, { onConflict: 'order_id' });
      sent++;
    } catch (e: any) {
      failed++;
      console.error('[Dprinting commandes] envoi impossible, nouvel essai plus tard :', order.id, e?.message);
    }
  }
  return { sent, failed };
}
