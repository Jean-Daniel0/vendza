import assert from 'node:assert/strict';
import { parseOrderDate, last7Days, monthCompare, productStats, regionStats, preferenceStats, ratingStats, paymentKind, isPaid } from '../src/lib/dashboardStats';

const NOW = new Date(2026, 10, 28, 15, 0); // 28 nov. 2026
const it = (id: string, prix: number, qte = 1, extra: any = {}) => ({ productId: id, productNom: 'P' + id, prix, qte, vendeurId: 'V', ...extra });
const o = (id: string, date: string, status: string, items: any[], extra: any = {}) => ({ id, date, status, items, clientId: 'c' + id, departement: 'Ouest', commune: 'Delmas', heure: '10:00', paymentMethod: 'moncash', ...extra });
const net = (ord: any) => ord.items.filter((i: any) => i.vendeurId === 'V').reduce((s: number, i: any) => s + i.prix * i.qte, 0) * 0.8;

assert.equal(parseOrderDate('28/11/2026')!.getDate(), 28);
assert.equal(parseOrderDate('2026-11-05')!.getMonth(), 10);
assert.equal(parseOrderDate('n’importe quoi'), null);
assert.equal(isPaid({ status: 'payee' }) && isPaid({ status: 'livree' }) && !isPaid({ status: 'annulee' }), true);
assert.equal(paymentKind('stripe'), 'Carte'); assert.equal(paymentKind('moncash_sandbox'), 'MonCash'); assert.equal(paymentKind(''), 'Autre');

const orders: any[] = [
  o('1', '28/11/2026', 'livree', [it('a', 1000, 2)]),                         // aujourd'hui, 2000
  o('2', '26/11/2026', 'livree', [it('b', 500)], { departement: 'Nord', commune: 'Cap', paymentMethod: 'stripe', heure: '19:30' }),
  o('3', '10/11/2026', 'payee', [it('a', 1000, 1, { couleur: 'Rouge', taille: 'M' })]),    // payée non livrée : pas dans les gains
  o('4', '12/10/2026', 'livree', [it('a', 1000, 1)]),                         // mois dernier
  o('5', '27/11/2026', 'annulee', [it('a', 1000, 5)]),                        // annulée : ignorée partout
];
orders[2].clientId = 'c1'; // c1 a deux commandes payées

// 7 jours : seulement les livrées des 7 derniers jours
const w = last7Days(orders, net, NOW);
assert.equal(w.days.length, 7); assert.equal(w.days[6].net, 1600); assert.equal(w.days[4].net, 400); assert.equal(w.total, 2000);
assert.equal(w.days[6].label, 'Sam');
// Mois : novembre vs octobre
const m = monthCompare(orders, net, NOW);
assert.equal(m.current, 2000);
assert.equal(m.last, 800); assert.equal(m.diffPercent, 150);
assert.equal(monthCompare([], net, NOW).diffPercent, null);                                   // rien à comparer : pas de faux pourcentage
assert.equal(monthCompare([orders[0]], net, NOW).diffPercent, null);                          // 1er mois de ventes : pas de +100 % inventé
// Janvier : le mois précédent est décembre de l'an passé
assert.equal(monthCompare([o('x', '15/12/2025', 'livree', [it('a', 100)])], net, new Date(2026, 0, 10)).last, 80);

// Produits
const names = [{ id: 'a', nom: 'Robe', cat: 'Mode' }, { id: 'b', nom: 'Sac', cat: 'Accessoires' }];
const ps = productStats(orders, names, 'V');
assert.deepEqual(ps.products.map(p => [p.name, p.units, p.revenue]), [['Robe', 4, 4000], ['Sac', 1, 500]]);
assert.equal(ps.categories[0].category, 'Mode'); assert.ok(Math.abs(ps.categories[0].share - 4000 / 4500) < 1e-9);
assert.equal(ps.totalUnits, 5);
// les articles d'un autre vendeur dans une commande mixte ne comptent pas
assert.equal(productStats([o('m', '28/11/2026', 'livree', [it('a', 1000), { productId: 'q', productNom: 'Q', prix: 9999, qte: 1, vendeurId: 'AUTRE' }])], names, 'V').totalUnits, 1);
assert.deepEqual(productStats([], names, 'V').products, []);

// Régions
const r = regionStats(orders);
assert.equal(r.total, 4); assert.equal(r.departements[0].departement, 'Ouest'); assert.equal(r.departements[0].orders, 3);
assert.equal(r.departements[1].departement, 'Nord'); assert.equal(r.communes[0].commune, 'Delmas');

// Préférences
const pf = preferenceStats(orders, 'V');
assert.equal(pf.orders, 4);
assert.deepEqual(pf.payment.map(x => x.label), ['MonCash', 'Carte']);
assert.deepEqual(pf.colors, [{ label: 'Rouge', count: 1 }]); assert.deepEqual(pf.sizes, [{ label: 'M', count: 1 }]);
assert.equal(pf.bestMoment, 'le matin'); assert.equal(pf.repeatClients, 1); assert.equal(pf.clients, 3);
assert.equal(pf.averageBasket, Math.round((2000 + 500 + 1000 + 1000) / 4));
assert.equal(preferenceStats([], 'V').bestWeekday, null);

// Note : réelle ou rien
assert.deepEqual(ratingStats([], ['a']), { count: 0, average: null });
assert.deepEqual(ratingStats([{ productId: 'a', note: 5 }, { productId: 'a', note: 4 }, { productId: 'zzz', note: 1 }], ['a']), { count: 2, average: 4.5 });
console.log('✓ vendorStats');
import { countCartInterest } from '../server/vendorInsights';
assert.deepEqual(countCartInterest([]), { in_carts: 0, by_product: [] });
assert.deepEqual(countCartInterest([{ product_id: 'a', user_id: 'u1' }, { product_id: 'a', user_id: 'u1' }, { product_id: 'a', user_id: 'u2' }, { product_id: 'b', user_id: 'u1' }]), { in_carts: 2, by_product: [{ product_id: 'a', carts: 2 }, { product_id: 'b', carts: 1 }] });
console.log('✓ vendorInsights');
import { paidOrdersSince, conversionRate } from '../src/lib/dashboardStats';
{
  const N = new Date(2026, 10, 28);
  const os: any[] = [{ id: 'a', status: 'livree', date: '28/11/2026', items: [] }, { id: 'b', status: 'payee', date: '01/11/2026', items: [] }, { id: 'c', status: 'livree', date: '20/10/2026', items: [] }, { id: 'd', status: 'annulee', date: '27/11/2026', items: [] }];
  assert.equal(paidOrdersSince(os, 30, N), 2);
  assert.equal(paidOrdersSince(os, 7, N), 1);
  assert.equal(conversionRate(2, 40), 5); assert.equal(conversionRate(1, 3), 33.3);
  assert.equal(conversionRate(0, 0), null);       // aucune visite : pas de taux
  assert.equal(conversionRate(5, 2), null);       // plus de commandes que de visites suivies : pas de faux taux
  console.log('✓ conversion');
}
