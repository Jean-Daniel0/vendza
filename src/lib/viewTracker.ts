// Compte une visite de produit au plus une fois par jour et par appareil. Aucun identifiant n'est envoyé : seulement le produit et, si connu, le département.
import { apiFetchAuthed } from './api';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const KEY = 'vendza_seen_views';

/** Vrai la première fois qu'un produit est vu aujourd'hui sur cet appareil (et le mémorise). */
export function firstViewToday(store: Store, productId: string, today: string): boolean {
  try {
    const j = JSON.parse(store.getItem(KEY) || 'null');
    const seen: string[] = j && j.day === today && Array.isArray(j.ids) ? j.ids : [];
    if (seen.includes(productId)) return false;
    store.setItem(KEY, JSON.stringify({ day: today, ids: [...seen, productId].slice(-200) }));
    return true;
  } catch { return true; }
}

export function trackProductView(productId: string, departement?: string): void {
  try {
    const d = new Date(); const today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    if (!/^[0-9a-f-]{36}$/i.test(productId) || !firstViewToday(localStorage, productId, today)) return;
    apiFetchAuthed('/api/track/view', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productId, departement: departement || '' }), keepalive: true }).catch(() => {});
  } catch { /* jamais bloquant */ }
}
