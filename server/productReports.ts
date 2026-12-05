import type { Express, Request, Response } from 'express';
import express from 'express';

export const REPORT_REASONS = ['contrefacon', 'contenu_interdit', 'arnaque', 'autre'] as const;

type Deps = { supabase: any; getAuthedUser: (req: Request) => Promise<{ id: string } | null> };

/** POST /api/products/:id/report : un utilisateur connecté signale un produit (un seul signalement par personne et par produit). */
export function registerProductReports(app: Express, { supabase, getAuthedUser }: Deps) {
  const hits = new Map<string, number[]>();
  const limited = (id: string): boolean => {
    const now = Date.now(); const list = (hits.get(id) || []).filter(t => now - t < 3_600_000);
    list.push(now); hits.set(id, list); return list.length > 10;
  };
  app.post('/api/products/:id/report', express.json({ limit: '4kb' }), async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    const user = await getAuthedUser(req);
    if (!user) return res.status(401).json({ error: 'Connectez-vous pour signaler un produit.' });
    if (limited(user.id)) return res.status(429).json({ error: 'Trop de signalements. Réessayez plus tard.' });
    const productId = String(req.params.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(productId)) return res.status(400).json({ error: 'Produit invalide.' });
    const reason = String(req.body?.reason || '');
    if (!(REPORT_REASONS as readonly string[]).includes(reason)) return res.status(400).json({ error: 'Choisissez un motif.' });
    const details = String(req.body?.details || '').trim().slice(0, 500) || null;
    const { data: product } = await supabase.from('products').select('id').eq('id', productId).maybeSingle();
    if (!product) return res.status(404).json({ error: 'Produit introuvable.' });
    const { error } = await supabase.from('product_reports').upsert({ product_id: productId, reporter_id: user.id, reason, details }, { onConflict: 'product_id,reporter_id' });
    if (error) { console.error('[Signalement] échec :', error.message); return res.status(500).json({ error: 'Signalement impossible pour le moment.' }); }
    res.status(201).json({ ok: true });
  });
}
