// Virement automatique vers le vendeur (MonCash via Bazik) : logique testable, sans accès direct au réseau ni à la base.
// server.ts fournit les dépendances réelles ; les tests fournissent un faux Bazik et une fausse base.
export type Result = { status: number; body: any };

export type PayoutDeps = {
  db: any;                                              // client Supabase (ou faux)
  getAmount: (order: any) => Promise<number>;           // montant dû au vendeur (calculé côté serveur)
  normalizeWallet: (raw: unknown) => string | null;     // numéro MonCash à 8 chiffres
  getToken: () => Promise<string>;                      // jeton Bazik
  fetchFn: (url: string, init: any) => Promise<any>;
  isProduction: () => boolean;
  env: { BAZIK_SECRET_KEY?: string; ALLOW_PAYMENT_SIMULATION?: string };
  onCredited: (orderId: string) => void;                // gain de parrainage, après crédit réel
  onPayoutSent?: (orderId: string, vendorId: string, amount: number) => void;
  onPayoutFailed?: (orderId: string, reason: string) => void;
  apiBase?: string;
  webhookUrl?: string;
};

const BAZIK = 'https://api.bazik.io';
const WEBHOOK = 'https://www.vendza.store/api/bazik/webhook/transfer';

// Libère le verrou anti double-virement (permet de réessayer après un échec avant envoi)
export async function releasePayoutLock(db: any, reference: string | null) {
  try {
    if (!reference || !db) return;
    await db.from('payouts').delete().eq('reference', reference).eq('status', 'pending');
  } catch (e: any) {
    console.warn('[Payout Lock] release failed:', e?.message);
  }
}

// Crédite le solde du vendeur (portefeuille + transaction + message). À n'appeler qu'APRÈS avoir réservé le crédit de la commande.
async function creditWallet(db: any, vendorId: string, orderId: string, amount: number, description: string, title: string, message: string) {
  const { data: wallet } = await db.from('vendor_wallets').select('*').eq('vendor_id', vendorId).maybeSingle();
  if (wallet) {
    await db.from('vendor_wallets').update({
      pending_balance: Math.max(0, (Number(wallet.pending_balance) || 0) - amount),
      available_balance: (Number(wallet.available_balance) || 0) + amount,
      updated_at: new Date().toISOString(),
    }).eq('vendor_id', vendorId);
  } else {
    await db.from('vendor_wallets').insert({ vendor_id: vendorId, pending_balance: 0, available_balance: amount, total_earned: amount, updated_at: new Date().toISOString() });
  }
  await db.from('vendor_wallet_transactions').insert({ vendor_id: vendorId, order_id: orderId, amount, type: 'credit', description });
  await db.from('platform_messages').insert({ title, message, audience: vendorId, is_active: true });
}

// Réserve le crédit : une seule requête peut passer vendor_credited de « pas encore » à « oui ».
// Évite le double crédit si Bazik rejoue sa notification ou si deux déclencheurs arrivent en même temps.
async function claimCredit(db: any, orderId: string): Promise<boolean> {
  const { data, error } = await db.from('orders')
    .update({ vendor_credited: true, vendor_credited_at: new Date().toISOString() })
    .eq('id', orderId).neq('vendor_credited', true).select().maybeSingle();
  if (error) throw new Error(`orders: ${error.message}`);
  return !!data;
}

