// Virement automatique vers le vendeur : tout est simulé (faux Bazik, fausse base) — aucun argent réel ne bouge.
import assert from 'node:assert/strict';
import { executeVendorPayout, handleTransferEvent, reconcileDirectPayouts, type PayoutDeps } from '../server/vendorPayout';
import { normalizeMoncashNumber } from '../server/moncash';

class Q {
  mode = 'select'; f: Array<(r: any) => boolean> = []; values: any = null; returning = false;
  constructor(private db: Fake, private table: string) {}
  select() { if (this.mode !== 'select') this.returning = true; return this; }
  eq(c: string, v: any) { this.f.push(r => r[c] === v); return this; }
  neq(c: string, v: any) { this.f.push(r => r[c] !== v); return this; }
  update(v: any) { this.mode = 'update'; this.values = v; return this; }
  insert(v: any) { this.mode = 'insert'; this.values = v; return this; }
  delete() { this.mode = 'delete'; return this; }
  async exec(): Promise<any> {
    const rows = this.db.t[this.table] ?? (this.db.t[this.table] = []);
    const hit = () => rows.filter(r => this.f.every(g => g(r)));
    if (this.mode === 'select') return { data: hit().map(r => ({ ...r })), error: null };
    if (this.mode === 'update') { const h = hit(); h.forEach(r => Object.assign(r, this.values)); return { data: this.returning ? h.map(r => ({ ...r })) : null, error: null }; }
    if (this.mode === 'delete') { const h = hit(); this.db.t[this.table] = rows.filter(r => !h.includes(r)); return { data: null, error: null }; }
    if (this.table === 'payouts' && rows.some(r => r.reference === this.values.reference)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
    rows.push({ created_at: new Date().toISOString(), ...this.values }); return { data: null, error: null };
  }
  maybeSingle() { return this.exec().then((r: any) => ({ data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error })); }
  then(a: any, b: any) { return this.exec().then(a, b); }
}
class Fake { t: Record<string, any[]> = {}; from(n: string) { return new Q(this, n); } }

const OID = '11111111-2222-3333-4444-555555555555';
function world(o: { wallet?: string | null; shopWallet?: string; order?: any; env?: any; prod?: boolean; moncashNom?: string } = {}) {
  const db = new Fake();
  db.t.orders = [{ id: OID, vendor_id: 'V1', status: 'completed', vendor_credited: false, total_price: 1000, ...o.order }];
  db.t.vendor_private = o.wallet === null ? [] : [{ user_id: 'V1', moncash: o.wallet ?? '+509 37 12 34 56', moncash_nom: o.moncashNom ?? 'Marie Joseph' }];
  db.t.shops = o.shopWallet ? [{ vendor_id: 'V1', moncash: o.shopWallet }] : [];
  db.t.vendor_wallets = [{ vendor_id: 'V1', pending_balance: 900, available_balance: 100, total_earned: 100 }];
  const calls: any[] = []; const credited: string[] = []; const sent: any[] = []; const failed: any[] = [];
  const bazik = { status: 200, json: { status: 'pending', transaction_id: 'T-1' }, text: 'x', boom: false };
  const deps: PayoutDeps = {
    db, getAmount: async () => 900, normalizeWallet: normalizeMoncashNumber, getToken: async () => 'tok',
    fetchFn: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      if (bazik.boom) throw new Error('réseau coupé');
      return { ok: bazik.status < 300, status: bazik.status, json: async () => bazik.json, text: async () => bazik.text };
    },
    isProduction: () => o.prod === true, env: o.env ?? { BAZIK_SECRET_KEY: 'sk_test_xxx' },
    onCredited: id => credited.push(id), onPayoutSent: (id, v, a) => sent.push([id, v, a]), onPayoutFailed: (id, r) => failed.push([id, r]),
  };
  return { db, deps, calls, bazik, credited, sent, failed, order: () => db.t.orders[0], wallet: () => db.t.vendor_wallets[0] };
}
let n = 0; const t = async (name: string, fn: () => Promise<void>) => { await fn(); n++; console.log('  ✓', name); };
const order = (w: any) => ({ ...w.order() });

