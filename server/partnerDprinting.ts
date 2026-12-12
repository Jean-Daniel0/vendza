import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { checkEligibility, loadOAuthClients, safeEqual } from './sellerexOAuth';

/** Prix minimum de vente : le coût du partenaire doit rester couvert après la commission maximale du forfait. */
export const MAX_COMMISSION: Record<string, number> = { pro_local: 0.15, pro_national: 0.10 };
export const priceFloor = (cost: number, plan: string): number => Math.ceil(cost / (1 - (MAX_COMMISSION[plan] ?? 0.2)));

export const verifySignature = (secret: string, timestamp: string, body: string, signature: string, now = Date.now()): boolean => {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 5 * 60_000) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return safeEqual(expected, String(signature || ''));
};

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

type Preview = { view: string; url: string; sha256: string | null };
type Body = { eventId: string; vendorId: string; listingId: string; title: string; priceHtg: number; costHtg: number; productType: string; previews: Preview[]; description: string; deliveryTime: string; sizes: string[]; colors: string[]; colorPreviews: (Preview & { hex: string })[] };
const DELIVERY = ['3 à 5 jours', '5 à 7 jours', '7 à 10 jours', '10 à 14 jours'];

function parseBody(b: any): Body | null {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!b || typeof b !== 'object') return null;
  if (!uuid.test(String(b.vendorId)) || !uuid.test(String(b.listingId)) || !uuid.test(String(b.eventId))) return null;
  const title = String(b.title || '').trim();
  if (title.length < 3 || title.length > 80) return null;
  const price = Number(b.priceHtg), cost = Number(b.costHtg);
  if (!Number.isInteger(price) || !Number.isInteger(cost) || price <= 0 || cost <= 0 || price > 10_000_000) return null;
  if (!Array.isArray(b.previews) || b.previews.length < 1 || b.previews.length > 2) return null;
  const previews: Preview[] = [];
  for (const p of b.previews) {
    if (!['face', 'back'].includes(String(p?.view)) || typeof p?.url !== 'string') return null;
    previews.push({ view: p.view, url: p.url, sha256: typeof p.sha256 === 'string' && /^[0-9a-f]{64}$/.test(p.sha256) ? p.sha256 : null });
  }
  if (!previews.some(p => p.view === 'face')) return null;
  previews.sort((a, b) => (a.view === 'face' ? 0 : 1) - (b.view === 'face' ? 0 : 1)); // la face est l'image principale
  const sizes = Array.isArray(b.sizes) ? b.sizes.filter((x: any) => typeof x === 'string' && /^[A-Za-z0-9]{1,6}$/.test(x)).slice(0, 12) : [];
  const colors = Array.isArray(b.colors) ? b.colors.filter((x: any) => typeof x === 'string' && /^#[0-9a-fA-F]{6}$/.test(x)).slice(0, 4) : [];
  const colorPreviews: (Preview & { hex: string })[] = [];
  for (const p of Array.isArray(b.colorPreviews) ? b.colorPreviews.slice(0, 4) : []) {
    if (typeof p?.url !== 'string' || typeof p?.hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(p.hex)) return null;
    colorPreviews.push({ view: 'face', hex: p.hex, url: p.url, sha256: typeof p.sha256 === 'string' && /^[0-9a-f]{64}$/.test(p.sha256) ? p.sha256 : null });
  }
  const description = String(b.description || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, 1000);
  const deliveryTime = DELIVERY.includes(String(b.deliveryTime)) ? String(b.deliveryTime) : '5 à 10 jours';
  return { eventId: b.eventId, vendorId: b.vendorId, listingId: b.listingId, title, priceHtg: price, costHtg: cost, productType: String(b.productType || '').slice(0, 40), previews, description, deliveryTime, sizes, colors, colorPreviews };
}

type Deps = { supabase: any; clients?: ReturnType<typeof loadOAuthClients>; fetchFn?: typeof fetch };

/** POST /api/partner/dprinting/status : Dprinting demande lesquels de ses produits existent encore (le vendeur a pu en supprimer). Message signé. */
export function registerPartnerStatus(app: Express, { supabase, clients }: Deps) {
  app.post('/api/partner/dprinting/status', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    const client = (clients ?? loadOAuthClients())['dprinting'];
    if (!client) return res.status(404).json({ error: 'Non disponible.' });
    if (!verifySignature(client.secret, String(req.header('x-dprinting-timestamp') || ''), JSON.stringify(req.body ?? {}), String(req.header('x-dprinting-signature') || ''))) {
      return res.status(401).json({ error: 'Signature invalide.' });
    }
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ids: unknown = req.body?.listingIds;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || !ids.every(i => typeof i === 'string' && uuid.test(i))) return res.status(400).json({ error: 'Message invalide.' });
    const { data, error } = await supabase.from('products').select('pod_listing_id').eq('pod_provider', 'dprinting').in('pod_listing_id', ids);
    if (error) return res.status(500).json({ error: 'Lecture impossible.' });
    res.json({ existing: (data || []).map((r: any) => r.pod_listing_id) });
  });
}