export async function executeVendorPayout(
  deps: PayoutDeps,
  order: any,
  opts: { clientAmount?: any; clientFirstName?: string; clientLastName?: string } = {}
): Promise<Result> {
  const { db } = deps;
  const orderId = order.id;
  let payoutLockRef: string | null = null;
  try {
    if (!db) return { status: 500, body: { error: 'Database not configured on server.' } };
    if (order.vendor_credited === true) return { status: 409, body: { error: 'Cette commande a déjà été versée au vendeur.' } };

    // Montant calculé côté serveur (jamais supérieur à ce que dit la base)
    const payoutVendorId = order.vendor_id || order.seller_id || order.owner_id;
    const serverAmount = Math.round(await deps.getAmount(order));
    const requestedAmount = Math.round(Number(opts.clientAmount) || 0);
    const amount = requestedAmount > 0 ? Math.min(requestedAmount, serverAmount) : serverAmount;
    if (requestedAmount > 0 && requestedAmount !== serverAmount) {
      console.warn(`[Bazik Pay Vendor] Client amount ${requestedAmount} differs from server amount ${serverAmount} for order ${orderId}; using ${amount}.`);
    }
    if (!(amount > 0)) return { status: 400, body: { error: 'Montant du virement invalide.' } };

    // Portefeuille MonCash lu en base (table privée, profil, puis boutique), jamais depuis la requête
    let vendorWallet = '';
    let moncashName = '';
    if (payoutVendorId) {
      const { data: priv } = await db.from('vendor_private').select('moncash, moncash_nom').eq('user_id', payoutVendorId).maybeSingle();
      const { data: prof } = await db.from('profiles').select('numero_moncash, moncash_nom').eq('id', payoutVendorId).maybeSingle();
      vendorWallet = priv?.moncash || prof?.numero_moncash || '';
      moncashName = ((priv?.moncash_nom || prof?.moncash_nom) || '').trim();
      if (!vendorWallet) {
        const { data: shop } = await db.from('shops').select('moncash, moncash_nom').eq('vendor_id', payoutVendorId).maybeSingle();
        vendorWallet = shop?.moncash || '';
        moncashName = moncashName || (shop?.moncash_nom || '').trim();
      }
    }
    if (!vendorWallet) return { status: 400, body: { error: "Le vendeur n'a pas configuré son numéro MonCash." } };
    const bazikWallet = deps.normalizeWallet(vendorWallet);
    if (!bazikWallet) {
      return { status: 400, body: { error: 'Le numéro MonCash du vendeur est invalide (8 chiffres attendus). Le vendeur doit le corriger dans les paramètres de sa boutique.' } };
    }
    const nameParts = moncashName ? moncashName.split(/\s+/) : [];
    const firstName = nameParts[0] || opts.clientFirstName || 'Vendeur';
    const lastName = nameParts.slice(1).join(' ') || opts.clientLastName || 'Vendza';

    // Verrou durable anti double-virement (index unique sur payouts.reference)
    const payoutRef = `PAY_VENDOR_${orderId}`;
    const { error: lockErr } = await db.from('payouts').insert({ vendor_id: payoutVendorId, amount, status: 'pending', reference: payoutRef });
    if (lockErr) {
      if ((lockErr as any).code === '23505') return { status: 409, body: { error: 'Un virement est déjà en cours ou effectué pour cette commande.' } };
      console.warn('[Bazik Pay Vendor] payouts lock insert failed (non bloquant):', lockErr.message);
    } else {
      payoutLockRef = payoutRef;
    }

    const secretKey = deps.env.BAZIK_SECRET_KEY || '';
    const isSimulation = !secretKey || secretKey === 'sk_proj_...';
    if (isSimulation && deps.isProduction() && deps.env.ALLOW_PAYMENT_SIMULATION !== 'true') {
      // SÉCURITÉ : on ne « simule » JAMAIS un virement en production
      console.error('[Bazik Pay Vendor] BAZIK_SECRET_KEY missing/placeholder in production: payout refused.');
      await releasePayoutLock(db, payoutLockRef);
      return { status: 503, body: { error: "Passerelle de paiement non configurée (clé Bazik manquante) : le virement est impossible pour l'instant." } };
    }
    console.log(`[Bazik Pay Vendor Log] order ${orderId}, ${amount} HTG, mode ${isSimulation ? 'SIMULATION' : 'REEL'}`);

    if (isSimulation) {
      const vendorId = order.vendor_id || order.vendeur_id || order.seller_id;
      if (await claimCredit(db, orderId)) {
        deps.onCredited(String(orderId));
        if (vendorId) {
          await creditWallet(db, vendorId, orderId, amount,
            `Virement MonCash simulé (mode test) — ${amount} HTG disponible`,
            'Fonds disponibles (Test) !',
            `Le virement MonCash simulé de ${amount.toLocaleString('fr-FR')} HTG pour la commande ${orderId} a été confirmé (mode test).`);
        }
      }
      return { status: 200, body: { success: true, is_simulated: true, status: 'succeeded', referenceId: payoutRef, message: 'Virement MonCash simulé initié et crédité avec succès (mode test).' } };
    }

    const token = await deps.getToken();
    const response = await deps.fetchFn(`${deps.apiBase || BAZIK}/moncash/withdraw`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        gdes: Math.round(Number(amount)),
        wallet: bazikWallet,
        description: `Transfert de fonds Vendza - Commande ${orderId}`,
        referenceId: payoutRef,
        customerFirstName: firstName,
        customerLastName: lastName,
        customerEmail: 'info@vendza.store',
        webhookUrl: deps.webhookUrl || WEBHOOK,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[Bazik API Error] Withdraw call failed:', response.status, errorText);
      await releasePayoutLock(db, payoutLockRef);
      if (response.status === 402) {
        return { status: 402, body: { error: "Solde Bazik insuffisant pour ce virement (montant + frais). Rechargez le compte Bazik, puis relancez : le virement n'a pas été envoyé." } };
      }
      return { status: response.status, body: { error: `Le virement via Bazik a échoué: ${errorText}` } };
    }

    const data: any = await response.json();
    try {
      if (data.transaction_id) await db.from('payouts').update({ bazik_transaction_id: String(data.transaction_id) }).eq('reference', payoutRef);
    } catch (e: any) { console.warn('[Bazik Pay Vendor] identifiant du virement non enregistré (non bloquant):', e?.message); }

    return { status: 200, body: { success: true, status: data.status || 'pending', transactionId: data.transaction_id || data.transactionId || null, referenceId: payoutRef } };
  } catch (err: any) {
    console.error('[Bazik Pay Vendor Exception]', err.message);
    await releasePayoutLock(db, payoutLockRef);
    return { status: 500, body: { error: err.message || 'Erreur interne lors du traitement du virement' } };
  }
}