(async () => {
  console.log('virement vendeur (faux Bazik)');
  await t('succès : bon appel Bazik, verrou posé, rien de crédité avant la confirmation', async () => {
    const w = world();
    const r = await executeVendorPayout(w.deps, order(w));
    assert.equal(r.status, 200); assert.equal(r.body.status, 'pending'); assert.equal(r.body.referenceId, `PAY_VENDOR_${OID}`);
    const c = w.calls[0];
    assert.equal(c.url, 'https://api.bazik.io/moncash/withdraw'); assert.equal(c.init.headers.Authorization, 'Bearer tok');
    assert.deepEqual([c.body.gdes, c.body.wallet, c.body.referenceId], [900, '37123456', `PAY_VENDOR_${OID}`]);
    assert.deepEqual([c.body.customerFirstName, c.body.customerLastName], ['Marie', 'Joseph']);
    assert.match(c.body.webhookUrl, /\/api\/bazik\/webhook\/transfer$/);
    assert.equal(w.db.t.payouts.length, 1); assert.equal(w.db.t.payouts[0].status, 'pending'); assert.equal(w.db.t.payouts[0].bazik_transaction_id, 'T-1');
    assert.equal(w.order().vendor_credited, false); assert.equal(w.wallet().available_balance, 100);
  });
  await t('notification « transfer.succeeded » : commande créditée, solde déplacé, trace, message, e-mail, parrainage', async () => {
    const w = world(); await executeVendorPayout(w.deps, order(w));
    const r = await handleTransferEvent(w.deps, { type: 'transfer.succeeded', referenceId: `PAY_VENDOR_${OID}`, amount: 900 });
    assert.equal(r.status, 200); assert.equal(w.order().vendor_credited, true); assert.ok(w.order().vendor_credited_at);
    assert.deepEqual([w.wallet().pending_balance, w.wallet().available_balance], [0, 1000]);
    assert.deepEqual(w.db.t.vendor_wallet_transactions.map((x: any) => [x.type, x.amount]), [['credit', 900]]);
    assert.equal(w.db.t.platform_messages.length, 1); assert.deepEqual(w.credited, [OID]); assert.deepEqual(w.sent, [[OID, 'V1', 900]]);
  });
  await t('notification rejouée par Bazik : aucun second crédit', async () => {
    const w = world(); await executeVendorPayout(w.deps, order(w));
    const ev = { type: 'transfer.succeeded', referenceId: `PAY_VENDOR_${OID}`, amount: 900 };
    await handleTransferEvent(w.deps, ev); await handleTransferEvent(w.deps, ev); await handleTransferEvent(w.deps, ev);
    assert.equal(w.wallet().available_balance, 1000); assert.equal(w.db.t.vendor_wallet_transactions.length, 1);
    assert.equal(w.credited.length, 1); assert.equal(w.sent.length, 1);
  });
  await t('double clic : le second virement est refusé, un seul appel Bazik', async () => {
    const w = world(); await executeVendorPayout(w.deps, order(w));
    const r2 = await executeVendorPayout(w.deps, order(w));
    assert.equal(r2.status, 409); assert.equal(w.calls.length, 1);
  });
  await t('commande déjà créditée : refus 409', async () => {
    const w = world({ order: { vendor_credited: true } });
    assert.equal((await executeVendorPayout(w.deps, order(w))).status, 409); assert.equal(w.calls.length, 0);
  });
  await t('solde Bazik insuffisant (402) : message clair, verrou libéré, relance possible', async () => {
    const w = world(); w.bazik.status = 402; w.bazik.text = 'insufficient';
    const r = await executeVendorPayout(w.deps, order(w));
    assert.equal(r.status, 402); assert.match(r.body.error, /Solde Bazik insuffisant/); assert.equal(w.db.t.payouts.length, 0);
    w.bazik.status = 200; assert.equal((await executeVendorPayout(w.deps, order(w))).status, 200);
  });
  await t('erreur Bazik (500) ou réseau coupé : rien d\'envoyé, verrou libéré', async () => {
    const w = world(); w.bazik.status = 500; w.bazik.text = 'oops';
    const r = await executeVendorPayout(w.deps, order(w)); assert.equal(r.status, 500); assert.equal(w.db.t.payouts.length, 0);
    const w2 = world(); w2.bazik.boom = true;
    const r2 = await executeVendorPayout(w2.deps, order(w2)); assert.equal(r2.status, 500); assert.match(r2.body.error, /réseau coupé/); assert.equal(w2.db.t.payouts.length, 0);
    assert.equal(w2.order().vendor_credited, false);
  });
  await t('notification « transfer.failed » : verrou libéré, échec tracé, aucun crédit, relance possible', async () => {
    const w = world(); await executeVendorPayout(w.deps, order(w));
    const r = await handleTransferEvent(w.deps, { type: 'transfer.failed', referenceId: `PAY_VENDOR_${OID}`, failureReason: 'Numéro inconnu', amount: 900 });
    assert.equal(r.status, 200); assert.equal(w.db.t.payouts.length, 0); assert.equal(w.order().vendor_credited, false); assert.equal(w.wallet().available_balance, 100);
    assert.deepEqual(w.db.t.vendor_wallet_transactions.map((x: any) => x.type), ['failed_payout']); assert.deepEqual(w.failed, [[OID, 'Numéro inconnu']]);
    assert.equal((await executeVendorPayout(w.deps, order(w))).status, 200); assert.equal(w.calls.length, 2);
  });
  await t('« transfer.failed » périmé après un crédit réussi : le verrou reste en place', async () => {
    const w = world(); await executeVendorPayout(w.deps, order(w));
    await handleTransferEvent(w.deps, { type: 'transfer.succeeded', referenceId: `PAY_VENDOR_${OID}`, amount: 900 });
    await handleTransferEvent(w.deps, { type: 'transfer.failed', referenceId: `PAY_VENDOR_${OID}`, failureReason: 'tardif' });
    assert.equal(w.db.t.payouts.length, 1);
  });
  await t('numéro MonCash : absent ou invalide refusé avant tout verrou ; formats acceptés normalisés', async () => {
    const a = world({ wallet: null }); assert.equal((await executeVendorPayout(a.deps, order(a))).status, 400); assert.equal(a.calls.length, 0);
    const b = world({ wallet: '12345' }); const rb = await executeVendorPayout(b.deps, order(b));
    assert.equal(rb.status, 400); assert.match(rb.body.error, /invalide/); assert.equal(b.db.t.payouts?.length ?? 0, 0);
    const c = world({ wallet: '3712-3456' }); await executeVendorPayout(c.deps, order(c)); assert.equal(c.calls[0].body.wallet, '37123456');
    const d = world({ wallet: null, shopWallet: '509 3712 3456' }); await executeVendorPayout(d.deps, order(d)); assert.equal(d.calls[0].body.wallet, '37123456');
  });
  await t('montant : toujours celui du serveur, jamais plus ; montant invalide refusé', async () => {
    const a = world(); await executeVendorPayout(a.deps, order(a), { clientAmount: 999999 }); assert.equal(a.calls[0].body.gdes, 900);
    const b = world(); await executeVendorPayout(b.deps, order(b), { clientAmount: 500 }); assert.equal(b.calls[0].body.gdes, 500);
    const c = world(); c.deps.getAmount = async () => 0; assert.equal((await executeVendorPayout(c.deps, order(c))).status, 400); assert.equal(c.calls.length, 0);
  });
  await t('production sans clé Bazik : virement refusé (jamais simulé), verrou libéré', async () => {
    const w = world({ prod: true, env: {} });
    const r = await executeVendorPayout(w.deps, order(w));
    assert.equal(r.status, 503); assert.equal(w.db.t.payouts.length, 0); assert.equal(w.order().vendor_credited, false); assert.equal(w.calls.length, 0);
  });
  await t('mode test explicite : virement simulé, crédité une seule fois, sans appel Bazik', async () => {
    const w = world({ prod: true, env: { ALLOW_PAYMENT_SIMULATION: 'true' } });
    const r = await executeVendorPayout(w.deps, order(w));
    assert.equal(r.status, 200); assert.equal(r.body.is_simulated, true); assert.equal(w.calls.length, 0);
    assert.equal(w.order().vendor_credited, true); assert.deepEqual([w.wallet().pending_balance, w.wallet().available_balance], [0, 1000]);
    assert.equal(w.credited.length, 1); assert.equal((await executeVendorPayout(w.deps, order(w))).status, 409);
  });
  await t('premier gain d\'un vendeur sans portefeuille : portefeuille créé', async () => {
    const w = world({ env: {} }); w.db.t.vendor_wallets = [];
    await executeVendorPayout(w.deps, order(w));
    assert.deepEqual([w.db.t.vendor_wallets[0].available_balance, w.db.t.vendor_wallets[0].total_earned], [900, 900]);
  });
  await t('notification sans référence ou commande inconnue : sans effet', async () => {
    const w = world();
    assert.equal((await handleTransferEvent(w.deps, { type: 'transfer.succeeded' })).status, 400);
    assert.equal((await handleTransferEvent(w.deps, { type: 'transfer.succeeded', referenceId: 'PAY_VENDOR_inconnue' })).status, 200);
    assert.equal(w.wallet().available_balance, 100); assert.equal(w.credited.length, 0);
  });
  // ---------- MonCash direct : Bazik totalement débranché ----------
  console.log('virement vendeur — MonCash direct (faux MonCash, Bazik jamais appelé)');
  type Out = any;
  const withDirect = (w: ReturnType<typeof world>, o: { out?: Out; status?: string; configured?: boolean } = {}) => {
    const sent: any[] = []; const statusCalls: string[] = [];
    const cfg = { out: o.out ?? { kind: 'sent', transactionId: 'MC-77' }, status: o.status ?? 'error' };
    w.deps.direct = {
      configured: o.configured !== false, receiver: (x: string) => `509${x}`,
      transfer: async p => { sent.push(p); return cfg.out; },
      transferStatus: async r => { statusCalls.push(r); return cfg.status as any; },
    };
    return { sent, statusCalls, cfg };
  };
  await t('succès direct : virement synchrone, crédit immédiat, Bazik jamais appelé', async () => {
    const w = world({ env: {} }); const d = withDirect(w);
    const r = await executeVendorPayout(w.deps, order(w));
    assert.equal(r.status, 200); assert.equal(r.body.provider, 'moncash_direct'); assert.equal(w.calls.length, 0);
    assert.deepEqual(d.sent.map(x => [x.amount, x.receiver, x.reference]), [[900, '50937123456', `PAY_VENDOR_${OID}`]]);
    assert.equal(w.order().vendor_credited, true); assert.deepEqual([w.wallet().pending_balance, w.wallet().available_balance], [0, 1000]);
    assert.equal(w.db.t.payouts[0].status, 'paid'); assert.ok(w.db.t.payouts[0].paid_at);
    assert.equal(w.credited.length, 1); assert.equal(w.sent.length, 1); assert.match(w.db.t.vendor_wallet_transactions[0].description, /MC-77/);
    assert.equal((await executeVendorPayout(w.deps, order(w))).status, 409); assert.equal(d.sent.length, 1); // pas de double virement
  });
  await t('direct : solde prépayé insuffisant (403) ou refus (400) : rien d\'envoyé, verrou libéré, relance possible', async () => {
    const w = world({ env: {} }); const d = withDirect(w, { out: { kind: 'rejected', status: 403, reason: 'Maximum Account Balance' } });
    const r = await executeVendorPayout(w.deps, order(w));
    assert.equal(r.status, 402); assert.match(r.body.error, /solde prépayé MonCash/); assert.equal(w.db.t.payouts.length, 0); assert.equal(w.order().vendor_credited, false);
    d.cfg.out = { kind: 'rejected', status: 400, reason: 'receiver invalide' };
    const r2 = await executeVendorPayout(w.deps, order(w)); assert.equal(r2.status, 502); assert.match(r2.body.error, /refusé/); assert.equal(w.db.t.payouts.length, 0);
    d.cfg.out = { kind: 'sent', transactionId: 'MC-1' }; assert.equal((await executeVendorPayout(w.deps, order(w))).status, 200);
  });
  await t('direct : réponse perdue puis MonCash confirme « successful » → crédité une seule fois', async () => {
    const w = world({ env: {} }); const d = withDirect(w, { out: { kind: 'unknown', reason: 'réseau coupé' }, status: 'successful' });
    const r = await executeVendorPayout(w.deps, order(w));
    assert.equal(r.status, 200); assert.deepEqual(d.statusCalls, [`PAY_VENDOR_${OID}`]); assert.equal(w.wallet().available_balance, 1000); assert.equal(w.credited.length, 1);
  });
  await t('direct : réponse perdue puis MonCash ne connaît pas le virement → verrou libéré, relance possible', async () => {
    const w = world({ env: {} }); withDirect(w, { out: { kind: 'unknown', reason: 'HTTP 502' }, status: 'not_found' });
    const r = await executeVendorPayout(w.deps, order(w));
    assert.equal(r.status, 502); assert.equal(w.db.t.payouts.length, 0); assert.equal(w.order().vendor_credited, false);
  });
  await t('direct : doute persistant → verrou GARDÉ (jamais de second envoi), puis la vérification automatique tranche', async () => {
    const w = world({ env: {} }); const d = withDirect(w, { out: { kind: 'unknown', reason: 'délai dépassé' }, status: 'pending' });
    const r = await executeVendorPayout(w.deps, order(w));
    assert.equal(r.status, 202); assert.equal(r.body.status, 'pending'); assert.equal(w.db.t.payouts.length, 1); assert.equal(w.order().vendor_credited, false);
    assert.equal((await executeVendorPayout(w.deps, order(w))).status, 409); assert.equal(d.sent.length, 1);
    const created = new Date(w.db.t.payouts[0].created_at ?? Date.now());
    w.db.t.payouts[0].created_at = new Date(Date.now() - 5 * 60000).toISOString();
    const early = await reconcileDirectPayouts(w.deps); assert.deepEqual(early, { checked: 1, credited: 0, released: 0 }); // toujours « pending » : on attend
    d.cfg.status = 'successful';
    const done = await reconcileDirectPayouts(w.deps); assert.deepEqual(done, { checked: 1, credited: 1, released: 0 });
    assert.equal(w.order().vendor_credited, true); assert.equal(w.wallet().available_balance, 1000); assert.equal(w.db.t.payouts[0].status, 'paid');
    const again = await reconcileDirectPayouts(w.deps); assert.equal(again.credited, 0); void created;
  });
  await t('vérification automatique : « inconnu » chez MonCash depuis plus de 10 min → verrou libéré ; trop récent → on attend', async () => {
    const w = world({ env: {} }); const d = withDirect(w, { out: { kind: 'unknown', reason: 'x' }, status: 'pending' });
    await executeVendorPayout(w.deps, order(w)); d.cfg.status = 'not_found';
    w.db.t.payouts[0].created_at = new Date(Date.now() - 5 * 60000).toISOString();
    assert.deepEqual(await reconcileDirectPayouts(w.deps), { checked: 1, credited: 0, released: 0 }); assert.equal(w.db.t.payouts.length, 1);
    w.db.t.payouts[0].created_at = new Date(Date.now() - 20 * 60000).toISOString();
    assert.deepEqual(await reconcileDirectPayouts(w.deps), { checked: 1, credited: 0, released: 1 }); assert.equal(w.db.t.payouts.length, 0);
  });
  await t('direct non configuré (clés manquantes) : refus 503, verrou libéré, rien d\'envoyé', async () => {
    const w = world({ env: {} }); const d = withDirect(w, { configured: false });
    const r = await executeVendorPayout(w.deps, order(w));
    assert.equal(r.status, 503); assert.equal(d.sent.length, 0); assert.equal(w.db.t.payouts.length, 0); assert.equal(w.calls.length, 0);
  });
  console.log(`vendorPayout OK (${n})`);
})().catch(e => { console.error(e); process.exit(1); });
