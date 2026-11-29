import assert from 'node:assert/strict';
import { nearestZone, distanceKm, readGeo, saveGranted, saveDeclined, clearGeo, viewerRegion, shouldAskGeo, regionRank, detectZone, POINTS, GEO_KEY, GRANTED_DAYS, DECLINED_DAYS } from '../src/lib/geo';
import { HAITIAN_ZONES } from '../src/data';

const mem = () => { const m: Record<string, string> = {}; return { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => { m[k] = v; }, removeItem: (k: string) => { delete m[k]; } }; };
const T = 1_800_000_000_000, DAY = 86400000;

// Toutes les communes de l'application ont un point, avec le même nom de département
for (const [dept, communes] of Object.entries(HAITIAN_ZONES)) for (const c of communes) assert.ok(POINTS.some(p => p.departement === dept && p.commune === c), `point manquant : ${dept} / ${c}`);
assert.equal(POINTS.length, Object.values(HAITIAN_ZONES).flat().length);

assert.ok(Math.abs(distanceKm(18.5944, -72.3074, 19.7578, -72.2042) - 130) < 8);          // Port-au-Prince – Cap-Haïtien
assert.deepEqual(nearestZone(18.5125, -72.2853), { departement: 'Ouest', commune: 'Pétion-Ville' });
assert.deepEqual(nearestZone(19.76, -72.21), { departement: 'Nord', commune: 'Cap-Haïtien' });
assert.deepEqual(nearestZone(18.65, -74.1), { departement: "Grand'Anse", commune: 'Jérémie' });
assert.equal(nearestZone(40.7128, -74.006), null);   // New York : pas de région
assert.equal(nearestZone(18.9, -70.1), null);        // République dominicaine, loin des communes
assert.equal(nearestZone('abc', 3), null); assert.equal(nearestZone(95, 0), null); assert.equal(nearestZone(undefined, undefined), null);

// Choix mémorisé
const s = mem();
assert.equal(readGeo(s, T), null);
saveGranted(s, { departement: 'Ouest', commune: 'Delmas' }, T);
assert.deepEqual(readGeo(s, T + DAY), { state: 'granted', departement: 'Ouest', commune: 'Delmas', at: T });
assert.equal(readGeo(s, T + (GRANTED_DAYS + 1) * DAY), null);             // expire : on redemande
assert.equal(s.getItem(GEO_KEY), null);
saveDeclined(s, T); assert.equal(readGeo(s, T + 5 * DAY)!.state, 'declined');
assert.equal(readGeo(s, T + (DECLINED_DAYS + 1) * DAY), null);            // « non » : pas de rappel avant 30 jours
saveGranted(s, { departement: 'Sud', commune: 'Aquin' }, T); clearGeo(s); assert.equal(readGeo(s, T), null);
s.setItem(GEO_KEY, 'pas du json'); assert.equal(readGeo(s, T), null);

// Région du visiteur : profil d'abord, position seulement si acceptée
const g = { state: 'granted' as const, departement: 'Nord', commune: 'Limbé', at: T };
assert.deepEqual(viewerRegion({ departement: 'Sud', commune: 'Aquin' }, g), { departement: 'Sud', commune: 'Aquin', source: 'profil' });
assert.deepEqual(viewerRegion(null, g), { departement: 'Nord', commune: 'Limbé', source: 'position' });
assert.equal(viewerRegion(null, { state: 'declined', at: T }), null);
assert.equal(viewerRegion({ departement: '' }, null), null);
assert.equal(shouldAskGeo(null, null), true); assert.equal(shouldAskGeo({ departement: 'Ouest' }, null), false);
assert.equal(shouldAskGeo(null, { state: 'declined', at: T }), false); assert.equal(shouldAskGeo(null, g), false);

