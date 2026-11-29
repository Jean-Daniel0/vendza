import assert from 'node:assert/strict';
import { cleanDepartement, isUuid, makeLimiter, aggregateViews } from '../server/productViews';
import { firstViewToday } from '../src/lib/viewTracker';

assert.equal(cleanDepartement('ouest'), 'Ouest'); assert.equal(cleanDepartement(" grand'anse "), "Grand'Anse");
assert.equal(cleanDepartement('<script>'), ''); assert.equal(cleanDepartement(undefined), '');
assert.equal(isUuid('3f2b8c1e-5a4d-4e6f-9a1b-0c2d3e4f5a6b'), true); assert.equal(isUuid('1; drop table'), false); assert.equal(isUuid(12), false);

let t = 0; const ok = makeLimiter(3, 1000, () => t);
assert.deepEqual([ok('a'), ok('a'), ok('a'), ok('a')], [true, true, true, false]);
assert.equal(ok('b'), true);               // une autre adresse n'est pas touchée
t = 1500; assert.equal(ok('a'), true);     // la fenêtre est passée

const rows = [
  { product_id: 'p1', day: '2026-11-27', departement: 'Ouest', views: 3 }, { product_id: 'p1', day: '2026-11-28', departement: '', views: 2 },
  { product_id: 'p2', day: '2026-11-28', departement: 'Ouest', views: 4 }, { product_id: 'p3', day: '2026-11-28', departement: 'Nord', views: 0 },
];
const a = aggregateViews(rows);
assert.equal(a.total, 9);
assert.deepEqual(a.by_product, [{ product_id: 'p1', views: 5 }, { product_id: 'p2', views: 4 }]);
assert.deepEqual(a.by_departement, [{ departement: 'Ouest', views: 7 }, { departement: '', views: 2 }]);
assert.deepEqual(a.by_day, [{ day: '2026-11-27', views: 3 }, { day: '2026-11-28', views: 6 }]);
assert.equal(aggregateViews([]).total, 0);

const mem = () => { const m: Record<string, string> = {}; return { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => { m[k] = v; } }; };
const s = mem();
assert.equal(firstViewToday(s, 'p1', '2026-11-28'), true);
assert.equal(firstViewToday(s, 'p1', '2026-11-28'), false);   // pas de double comptage le même jour
assert.equal(firstViewToday(s, 'p2', '2026-11-28'), true);
assert.equal(firstViewToday(s, 'p1', '2026-11-29'), true);    // nouveau jour : on recompte
console.log('✓ productViews');