// Notification de Bazik (la signature est vérifiée avant, dans server.ts).
// Succès : crédit unique (rejouable sans danger). Échec : verrou libéré pour pouvoir relancer, trace pour l'admin.
export async function handleTransferEvent(deps: PayoutDeps, payload: any): Promise<Result> {
  const { db } = deps;
  const { type, referenceId, failureReason, amount } = payload || {};
  let orderId = String(referenceId || '');
  if (orderId.startsWith('PAY_VENDOR_')) orderId = orderId.replace('PAY_VENDOR_', '');
  if (!orderId) return { status: 400, body: 'Missing referenceId' };

  if (type === 'transfer.succeeded') {
    const { data: order, error } = await db.from('orders').select('*').eq('id', orderId).maybeSingle();
    if (error) throw new Error(`orders: ${error.message}`);
    if (!order) { console.error(`[Bazik Transfer Webhook] Order not found for id ${orderId}`); return { status: 200, body: 'ok' }; }
    const vendorId = order.vendor_id || order.vendeur_id || order.seller_id;
    const finalAmount = Number(amount) || await deps.getAmount(order);
    if (!(await claimCredit(db, orderId))) return { status: 200, body: 'ok' }; // déjà crédité : notification rejouée
    deps.onCredited(orderId);
    if (vendorId) {
      deps.onPayoutSent?.(orderId, vendorId, finalAmount);
      await creditWallet(db, vendorId, orderId, finalAmount,
        `Virement MonCash confirmé — ${finalAmount} HTG disponible (transfert réussi via Bazik)`,
        'Virement MonCash confirmé !',
        `Le virement MonCash de ${finalAmount.toLocaleString('fr-FR')} HTG pour la commande ${orderId} a été crédité avec succès sur votre solde disponible.`);
    }
  } else if (type === 'transfer.failed') {
    const { data: order } = await db.from('orders').select('vendor_id, vendor_credited').eq('id', orderId).maybeSingle();
    deps.onPayoutFailed?.(orderId, failureReason);
    // Aucun argent envoyé : on libère le verrou, sinon la relance serait refusée pour toujours. Jamais si déjà crédité.
    if (order && order.vendor_credited !== true) await releasePayoutLock(db, `PAY_VENDOR_${orderId}`);
    if (order && order.vendor_id) {
      await db.from('vendor_wallet_transactions').insert({
        vendor_id: order.vendor_id, order_id: orderId, amount: Number(amount) || 0, type: 'failed_payout',
        description: `Échec du virement MonCash du vendeur : ${failureReason || 'Raison inconnue'}. Retry manuel requis.`,
      });
    }
  }
  return { status: 200, body: 'ok' };
}