// Classement : même commune > même département > ailleurs
const v = { departement: 'Ouest', commune: 'Delmas', source: 'position' as const };
assert.equal(regionRank({ departement: 'Ouest', commune: 'Delmas' }, v), 2);
assert.equal(regionRank({ departement: 'ouest', commune: 'Carrefour' }, v), 1);
assert.equal(regionRank({ departement: 'Nord', commune: 'Delmas' }, v), 0);
assert.equal(regionRank({ departement: 'Ouest' }, null), 0);

// Détection : la position exacte n'est jamais renvoyée, seulement la zone
(async () => {
  const api = (cb: 'ok' | 'deny' | 'abroad') => ({ getCurrentPosition: (ok: any, ko: any) => cb === 'ok' ? ok({ coords: { latitude: 18.545, longitude: -72.303 } }) : cb === 'abroad' ? ok({ coords: { latitude: 48.85, longitude: 2.35 } }) : ko({ code: 1 }) });
  const r = await detectZone(api('ok')); assert.deepEqual(r, { ok: true, zone: { departement: 'Ouest', commune: 'Delmas' } });
  assert.ok(!JSON.stringify(r).includes('18.545'));
  assert.deepEqual(await detectZone(api('deny')), { ok: false, reason: 'refuse' });
  assert.deepEqual(await detectZone(api('abroad')), { ok: false, reason: 'hors_haiti' });
  assert.deepEqual(await detectZone(undefined), { ok: false, reason: 'indisponible' });
  console.log('✓ geo');
})();
import { productRegionRank } from '../src/lib/geo';
assert.equal(productRegionRank({ departement: 'Nord', vendeurPlan: 'pro_national' }, { departement: 'Ouest', commune: '', source: 'position' }), 1);
assert.equal(productRegionRank({ departement: 'Nord', vendeurPremiumDepts: ['Ouest'] }, { departement: 'Ouest', commune: '', source: 'position' }), 1);
assert.equal(productRegionRank({ departement: 'Nord', vendeurPlan: 'Gratuit' }, { departement: 'Ouest', commune: '', source: 'position' }), 0);
assert.equal(productRegionRank({ departement: 'Ouest', commune: 'Delmas' }, { departement: 'Ouest', commune: 'Delmas', source: 'profil' }), 2);
assert.equal(productRegionRank({ departement: 'Nord', vendeurPlan: 'pro_national' }, null), 0);
console.log('✓ geo rank');
import { placeLabel, distanceToProductKm, distanceLabel } from '../src/lib/geo';
assert.equal(placeLabel({ commune: 'Delmas', departement: 'Ouest' }), 'Delmas · Ouest');
assert.equal(placeLabel({ departement: 'Nord' }), 'Nord');
assert.equal(placeLabel({ caracteristiques: { Origine: 'Haïti' } }), '');          // plus de « Haïti » par défaut
assert.equal(placeLabel({ caracteristiques: { Origine: 'Haiti' } }), '');
assert.equal(placeLabel({ caracteristiques: { Origine: 'Jacmel' } }), 'Jacmel');
assert.equal(placeLabel({}), '');
const vw = { departement: 'Ouest', commune: 'Delmas', source: 'position' as const };
assert.equal(distanceToProductKm({ commune: 'Delmas', departement: 'Ouest' }, vw), 0);
assert.equal(distanceLabel(0), 'Dans votre commune');
const dk = distanceToProductKm({ commune: 'Cap-Haïtien', departement: 'Nord' }, vw)!;
assert.ok(dk >= 125 && dk <= 135 && dk % 5 === 0, String(dk));
assert.equal(distanceToProductKm({ commune: 'Delmas', departement: 'Ouest' }, null), null);
assert.equal(distanceToProductKm({}, vw), null);
assert.ok(distanceToProductKm({ departement: 'Sud' }, vw)! > 50);                   // département seul : centre du département
assert.equal(distanceLabel(null), ''); assert.equal(distanceLabel(2), '≈ 5 km de vous');
console.log('✓ geo place');
