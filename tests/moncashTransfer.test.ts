// Client MonCash direct : virements prépayés, statut, solde, compte client — avec un faux « fetch », aucun appel réel.
import assert from 'node:assert/strict';
import { createMoncashClient, moncashConfig, moncashReceiver } from '../server/moncashDirect';

const cfg = moncashConfig({ MONCASH_PROVIDER: 'direct', MONCASH_MODE: 'sandbox', MONCASH_CLIENT_ID: 'id', MONCASH_CLIENT_SECRET: 'secret' });
type R = { status: number; body?: any; throws?: boolean };
function client(handler: (url: string, init: any) => R) {
  const calls: any[] = [];
  const fetchImpl = async (url: string, init: any) => {
    calls.push({ url, init });
    if (url.endsWith('/oauth/token')) return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: 'T', expires_in: 60 }) };
    const r = handler(url, init); if (r.throws) throw new Error('réseau coupé');
    return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => JSON.stringify(r.body ?? {}) };
  };
  return { c: createMoncashClient(cfg, fetchImpl as any), calls };
}
let n = 0; const t = async (name: string, fn: () => Promise<void> | void) => { await fn(); n++; console.log('  ✓', name); };
const P = { amount: 900.4, receiver: '50937123456', desc: 'Vendza - Commande 1', reference: 'PAY_VENDOR_1' };

(async () => {
  console.log('MonCash direct : virements');
  await t('succès : bon chemin /v1/Transfert, bon corps, jeton Bearer', async () => {
    const { c, calls } = client(() => ({ status: 200, body: { status: 200, transfer: { transaction_id: 'MC-9', message: 'successful', amount: 900 } } }));
    const r = await c.transfer(P);
    assert.deepEqual(r, { kind: 'sent', transactionId: 'MC-9' });
    const call = calls.find(x => x.url.endsWith('/v1/Transfert'));
    assert.match(call.url, /^https:\/\/sandbox\.moncashbutton\.digicelgroup\.com\/Api\/v1\/Transfert$/);
    assert.equal(call.init.headers.Authorization, 'Bearer T'); assert.deepEqual(JSON.parse(call.init.body), { amount: 900, receiver: '50937123456', desc: 'Vendza - Commande 1', reference: 'PAY_VENDOR_1' });
  });
  await t('refus 4xx = « rien envoyé » ; 5xx, réseau coupé ou réponse étrange = « doute »', async () => {
    assert.equal((await client(() => ({ status: 403, body: { error: 'Forbidden', message: 'Maximum Account Balance' } })).c.transfer(P)).kind, 'rejected');
    const rej: any = await client(() => ({ status: 400, body: { message: 'bad receiver' } })).c.transfer(P); assert.equal(rej.kind, 'rejected'); assert.equal(rej.reason, 'bad receiver');
    assert.equal((await client(() => ({ status: 500 })).c.transfer(P)).kind, 'unknown');
    assert.equal((await client(() => ({ status: 200, throws: true })).c.transfer(P)).kind, 'unknown');
    assert.equal((await client(() => ({ status: 200, body: { transfer: { message: 'pending' } } })).c.transfer(P)).kind, 'unknown');
    assert.equal((await client(() => ({ status: 200, body: {} })).c.transfer(P)).kind, 'unknown');
  });
  await t('clés refusées : « rejeté » avant tout envoi', async () => {
    const bad = createMoncashClient(cfg, (async () => ({ ok: false, status: 401, text: async () => '{}' })) as any);
    assert.equal((await bad.transfer(P)).kind, 'rejected');
    const none = createMoncashClient(moncashConfig({ MONCASH_PROVIDER: 'direct' }), (async () => { throw new Error('ne doit pas être appelé'); }) as any);
    assert.equal((await none.transfer(P)).kind, 'rejected');
  });
  await t('statut d\'un virement : successful / pending (202) / introuvable (404) / erreur', async () => {
    const mk = (r: R) => client(() => r).c.transferStatus('PAY_VENDOR_1');
    assert.equal(await mk({ status: 200, body: { transStatus: 'successful' } }), 'successful');
    assert.equal(await mk({ status: 202, body: { transStatus: 'pending' } }), 'pending');
    assert.equal(await mk({ status: 404, body: { error: 'Not Found', message: "Can't find this transaction" } }), 'not_found');
    assert.equal(await mk({ status: 500 }), 'error'); assert.equal(await mk({ status: 200, throws: true }), 'error');
    const { c, calls } = client(() => ({ status: 200, body: { transStatus: 'successful' } })); await c.transferStatus('REF');
    assert.deepEqual(JSON.parse(calls.find(x => x.url.endsWith('/v1/PrefundedTransactionStatus')).init.body), { reference: 'REF' });
  });
  await t('solde prépayé et statut d\'un compte client', async () => {
    const { c, calls } = client(url => url.endsWith('/v1/PrefundedBalance') ? { status: 200, body: { balance: { balance: 29814021.18, message: 'successful' } } } : { status: 200, body: { customerStatus: { type: 'fullkyc', status: ['registered', 'active'] } } });
    assert.equal(await c.prefundedBalance(), 29814021.18);
    assert.equal(calls.find(x => x.url.endsWith('/v1/PrefundedBalance')).init.method, 'GET');
    assert.deepEqual(await c.customerStatus('50937123456'), { type: 'fullkyc', status: ['registered', 'active'] });
    assert.equal(await client(() => ({ status: 404 })).c.customerStatus('50900000000'), null);
  });
  await t('numéro envoyé à MonCash : préfixe 509 par défaut, réglable', () => {
    assert.equal(moncashReceiver('37123456', {}), '50937123456');
    assert.equal(moncashReceiver('37123456', { MONCASH_RECEIVER_PREFIX: '' }), '37123456');
    assert.equal(moncashReceiver('37123456', { MONCASH_RECEIVER_PREFIX: '+509' }), '+50937123456');
  });
  console.log(`moncashTransfer OK (${n})`);
})().catch(e => { console.error(e); process.exit(1); });