/** POST /api/partner/dprinting/products : Dprinting publie un produit chez un vendeur éligible. Message signé, rejouable sans doublon. */
export function registerPartnerDprinting(app: Express, { supabase, clients, fetchFn = fetch }: Deps) {
  app.post('/api/partner/dprinting/products', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    const client = (clients ?? loadOAuthClients())['dprinting'];
    if (!client) return res.status(404).json({ error: 'Non disponible.' });
    if (!verifySignature(client.secret, String(req.header('x-dprinting-timestamp') || ''), JSON.stringify(req.body ?? {}), String(req.header('x-dprinting-signature') || ''))) {
      return res.status(401).json({ error: 'Signature invalide.' });
    }
    const body = parseBody(req.body);
    if (!body) return res.status(400).json({ error: 'Message invalide.' });

    // Les images ne peuvent venir que du site du partenaire (même origine que son adresse de retour), en https.
    const allowedOrigins = new Set(client.redirectUris.map(u => { try { return new URL(u).origin; } catch { return ''; } }));
    for (const p of [...body.previews, ...body.colorPreviews]) {
      let o = ''; try { const u = new URL(p.url); o = u.origin; if (u.protocol !== 'https:' && !/^http:\/\/localhost/.test(p.url)) o = ''; } catch { /* invalide */ }
      if (!o || !allowedOrigins.has(o)) return res.status(400).json({ error: 'Adresse d’image refusée.' });
    }

    const { data: profile } = await supabase.from('profiles').select('statut_verification, plan, plan_expires_at').eq('id', body.vendorId).maybeSingle();
    const el = checkEligibility(profile);
    if (el.ok === false) return res.status(403).json({ error: el.message, code: el.code });
    if (body.priceHtg < priceFloor(body.costHtg, el.plan)) return res.status(400).json({ error: 'Prix de vente trop bas.' });

    const { data: existing } = await supabase.from('products').select('id').eq('pod_provider', 'dprinting').eq('pod_listing_id', body.listingId).maybeSingle();
    if (existing) return res.json({ productId: existing.id, duplicate: true });

    // Copie des aperçus dans notre propre stockage : après ça Vendza ne dépend plus du site du partenaire.
    const urls: string[] = [];
    const colorImages: Record<string, string> = {};
    try {
      for (const [i, p] of [...body.previews, ...body.colorPreviews].entries()) {
        const r = await fetchFn(p.url, { signal: AbortSignal.timeout(15_000) });
        if (!r.ok) throw new Error('image');
        const type = String(r.headers.get('content-type') || '').split(';')[0].trim();
        const ext = TYPES[type];
        if (!ext) throw new Error('type');
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) throw new Error('taille');
        if (p.sha256 && crypto.createHash('sha256').update(buf).digest('hex') !== p.sha256) throw new Error('empreinte');
        const path = `pod/${body.vendorId}/${body.listingId}-${i}.${ext}`;
        const up = await supabase.storage.from('images').upload(path, buf, { contentType: type, upsert: true });
        if (up.error) throw new Error('stockage');
        const publicUrl = supabase.storage.from('images').getPublicUrl(path).data.publicUrl;
        if (i < body.previews.length) urls.push(publicUrl); else colorImages[(p as any).hex] = publicUrl;
      }
    } catch (e: any) {
      console.error('[Dprinting partenaire] copie des images impossible :', e?.message);
      return res.status(502).json({ error: 'Images indisponibles. Réessayez.' });
    }

    const row: any = {
      vendor_id: body.vendorId, name: body.title,
      description: body.description || 'Produit personnalisé, fabriqué à la demande par Dprinting et livré en Haïti.',
      price: body.priceHtg, stock: 9999, image_url: urls[0], gallery: urls.slice(1), category: 'Personnalisé',
      delivery_time: body.deliveryTime, tailles: body.sizes.join(','), ...(body.colors.length ? { colors: body.colors } : {}), status: 'published', is_active: true,
      pod_provider: 'dprinting', pod_listing_id: body.listingId, pod_cost: body.costHtg,
    };
    const insertRow = (r: any) => supabase.from('products').insert([r]).select('id').maybeSingle();
    // Photos par couleur : si la colonne n'existe pas encore, on publie sans (le produit reste vendable avec sa photo principale).
    let { data: created, error } = await insertRow(Object.keys(colorImages).length ? { ...row, color_images: colorImages } : row);
    if (error && /color_images/.test(String(error.message))) ({ data: created, error } = await insertRow(row));
    if (error || !created) {
      console.error('[Dprinting partenaire] produit non créé :', error?.message);
      return res.status(500).json({ error: 'Création impossible.' });
    }
    res.status(201).json({ productId: created.id });
  });
}
