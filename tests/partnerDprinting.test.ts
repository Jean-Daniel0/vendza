import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { once } from 'node:events';
import { registerPartnerDprinting, priceFloor, verifySignature } from '../server/partnerDprinting';
import { loadOAuthClients } from '../server/sellerexOAuth';

const SECRET = 's'.repeat(40);
const clients = loadOAuthClients({ DPRINTING_OAUTH_SECRET: SECRET, DPRINTING_REDIRECT_URIS: 'https://dprinting.example/auth/vendza/callback' });
const VENDOR = '11111111-1111-4111-8111-111111111111', LISTING = '22222222-2222-4222-8222-222222222222';
const PNG = Buffer.from('89504e470d0a1a0a0000', 'hex');

const profiles: Record<string, any> = { [VENDOR]: { statut_verification: 'verifie', plan: 'pro_local', plan_expires_at: new Date(Date.now() + 86400_000).toISOString() } };
const products: any[] = []; const uploads: string[] = [];
const supabase: any = {
  from(t: string) {
    const f: Record<string, any> = {};
    const q: any = {
      select: () => q, eq: (k: string, v: any) => { f[k] = v; return q; },
      maybeSingle: async () => t === 'profiles' ? { data: profiles[f.id] ?? null }
        : t === 'products' && f.pod_listing_id ? { data: products.find(p => p.pod_listing_id === f.pod_listing_id) ?? null }
        : { data: products[products.length - 1] ?? null, error: null },
      insert: (rows: any[]) => { const r = { id: 'p-' + (products.length + 1), ...rows[0] }; products.push(r); return q; },
    };
    return q;
  },
  storage: { from: () => ({
    upload: async (path: string) => { uploads.push(path); return { error: null }; },
    getPublicUrl: (path: string) => ({ data: { publicUrl: 'https://cdn.example/' + path } }),
  }) },
};
let imageHash = crypto.createHash('sha256').update(PNG).digest('hex');
const fetched: string[] = [];
const fetchFn = (async (url: string) => { fetched.push(url); return new Response(PNG, { headers: { 'content-type': 'image/png' } }); }) as any;

(async () => {
  assert.equal(priceFloor(1000, 'pro_local'), Math.ceil(1000 / 0.85));
  assert.equal(verifySignature(SECRET, '1', 'x', 'y', 1_000_000_000_000), false);

  const app = express(); app.use(express.json()); registerPartnerDprinting(app, { supabase, clients, fetchFn });
  const server = app.listen(0); await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as any).port}/api/partner/dprinting/products`;
  const msg = (over: any = {}) => ({ eventId: '33333333-3333-4333-8333-333333333333', vendorId: VENDOR, listingId: LISTING, title: 'Mug test', priceHtg: 2000, costHtg: 1000, productType: 'mug',
    previews: [{ view: 'back', url: 'https://dprinting.example/api/files/preview/b?sig=1', sha256: imageHash }, { view: 'face', url: 'https://dprinting.example/api/files/preview/x?sig=1', sha256: imageHash }],
    description: 'Belle description', deliveryTime: '3 à 5 jours', sizes: ['S', 'M', 'bad size!'], colors: ['#ffffff', 'rouge'], ...over });
  const send = async (body: any, secret = SECRET, ts = String(Date.now())) => {
    const raw = JSON.stringify(body);
    const sig = crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dprinting-timestamp': ts, 'x-dprinting-signature': sig }, body: raw });
    return { status: r.status, json: await r.json() as any };
  };

  assert.equal((await send(msg(), 'x'.repeat(40))).status, 401, 'mauvaise signature');
  assert.equal((await send(msg(), SECRET, String(Date.now() - 3600_000))).status, 401, 'message trop ancien');
  assert.equal((await send(msg({ title: 'a' }))).status, 400);
  assert.equal((await send(msg({ previews: [{ view: 'face', url: 'https://evil.example/a.png', sha256: null }] }))).status, 400, 'origine image refusée');
  assert.equal((await send(msg({ priceHtg: 1000 }))).status, 400, 'prix sous le plancher');
  assert.equal((await send(msg({ vendorId: '44444444-4444-4444-8444-444444444444' }))).status, 403, 'vendeur inconnu');
  assert.equal(products.length, 0);

  const ok = await send(msg());
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(products.length, 1);
  assert.equal(products[0].pod_provider, 'dprinting'); assert.equal(products[0].pod_cost, 1000);
  assert.match(products[0].image_url, /^https:\/\/cdn\.example\/pod\//);
  assert.equal(uploads.length, 2);
  assert.match(fetched[0], /preview\/x/, 'la face est copiée en premier : image principale');
  assert.match(uploads[0], /-0\.png$/);
  assert.equal(products[0].description, 'Belle description'); assert.equal(products[0].delivery_time, '3 à 5 jours');
  assert.equal(products[0].tailles, 'S,M'); assert.deepEqual(products[0].colors, ['#ffffff']);

  const again = await send(msg());
  assert.equal(again.status, 200); assert.equal(again.json.duplicate, true); assert.equal(products.length, 1);

  const bad = await send(msg({ listingId: '55555555-5555-4555-8555-555555555555', previews: [{ view: 'face', url: 'https://dprinting.example/x', sha256: 'f'.repeat(64) }] }));
  assert.equal(bad.status, 502); assert.equal(products.length, 1, 'empreinte fausse : rien créé');
  server.close();
  console.log('Partenaire Dprinting (publication) : OK');
})().catch(e => { console.error(e); process.exit(1); });
