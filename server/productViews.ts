// Suivi des visites de produits, sans identité : on compte seulement « une vue de ce produit, ce jour-là, depuis ce département ».
// Pas d'adresse réseau, pas de compte, pas de position exacte. Les compteurs sont lus par le vendeur propriétaire du produit.
import type { Express } from 'express';

type Deps = { supabase: any; getAuthedUser: (req: any) => Promise<{ id: string } | null> };

export const DEPARTEMENTS = ['Ouest', 'Nord', 'Sud', 'Artibonite', 'Centre', 'Nord-Est', 'Nord-Ouest', 'Nippes', 'Sud-Est', "Grand'Anse"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
/** Département connu, sinon chaîne vide (jamais de texte libre dans la base). */
export const cleanDepartement = (v: unknown): string => DEPARTEMENTS.find(d => d.toLowerCase() === String(v ?? '').trim().toLowerCase()) || '';

/** Limite simple par adresse : au plus `max` appels par minute. */
export function makeLimiter(max = 60, windowMs = 60000, now: () => number = Date.now) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (key: string): boolean => {
    const t = now(); const h = hits.get(key);
    if (!h || t >= h.reset) { hits.set(key, { n: 1, reset: t + windowMs }); if (hits.size > 5000) for (const [k, v] of hits) if (t >= v.reset) hits.delete(k); return true; }
    h.n++; return h.n <= max;
  };
}

export type ViewRow = { product_id: string; day: string; departement: string; views: number };
export function aggregateViews(rows: ViewRow[]) {
  const byProduct = new Map<string, number>(), byDep = new Map<string, number>(), byDay = new Map<string, number>(); let total = 0;
  for (const r of rows) {
    const v = Number(r.views) || 0; if (v <= 0) continue;
    total += v; byProduct.set(r.product_id, (byProduct.get(r.product_id) || 0) + v);
    byDep.set(r.departement || '', (byDep.get(r.departement || '') || 0) + v); byDay.set(r.day, (byDay.get(r.day) || 0) + v);
  }
  const list = (m: Map<string, number>, key: string) => [...m.entries()].map(([k, views]) => ({ [key]: k, views })).sort((a: any, b: any) => b.views - a.views);
  return { total, by_product: list(byProduct, 'product_id'), by_departement: list(byDep, 'departement'), by_day: [...byDay.entries()].map(([day, views]) => ({ day, views })).sort((a, b) => a.day.localeCompare(b.day)) };
}

export function registerProductViewRoutes(app: Express, { supabase, getAuthedUser }: Deps) {
  const allow = makeLimiter();

  app.post('/api/track/view', async (req, res) => {
    res.status(204).end(); // la réponse ne dépend jamais du suivi : il ne doit ni ralentir ni casser la page
    try {
      const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
      if (!allow(ip)) return;
      const productId = req.body?.productId; if (!isUuid(productId)) return;
      const { data: p } = await supabase.from('products').select('vendor_id').eq('id', productId).maybeSingle();
      if (!p?.vendor_id) return;
      const viewer = await getAuthedUser(req).catch(() => null);
      if (viewer?.id === p.vendor_id) return; // le vendeur qui regarde son propre produit ne compte pas
      await supabase.rpc('track_product_view', { p_product: productId, p_vendor: p.vendor_id, p_dep: cleanDepartement(req.body?.departement) });
    } catch { /* jamais bloquant */ }
  });

  app.get('/api/vendor/views', async (req, res) => {
    const user = await getAuthedUser(req);
    if (!user) return res.status(401).json({ error: 'Authentification requise.' });
    const days = Math.min(90, Math.max(1, Math.floor(Number(req.query.days)) || 30));
    try {
      const since = new Date(Date.now() - days * 86400000 - 5 * 3600000).toISOString().slice(0, 10);
      const { data, error } = await supabase.from('product_views_daily').select('product_id, day, departement, views').eq('vendor_id', user.id).gte('day', since).limit(20000);
      if (error) return res.json({ unavailable: true, total: 0, by_product: [], by_departement: [], by_day: [], days });
      res.json({ ...aggregateViews(data || []), days });
    } catch { res.status(500).json({ error: 'Impossible de charger les visites.' }); }
  });
}
