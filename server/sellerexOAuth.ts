// « Se connecter avec Vendza » pour les partenaires (Dprinting) : flux à code à usage unique + PKCE.
// 1) Le vendeur se connecte sur Sellerex ; le serveur vérifie son éligibilité et délivre un code (60 s, usage unique).
// 2) Le serveur du partenaire échange ce code (avec son secret et le vérificateur PKCE) contre l'identité du vendeur.
// Aucun jeton de session Vendza ne sort : le partenaire apprend seulement qui est le vendeur et son forfait.
import crypto from 'node:crypto';
import express from 'express';
import type { Express, Request, Response } from 'express';
import { normalizePlanKey } from '../src/lib/commission';
import { createRateLimiter } from './sellerexCore';

export const CODE_TTL_MS = 60_000;

export type OAuthClient = { id: string; name: string; secret: string; redirectUris: string[] };

/** Clients autorisés. Dprinting : DPRINTING_OAUTH_SECRET (32 caractères minimum) + DPRINTING_REDIRECT_URIS (adresses exactes, séparées par des virgules). */
export function loadOAuthClients(env: Record<string, string | undefined> = process.env): Record<string, OAuthClient> {
  const out: Record<string, OAuthClient> = {};
  const secret = String(env.DPRINTING_OAUTH_SECRET || '').trim();
  const redirectUris = String(env.DPRINTING_REDIRECT_URIS || '').split(',').map(s => s.trim()).filter(u => /^https:\/\//.test(u) || /^http:\/\/localhost(:\d+)?\//.test(u));
  if (secret.length >= 32 && redirectUris.length) out.dprinting = { id: 'dprinting', name: 'Dprinting', secret, redirectUris };
  return out;
}

/** Adresse « Connecter » d'un partenaire, déduite de sa première adresse de retour (même site). */
export function partnerConnectUrl(client: OAuthClient | undefined): string | null {
  try { return client ? `${new URL(client.redirectUris[0]).origin}/auth/vendza/start` : null; } catch { return null; }
}

export const sha256Base64Url = (v: string): string => crypto.createHash('sha256').update(v).digest('base64url');

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export const isValidVerifier = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9\-._~]{43,128}$/.test(v);
export const isValidChallenge = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
export const isValidState = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9\-._~]{16,200}$/.test(v);

export function pkceMatches(verifier: unknown, challenge: string): boolean {
  return isValidVerifier(verifier) && safeEqual(sha256Base64Url(verifier), challenge);
}

export type Eligibility =
  | { ok: true; plan: 'pro_local' | 'pro_national' }
  | { ok: false; code: 'not_verified' | 'plan_required' | 'plan_expired'; message: string };

/** Conditions : identité vérifiée ET forfait Pro local ou Pro national encore valide. */
export function checkEligibility(profile: { statut_verification?: unknown; plan?: unknown; plan_expires_at?: unknown } | null | undefined, now = new Date()): Eligibility {
  if (!profile || profile.statut_verification !== 'verifie') {
    return { ok: false, code: 'not_verified', message: "Votre identité doit d'abord être vérifiée sur Vendza." };
  }
  const plan = normalizePlanKey(profile.plan);
  if (plan === 'gratuit') {
    return { ok: false, code: 'plan_required', message: 'Cette fonction demande un forfait Pro local ou Pro national.' };
  }
  const exp = profile.plan_expires_at ? new Date(String(profile.plan_expires_at)) : null;
  if (exp && !Number.isNaN(exp.getTime()) && exp.getTime() <= now.getTime()) {
    return { ok: false, code: 'plan_expired', message: 'Votre forfait Pro a expiré : renouvelez-le pour continuer.' };
  }
  return { ok: true, plan };
}

export type AuthorizeRequest = { client: OAuthClient; redirectUri: string; state: string; codeChallenge: string };

export function validateAuthorizeRequest(body: any, clients: Record<string, OAuthClient>): { ok: true; value: AuthorizeRequest } | { ok: false; error: string } {
  const client = clients[String(body?.client_id || '').toLowerCase()];
  if (!client) return { ok: false, error: 'Application inconnue.' };
  const redirectUri = String(body?.redirect_uri || '');
  if (!client.redirectUris.includes(redirectUri)) return { ok: false, error: 'Adresse de retour non autorisée.' };
  if (!isValidState(body?.state)) return { ok: false, error: 'Requête invalide (state).' };
  if (!isValidChallenge(body?.code_challenge) || body?.code_challenge_method !== 'S256') return { ok: false, error: 'Requête invalide (PKCE).' };
  return { ok: true, value: { client, redirectUri, state: body.state, codeChallenge: body.code_challenge } };
}

