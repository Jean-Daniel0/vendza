// Intérêt des clients pour les produits d'un vendeur : combien de personnes ont ces produits dans leur panier.
// Seuls des totaux sont renvoyés : jamais l'identité des clients.
import type { Express } from 'express';

type Deps = { supabase: any; getAuthedUser: (req: any) => Promise<{ id: string } | null> };

export function countCartInterest(cartRows: Array<{ product_id: string; user_id: string }>) {
  const byProduct = new Map<string, Set<string>>(); const all = new Set<string>();
  for (const r of cartRows) {
    if (!r.product_id || !r.user_id) continue;
    (byProduct.get(r.product_id) || byProduct.set(r.product_id, new Set()).get(r.product_id)!).add(r.user_id); all.add(r.user_id);
  }
  return { in_carts: all.size, by_product: [...byProduct.entries()].map(([product_id, s]) => ({ product_id, carts: s.size })).sort((a, b) => b.carts - a.carts) };
}

export function registerVendorInsightsRoutes(app: Express, { supabase, getAuthedUser }: Deps) {
  app.get('/api/vendor/interest', async (req, res) => {
    const user = await getAuthedUser(req);
    if (!user) return res.status(401).json({ error: 'Authentification requise.' });
    try {
      const { data: prods } = await supabase.from('products').select('id').eq('vendor_id', user.id).limit(1000);
      const ids = (prods || []).map((p: any) => p.id);
      if (!ids.length) return res.json({ in_carts: 0, by_product: [] });
      const { data: rows } = await supabase.from('cart_items').select('product_id, user_id').in('product_id', ids).limit(5000);
      res.json(countCartInterest(rows || []));
    } catch { res.status(500).json({ error: 'Impossible de charger les paniers.' }); }
  });
}
