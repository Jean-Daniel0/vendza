import type { Express, Request, Response } from 'express';

/** Limite simple par adresse IP : empêche d'utiliser la vérification pour fouiller la liste des comptes. */
export function makeLimiter(max: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const t = now();
    const recent = (hits.get(key) ?? []).filter(x => t - x < windowMs);
    if (recent.length >= max) { hits.set(key, recent); return false; }
    recent.push(t); hits.set(key, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(x => t - x < windowMs)) hits.delete(k);
    return true;
  };
}

type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };

/** POST /api/auth/email-status { email } -> { status: 'none' | 'unconfirmed' | 'confirmed' | 'unknown' }.
 *  'unknown' = vérification impossible : l'inscription continue normalement. */
export function registerEmailStatus(app: Express, supabase: Rpc) {
  const allowed = makeLimiter(8, 60_000);
  app.post('/api/auth/email-status', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]{1,64}@[^\s@]{1,255}$/.test(email) || email.length > 254) return res.status(400).json({ error: 'Adresse invalide.' });
    if (!allowed(req.ip || 'inconnu')) return res.status(429).json({ error: 'Trop d’essais, patientez une minute.' });
    try {
      const { data, error } = await supabase.rpc('email_status', { p_email: email });
      if (error || !['none', 'unconfirmed', 'confirmed'].includes(String(data))) return res.json({ status: 'unknown' });
      res.json({ status: data });
    } catch { res.json({ status: 'unknown' }); }
  });
}
