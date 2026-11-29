// Statistiques du tableau de bord vendeur : tout est calculé à partir des commandes réelles, rien n'est inventé.
export type StatItem = { productId?: string; productNom?: string; prix?: number; qte?: number; couleur?: string; taille?: string; vendeurId?: string };
export type StatOrder = {
  id: string; clientId?: string; status: string; date: string; heure?: string; departement?: string; commune?: string;
  paymentMethod?: string; total?: number; items: StatItem[];
};
export type StatProduct = { id: string; nom: string; cat?: string };

/** Commandes qui comptent comme des ventes : payées (à livrer) ou livrées. */
export const PAID_STATUSES = ['payee', 'livree'];
export const isPaid = (o: { status: string }) => PAID_STATUSES.includes(o.status);

const isMine = (it: StatItem, vendorId: string) => !it.vendeurId || it.vendeurId === vendorId || it.vendeurId === 'v-tph' || it.vendeurId === 'v-gen';
export const ownItems = (o: StatOrder, vendorId: string) => (o.items || []).filter(it => isMine(it, vendorId));
const lineValue = (it: StatItem) => (Number(it.prix) || 0) * (Number(it.qte) || 1);

/** « 28/11/2026 », « 2026-11-28 » ou date ISO. */
export function parseOrderDate(s: unknown): Date | null {
  const t = String(s ?? '').trim(); if (!t) return null;
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  return null;
}
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const DAY_LABELS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];

export type NetFn = (o: StatOrder) => number;

/** Gains nets des 7 derniers jours (jour par jour, aujourd'hui inclus). Base : commandes livrées. */
export function last7Days(orders: StatOrder[], net: NetFn, now: Date = new Date()) {
  const today = startOfDay(now);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(today); d.setDate(today.getDate() - (6 - i)); return { d, label: DAY_LABELS[d.getDay()], net: 0 }; });
  const idx = new Map(days.map((x, i) => [dayKey(x.d), i]));
  for (const o of orders) {
    if (o.status !== 'livree') continue;
    const d = parseOrderDate(o.date); if (!d) continue;
    const i = idx.get(dayKey(d)); if (i !== undefined) days[i].net += net(o);
  }
  return { days: days.map(x => ({ label: x.label, net: x.net })), total: days.reduce((s, x) => s + x.net, 0) };
}

/** Ce mois contre le mois dernier, par tranches d'environ une semaine. `diffPercent` est null s'il n'y a rien à comparer. */
export function monthCompare(orders: StatOrder[], net: NetFn, now: Date = new Date()) {
  const cm = now.getMonth(), cy = now.getFullYear();
  const pm = cm === 0 ? 11 : cm - 1, py = cm === 0 ? cy - 1 : cy;
  const thisWeeks = [0, 0, 0, 0], lastWeeks = [0, 0, 0, 0];
  for (const o of orders) {
    if (o.status !== 'livree') continue;
    const d = parseOrderDate(o.date); if (!d) continue;
    const bin = Math.min(3, Math.floor((d.getDate() - 1) / 7.5));
    if (d.getMonth() === cm && d.getFullYear() === cy) thisWeeks[bin] += net(o);
    else if (d.getMonth() === pm && d.getFullYear() === py) lastWeeks[bin] += net(o);
  }
  const current = thisWeeks.reduce((a, b) => a + b, 0), last = lastWeeks.reduce((a, b) => a + b, 0);
  const diffPercent = last > 0 ? Math.round(((current - last) / last) * 100) : null;
  return { thisWeeks, lastWeeks, current, last, diffPercent, prevMonthIndex: pm };
}

export type ProductStat = { id: string; name: string; category: string; units: number; revenue: number };
export type CategoryStat = { category: string; units: number; revenue: number; share: number };

/** Produits et catégories les plus vendus (commandes payées). Part en % du chiffre d'affaires. */
export function productStats(orders: StatOrder[], products: StatProduct[], vendorId: string) {
  const info = new Map(products.map(p => [p.id, p]));
  const byProduct = new Map<string, ProductStat>();
  for (const o of orders) {
    if (!isPaid(o)) continue;
    for (const it of ownItems(o, vendorId)) {
      const id = String(it.productId ?? it.productNom ?? ''); if (!id) continue;
      const p = info.get(id);
      const row = byProduct.get(id) || { id, name: p?.nom || it.productNom || 'Produit', category: p?.cat || 'Autre', units: 0, revenue: 0 };
      row.units += Number(it.qte) || 1; row.revenue += lineValue(it); byProduct.set(id, row);
    }
  }
  const products_ = [...byProduct.values()].sort((a, b) => b.revenue - a.revenue || b.units - a.units);
  const cats = new Map<string, { units: number; revenue: number }>();
  for (const p of products_) { const c = cats.get(p.category) || { units: 0, revenue: 0 }; c.units += p.units; c.revenue += p.revenue; cats.set(p.category, c); }
  const totalRevenue = products_.reduce((s, p) => s + p.revenue, 0), totalUnits = products_.reduce((s, p) => s + p.units, 0);
  const categories: CategoryStat[] = [...cats.entries()].map(([category, v]) => ({ category, ...v, share: totalRevenue > 0 ? v.revenue / totalRevenue : 0 })).sort((a, b) => b.revenue - a.revenue);
  return { products: products_, categories, totalRevenue, totalUnits };
}

