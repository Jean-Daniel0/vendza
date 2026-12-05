import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  loadOAuthClients, sha256Base64Url, pkceMatches, checkEligibility, validateAuthorizeRequest, buildRedirect,
  safeEqual, isValidVerifier, isValidChallenge, isValidState, registerSellerexOAuth, partnerConnectUrl } from '../server/sellerexOAuth';

const SECRET = 'x'.repeat(40);
const URI = 'https://dprinting.onrender.com/auth/vendza/callback';
const env = { DPRINTING_OAUTH_SECRET: SECRET, DPRINTING_REDIRECT_URIS: `${URI}, http://evil.example/cb, http://localhost:3000/auth/vendza/callback` };

// clients : secret trop court ou sans adresse => aucun client ; http non local refusé
assert.deepEqual(loadOAuthClients({}), {});
assert.deepEqual(loadOAuthClients({ DPRINTING_OAUTH_SECRET: 'court', DPRINTING_REDIRECT_URIS: URI }), {});
assert.deepEqual(loadOAuthClients({ DPRINTING_OAUTH_SECRET: SECRET }), {});
const clients = loadOAuthClients(env);
assert.deepEqual(clients.dprinting.redirectUris, [URI, 'http://localhost:3000/auth/vendza/callback']);

// PKCE
const verifier = crypto.randomBytes(32).toString('base64url');
const challenge = sha256Base64Url(verifier);
assert.equal(isValidVerifier(verifier), true);
assert.equal(isValidChallenge(challenge), true);
assert.equal(pkceMatches(verifier, challenge), true);
assert.equal(pkceMatches(verifier + 'a', challenge), false);
assert.equal(pkceMatches('court', challenge), false);
assert.equal(pkceMatches(undefined, challenge), false);
assert.equal(safeEqual('a', 'ab'), false);
assert.equal(isValidState('court'), false);
assert.equal(isValidState('a'.repeat(32)), true);

// éligibilité : identité vérifiée + Pro valide
const now = new Date('2026-12-05T12:00:00Z');
const ok = { statut_verification: 'verifie', plan: 'pro_local', plan_expires_at: '2027-01-01T00:00:00Z' };
assert.deepEqual(checkEligibility(ok, now), { ok: true, plan: 'pro_local' });
assert.deepEqual(checkEligibility({ ...ok, plan: 'Pro National' }, now), { ok: true, plan: 'pro_national' });
assert.deepEqual(checkEligibility({ ...ok, plan_expires_at: null }, now), { ok: true, plan: 'pro_local' });
assert.equal((checkEligibility({ ...ok, statut_verification: 'en_attente' }, now) as any).code, 'not_verified');
assert.equal((checkEligibility(null, now) as any).code, 'not_verified');
assert.equal((checkEligibility({ ...ok, plan: 'gratuit' }, now) as any).code, 'plan_required');
assert.equal((checkEligibility({ ...ok, plan: undefined }, now) as any).code, 'plan_required');
assert.equal((checkEligibility({ ...ok, plan_expires_at: '2026-12-01T00:00:00Z' }, now) as any).code, 'plan_expired');

// validation de la demande : adresse de retour exacte uniquement
const good = { client_id: 'dprinting', redirect_uri: URI, state: 'a'.repeat(32), code_challenge: challenge, code_challenge_method: 'S256' };
assert.equal(validateAuthorizeRequest(good, clients).ok, true);
assert.equal(validateAuthorizeRequest({ ...good, client_id: 'autre' }, clients).ok, false);
assert.equal(validateAuthorizeRequest({ ...good, redirect_uri: URI + '/' }, clients).ok, false);
assert.equal(validateAuthorizeRequest({ ...good, redirect_uri: 'https://evil.example/cb' }, clients).ok, false);
assert.equal(validateAuthorizeRequest({ ...good, code_challenge_method: 'plain' }, clients).ok, false);
assert.equal(validateAuthorizeRequest({ ...good, state: 'x' }, clients).ok, false);
assert.equal(validateAuthorizeRequest({ ...good, code_challenge: 'court' }, clients).ok, false);
assert.equal(validateAuthorizeRequest(null, clients).ok, false);
assert.equal(buildRedirect(URI, { code: 'c', state: 's' }), `${URI}?code=c&state=s`);

// ---- routes, avec une base de données et une application factices ----
type Row = Record<string, any>;
function fakeDb(profiles: Record<string, Row>, shops: Record<string, Row>) {
  const codes: Row[] = [];
  const chain = (table: string) => {
    const f: Row = {}; let upd: Row | null = null; let ins: Row[] | null = null; let del = false;
    const q: any = {
      upsert: async () => ({ error: null }),
      select: () => q, update: (v: Row) => { upd = v; return q; }, insert: (v: Row[]) => { ins = v; return Promise.resolve({ error: null }).then(r => { codes.push(...v); return r; }); },
      delete: () => { del = true; return q; },
      eq: (k: string, v: any) => { f[k] = v; return q; }, is: (k: string, v: any) => { f[`is:${k}`] = v; return q; },
      gt: (k: string, v: any) => { f[`gt:${k}`] = v; return q; }, lt: () => q, in: () => q,
      then: (res: any) => res({ error: null }),
      maybeSingle: async () => {
        if (table === 'profiles') return { data: profiles[f.id] ?? null };
        if (table === 'shops') return { data: shops[f.vendor_id] ?? null };
        if (table === 'sellerex_oauth_codes' && upd) {
          const row = codes.find(c => c.code_hash === f.code_hash && c.client_id === f.client_id && c.used_at == null && c.expires_at > f['gt:expires_at']);
          if (!row) return { data: null };
          row.used_at = upd.used_at;
          return { data: { vendor_id: row.vendor_id, redirect_uri: row.redirect_uri, code_challenge: row.code_challenge } };
        }
        return { data: null };
      },
    };
    return q;
  };
  return { from: chain, codes };
}

