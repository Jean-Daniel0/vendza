import assert from 'node:assert/strict';
import { normalizeFrom, loadEmailConfig } from '../server/email';

assert.equal(normalizeFrom('Vendza <contact@vendza.store>'), 'Vendza <contact@vendza.store>');
assert.equal(normalizeFrom('contact@vendza.store'), 'contact@vendza.store');
assert.equal(normalizeFrom('"Vendza <contact@vendza.store>"'), 'Vendza <contact@vendza.store>');
assert.equal(normalizeFrom("'contact@vendza.store'"), 'contact@vendza.store');
assert.equal(normalizeFrom('EMAIL_FROM=Vendza <contact@vendza.store>'), 'Vendza <contact@vendza.store>');
assert.equal(normalizeFrom('Vendza contact@vendza.store'), 'Vendza <contact@vendza.store>');
assert.equal(normalizeFrom('"Vendza" <contact@vendza.store>'), 'Vendza <contact@vendza.store>');
assert.equal(normalizeFrom('<contact@vendza.store>'), 'contact@vendza.store');
assert.equal(normalizeFrom('Vendza'), '');
assert.equal(normalizeFrom(''), '');
assert.equal(loadEmailConfig({ RESEND_API_KEY: 'k', EMAIL_FROM: 'Vendza' }), null);
assert.equal(loadEmailConfig({ RESEND_API_KEY: 'k', EMAIL_FROM: '"Vendza <a@b.co>"' })?.from, 'Vendza <a@b.co>');
console.log('emailFrom ✓');
