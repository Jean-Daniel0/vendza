import React from 'react';
import { EIcon } from './EIcon';

export type WalletData = { available_balance: number; pending_balance: number; total_earned: number };

/** Portefeuille séquestre du vendeur : disponible / en attente du scan QR / total gagné. Les montants viennent tous du portefeuille réel. */
export const WalletCard: React.FC<{ wallet: WalletData; nextPayoutLabel: string; onRequestPayout: () => void }> = ({ wallet, nextPayoutLabel, onRequestPayout }) => (
  <section aria-labelledby="wallet-title" className="mb-6 overflow-hidden rounded-3xl bg-[#0c1445] text-white shadow-lg shadow-indigo-950/10">
            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h3 id="wallet-title" className="font-serif text-sm font-black tracking-wide text-indigo-100">Mon portefeuille</h3>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold text-emerald-200"><EIcon name="Lock" /> Séquestre sécurisé</span>
              </div>

              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-300">Disponible</p>
                <p className="mt-1 font-mono text-4xl font-black leading-none tracking-tight" data-testid="wallet-available">
                  {wallet.available_balance.toLocaleString('fr-FR')} <span className="text-base font-bold text-indigo-200">HTG</span>
                </p>
                <p className="mt-2 text-xs text-indigo-200"><EIcon name="Calendar" /> Versement le {nextPayoutLabel}</p>
              </div>

              <button
                onClick={onRequestPayout}
                className="w-full rounded-2xl bg-emerald-400 py-3 text-xs font-black uppercase tracking-wider text-emerald-950 transition hover:bg-emerald-300 active:scale-[0.98] cursor-pointer"
              >
                Demander un virement
              </button>

              {/* Répartition réelle : disponible / en attente */}
              <div className="space-y-2">
                <div className="flex h-2.5 overflow-hidden rounded-full bg-white/10" role="img"
                  aria-label={`Disponible ${wallet.available_balance} HTG, en attente ${wallet.pending_balance} HTG`}>
                  {(wallet.available_balance + wallet.pending_balance) > 0 && (<>
                    <div className="bg-emerald-400" style={{ width: `${(wallet.available_balance / (wallet.available_balance + wallet.pending_balance)) * 100}%` }} />
                    <div className="bg-amber-400" style={{ width: `${(wallet.pending_balance / (wallet.available_balance + wallet.pending_balance)) * 100}%` }} />
                  </>)}
                </div>
                <div className="flex items-center justify-between text-[10px] font-semibold text-indigo-200">
                  <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-400" /> Disponible</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-400" /> En attente du scan QR</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-x divide-white/10 border-t border-white/10 bg-white/5">
              <div className="p-4 sm:px-6">
                <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300">En attente QR</p>
                <p className="mt-1 font-mono text-lg font-black leading-none" data-testid="wallet-pending">{wallet.pending_balance.toLocaleString('fr-FR')} <span className="text-[10px] text-indigo-200">HTG</span></p>
                <p className="mt-1.5 text-[10px] leading-snug text-indigo-200">Libéré après le scan du QR par le client</p>
              </div>
              <div className="p-4 sm:px-6">
                <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-300">Total gagné</p>
                <p className="mt-1 font-mono text-lg font-black leading-none" data-testid="wallet-total">{wallet.total_earned.toLocaleString('fr-FR')} <span className="text-[10px] text-indigo-200">HTG</span></p>
                <p className="mt-1.5 text-[10px] leading-snug text-indigo-200">Ventes honorées et en cours</p>
              </div>
            </div>

            <ol className="grid grid-cols-3 gap-2 border-t border-white/10 px-5 py-4 text-center text-[10px] font-semibold leading-snug text-indigo-100 sm:px-6">
              <li><span className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-white/15 text-[10px] font-black">1</span>Le client paie, Vendza garde l’argent</li>
              <li><span className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-white/15 text-[10px] font-black">2</span>Le client scanne le QR à la livraison</li>
              <li><span className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-white/15 text-[10px] font-black">3</span>L’argent passe dans votre solde</li>
            </ol>
          </section>
);