/** D'où viennent les commandes payées (lieu de livraison indiqué par l'acheteur). */
export function regionStats(orders: StatOrder[]) {
  const paid = orders.filter(isPaid);
  const dep = new Map<string, { orders: number; clients: Set<string> }>();
  const com = new Map<string, { departement: string; orders: number }>();
  for (const o of paid) {
    const d = String(o.departement || '').trim(); if (!d) continue;
    const e = dep.get(d) || { orders: 0, clients: new Set<string>() }; e.orders++; if (o.clientId) e.clients.add(o.clientId); dep.set(d, e);
    const c = String(o.commune || '').trim();
    if (c) { const k = `${d}|${c}`; const x = com.get(k) || { departement: d, orders: 0 }; x.orders++; com.set(k, x); }
  }
  const total = [...dep.values()].reduce((s, e) => s + e.orders, 0);
  const departements = [...dep.entries()].map(([departement, e]) => ({ departement, orders: e.orders, clients: e.clients.size, share: total ? e.orders / total : 0 })).sort((a, b) => b.orders - a.orders);
  const communes = [...com.entries()].map(([k, x]) => ({ commune: k.split('|')[1], departement: x.departement, orders: x.orders })).sort((a, b) => b.orders - a.orders);
  return { departements, communes, total };
}

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export function paymentKind(m: unknown): 'MonCash' | 'Carte' | 'Autre' {
  const s = String(m ?? '').toLowerCase();
  if (/stripe|carte|card/.test(s)) return 'Carte';
  if (/moncash|bazik/.test(s)) return 'MonCash';
  return 'Autre';
}
const top = (m: Map<string, number>, n = 3) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([label, count]) => ({ label, count }));

/** Ce que les clients préfèrent : paiement, couleurs, tailles, jour et moment d'achat, fidélité, panier moyen. */
export function preferenceStats(orders: StatOrder[], vendorId: string) {
  const paid = orders.filter(isPaid);
  const pay = new Map<string, number>(), colors = new Map<string, number>(), sizes = new Map<string, number>();
  const wd = new Array(7).fill(0); const slots = { matin: 0, apresmidi: 0, soir: 0 };
  const perClient = new Map<string, number>(); let basketSum = 0;
  for (const o of paid) {
    const k = paymentKind(o.paymentMethod); pay.set(k, (pay.get(k) || 0) + 1);
    for (const it of ownItems(o, vendorId)) {
      const c = String(it.couleur || '').trim(); if (c) colors.set(c, (colors.get(c) || 0) + (Number(it.qte) || 1));
      const s = String(it.taille || '').trim(); if (s) sizes.set(s, (sizes.get(s) || 0) + (Number(it.qte) || 1));
    }
    const d = parseOrderDate(o.date); if (d) wd[d.getDay()]++;
    const h = parseInt(String(o.heure || '').split(':')[0], 10);
    if (Number.isFinite(h)) { if (h < 12) slots.matin++; else if (h < 18) slots.apresmidi++; else slots.soir++; }
    if (o.clientId) perClient.set(o.clientId, (perClient.get(o.clientId) || 0) + 1);
    basketSum += ownItems(o, vendorId).reduce((s, it) => s + lineValue(it), 0);
  }
  const maxWd = Math.max(...wd);
  const slotEntries = Object.entries(slots) as Array<[keyof typeof slots, number]>;
  const bestSlot = slotEntries.sort((a, b) => b[1] - a[1])[0];
  const clients = perClient.size, repeat = [...perClient.values()].filter(n => n >= 2).length;
  return {
    orders: paid.length,
    payment: top(pay, 3).map(x => ({ ...x, share: x.count / paid.length })),
    colors: top(colors), sizes: top(sizes),
    bestWeekday: maxWd > 0 ? WEEKDAYS[wd.indexOf(maxWd)] : null,
    bestMoment: bestSlot && bestSlot[1] > 0 ? ({ matin: 'le matin', apresmidi: 'l’après-midi', soir: 'le soir' } as const)[bestSlot[0]] : null,
    clients, repeatClients: repeat, repeatShare: clients ? repeat / clients : 0,
    averageBasket: paid.length ? Math.round(basketSum / paid.length) : 0,
  };
}

/** Note moyenne réelle sur les avis des produits du vendeur (null s'il n'y en a pas). */
export function ratingStats(reviews: Array<{ productId: string; note: number }>, productIds: string[]) {
  const ids = new Set(productIds);
  const mine = reviews.filter(r => ids.has(r.productId) && Number(r.note) > 0);
  return { count: mine.length, average: mine.length ? Math.round((mine.reduce((s, r) => s + Number(r.note), 0) / mine.length) * 10) / 10 : null };
}

/** Commandes payées passées sur les `days` derniers jours (aujourd'hui inclus). */
export function paidOrdersSince(orders: StatOrder[], days: number, now: Date = new Date()): number {
  const from = startOfDay(now); from.setDate(from.getDate() - (days - 1));
  return orders.filter(o => { if (!isPaid(o)) return false; const d = parseOrderDate(o.date); return !!d && d.getTime() >= from.getTime(); }).length;
}
/** Taux de conversion en % (une décimale) ; null s'il n'y a pas de visite ou si les chiffres sont incohérents (suivi récent). */
export function conversionRate(orders: number, views: number): number | null {
  if (!(views > 0) || orders > views) return null;
  return Math.round((orders / views) * 1000) / 10;
}