function fakeApp() {
  const routes: Record<string, any[]> = {};
  const app: any = { post: (path: string, ...h: any[]) => { routes[path] = h; } };
  return { app, routes };
}
async function call(routes: Record<string, any[]>, path: string, body: any, ip = '1.1.1.1') {
  const hs = routes[path]; const h = hs[hs.length - 1];
  let status = 200; let payload: any;
  const res: any = { set: () => res, status: (s: number) => { status = s; return res; }, json: (p: any) => { payload = p; return res; } };
  await h({ body, ip, headers: {} }, res);
  return { status, payload };
}

(async () => {
  const profiles: Record<string, Row> = { v1: { ...ok }, v2: { ...ok, plan: 'gratuit' }, v3: { ...ok, statut_verification: 'en_attente' } };
  const db = fakeDb(profiles, { v1: { shop_name: 'Ma Boutique' } });
  const { app, routes } = fakeApp();
  let user: any = { id: 'v1' };
  registerSellerexOAuth(app, { supabase: db, getAuthedUser: async () => user, clients });
  const A = '/api/sellerex/oauth/authorize'; const T = '/api/sellerex/oauth/token';

  // authorize : non connecté, demande invalide, non éligible
  user = null; assert.equal((await call(routes, A, good)).status, 401);
  user = { id: 'v1' }; assert.equal((await call(routes, A, { ...good, redirect_uri: 'https://evil.example/cb' })).status, 400);
  user = { id: 'v2' }; const r2 = await call(routes, A, good); assert.equal(r2.status, 403); assert.equal(r2.payload.code, 'plan_required');
  user = { id: 'v3' }; const r3 = await call(routes, A, good); assert.equal(r3.status, 403); assert.equal(r3.payload.code, 'not_verified');
  assert.equal(db.codes.length, 0);

  // authorize ok → code dans l'adresse de retour ; seul le hachage est stocké
  user = { id: 'v1' };
  const a = await call(routes, A, good); assert.equal(a.status, 200);
  const u = new URL(a.payload.redirect); assert.equal(u.origin + u.pathname, URI); assert.equal(u.searchParams.get('state'), good.state);
  const code = u.searchParams.get('code')!;
  assert.equal(db.codes.length, 1); assert.notEqual(db.codes[0].code_hash, code); assert.equal(db.codes[0].code_hash, sha256Base64Url(code));

  const tok = { client_id: 'dprinting', client_secret: SECRET, code, code_verifier: verifier, redirect_uri: URI };
  // token : mauvais secret, mauvais vérificateur, mauvaise adresse → refus ; le code est « brûlé » dès la première tentative
  assert.equal((await call(routes, T, { ...tok, client_secret: 'y'.repeat(40) })).status, 401);
  assert.equal((await call(routes, T, { ...tok, code_verifier: crypto.randomBytes(32).toString('base64url') })).status, 400);
  assert.equal((await call(routes, T, tok)).status, 400, 'code déjà consommé par la tentative ratée');

  // nouveau code : succès, puis rejeu refusé
  const b = await call(routes, A, good); const code2 = new URL(b.payload.redirect).searchParams.get('code')!;
  const okTok = await call(routes, T, { ...tok, code: code2 });
  assert.equal(okTok.status, 200);
  assert.deepEqual(okTok.payload, { vendor: { id: 'v1', shop_name: 'Ma Boutique', plan: 'pro_local' } });
  assert.equal((await call(routes, T, { ...tok, code: code2 })).status, 400, 'rejeu refusé');

  // code expiré
  const c = await call(routes, A, good); const code3 = new URL(c.payload.redirect).searchParams.get('code')!;
  db.codes.find(r => r.code_hash === sha256Base64Url(code3))!.expires_at = new Date(Date.now() - 1000).toISOString();
  assert.equal((await call(routes, T, { ...tok, code: code3 })).status, 400);

  // forfait expiré entre l'autorisation et l'échange : refus, le code est consommé
  const d = await call(routes, A, good); const code4 = new URL(d.payload.redirect).searchParams.get('code')!;
  profiles.v1.plan_expires_at = '2026-01-01T00:00:00Z';
  const late = await call(routes, T, { ...tok, code: code4 });
  assert.equal(late.status, 403); assert.equal(late.payload.code, 'plan_expired');
  assert.equal(partnerConnectUrl({ id: 'dprinting', name: 'Dprinting', secret: 'x', redirectUris: ['https://dprinting.onrender.com/auth/vendza/callback'] }), 'https://dprinting.onrender.com/auth/vendza/start');
  assert.equal(partnerConnectUrl(undefined), null);
  console.log('Sellerex OAuth : OK');
})().catch(e => { console.error(e); process.exit(1); });
