import assert from 'node:assert/strict';
import { makeLimiter } from '../server/emailStatus';

let t = 0;
const allowed = makeLimiter(3, 1000, () => t);
assert.equal(allowed('a'), true); assert.equal(allowed('a'), true); assert.equal(allowed('a'), true);
assert.equal(allowed('a'), false, 'au-delà de la limite : refusé');
assert.equal(allowed('b'), true, 'une autre adresse IP n’est pas touchée');
t = 1500;
assert.equal(allowed('a'), true, 'après la fenêtre : de nouveau autorisé');
console.log('emailStatus: OK');