export function buildRedirect(redirectUri: string, params: Record<string, string>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

type Deps = { supabase: any; getAuthedUser: (req: Request) => Promise<{ id: string; email?: string } | null>; clients?: Record<string, OAuthClient> };

const authorizeLimited = createRateLimiter(20, 10 * 60 * 1000);
const tokenLimited = createRateLimiter(60, 10 * 60 * 1000);

export function registerSellerexOAuth(app: Express, deps: Deps) {
  const { supabase, getAuthedUser } = deps;
  const base = '/api/sellerex/oauth';
  const json = express.json({ limit: '4kb' });
  const clients = () => deps.clients ?? loadOAuthClients();

  const loadVendor = async (vendorId: string) => {
    const { data: profile } = await supabase.from('profiles').select('statut_verification, plan, plan_expires_at').eq('id', vendorId).maybeSingle();
    const { data: shop } = await supabase.from('shops').select('shop_name').eq('vendor_id', vendorId).maybeSingle();
    return { profile, shopName: String(shop?.shop_name || '').trim() };
  };

  // Étape 1 : appelée par la page Sellerex, avec le jeton du vendeur connecté (même origine, aucun CORS).
  app.post(`${base}/authorize`, json, async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    const user = await getAuthedUser(req);
    if (!user) return res.status(401).json({ error: 'Connexion requise.' });
    if (authorizeLimited(user.id)) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });

    const v = validateAuthorizeRequest(req.body, clients());
    if (v.ok === false) return res.status(400).json({ error: v.error });

    const { profile } = await loadVendor(user.id);
    const el = checkEligibility(profile);
    if (el.ok === false) return res.status(403).json({ error: el.message, code: el.code });

    const code = crypto.randomBytes(32).toString('base64url');
    const { error } = await supabase.from('sellerex_oauth_codes').insert([{
      code_hash: sha256Base64Url(code),
      client_id: v.value.client.id,
      vendor_id: user.id,
      redirect_uri: v.value.redirectUri,
      code_challenge: v.value.codeChallenge,
      expires_at: new Date(Date.now() + CODE_TTL_MS).toISOString(),
    }]);
    if (error) { console.error('[Sellerex OAuth] code non enregistré :', error.message); return res.status(500).json({ error: 'Service momentanément indisponible.' }); }
    // Le vendeur vient d'autoriser ce partenaire : on s'en souvient pour afficher « Connecté » sur Sellerex.
    try { await supabase.from('sellerex_partner_links').upsert({ vendor_id: user.id, client_id: v.value.client.id, connected_at: new Date().toISOString() }, { onConflict: 'vendor_id,client_id' }); } catch { /* l'affichage « Connecté » est facultatif */ }
    res.json({ redirect: buildRedirect(v.value.redirectUri, { code, state: v.value.state }) });
  });

  // Étape 2 : serveur à serveur. Le partenaire prouve qui il est (secret) et possède le vérificateur PKCE.
  app.post(`${base}/token`, json, async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    if (tokenLimited(String(req.ip || 'ip'))) return res.status(429).json({ error: 'Trop de requêtes.' });
    const client = clients()[String(req.body?.client_id || '').toLowerCase()];
    if (!client || !safeEqual(String(req.body?.client_secret || ''), client.secret)) return res.status(401).json({ error: 'Application refusée.' });
    const code = String(req.body?.code || '');
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(code)) return res.status(400).json({ error: 'Code invalide.' });

    // Usage unique : on « consomme » le code d'un seul coup, qu'il soit valide ou non pour la suite.
    const { data: row } = await supabase.from('sellerex_oauth_codes')
      .update({ used_at: new Date().toISOString() })
      .eq('code_hash', sha256Base64Url(code)).eq('client_id', client.id).is('used_at', null)
      .gt('expires_at', new Date().toISOString())
      .select('vendor_id, redirect_uri, code_challenge').maybeSingle();
    if (!row) return res.status(400).json({ error: 'Code invalide ou expiré.' });
    if (row.redirect_uri !== String(req.body?.redirect_uri || '') || !pkceMatches(req.body?.code_verifier, row.code_challenge)) {
      return res.status(400).json({ error: 'Code invalide ou expiré.' });
    }

    const { profile, shopName } = await loadVendor(row.vendor_id);
    const el = checkEligibility(profile); // le forfait a pu changer depuis l'autorisation
    if (el.ok === false) return res.status(403).json({ error: el.message, code: el.code });
    res.json({ vendor: { id: row.vendor_id, shop_name: shopName || null, plan: el.plan } });
    // Nettoyage opportuniste des vieux codes.
    supabase.from('sellerex_oauth_codes').delete().lt('expires_at', new Date(Date.now() - 3600_000).toISOString()).then(() => undefined, () => undefined);
  });
}
