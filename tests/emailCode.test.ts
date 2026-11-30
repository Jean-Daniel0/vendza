import assert from 'node:assert/strict';
import { cleanCode, isValidCode, secondsLeft, friendlyAuthError, isEmailNotConfirmed } from '../src/lib/emailCode';

assert.equal(cleanCode('123 456'), '123456');
assert.equal(cleanCode('12-34-56'), '123456');
assert.equal(cleanCode('1234567890'), '123456');
assert.equal(cleanCode('abc'), '');
assert.equal(cleanCode(undefined as any), '');
assert.equal(isValidCode('12345'), false);
assert.equal(isValidCode('123456'), true);
assert.equal(isValidCode('12 34 56'), true);

assert.equal(secondsLeft(0, 5000), 0);
assert.equal(secondsLeft(1000, 1000), 60);
assert.equal(secondsLeft(1000, 31000), 30);
assert.equal(secondsLeft(1000, 100000), 0);

assert.match(friendlyAuthError({ message: 'Token has expired or is invalid' }), /incorrect ou expiré/);
assert.match(friendlyAuthError({ status: 429, message: 'x' }), /Trop de demandes/);
assert.match(friendlyAuthError({ message: 'For security purposes, you can only request this after 45 seconds.' }), /Trop de demandes/);
assert.match(friendlyAuthError({ message: 'New password should be different from the old password.' }), /différent/);
assert.match(friendlyAuthError({ message: 'boom' }), /erreur/);

assert.equal(isEmailNotConfirmed({ code: 'email_not_confirmed' }), true);
assert.equal(isEmailNotConfirmed({ message: 'Email not confirmed' }), true);
assert.equal(isEmailNotConfirmed({ message: 'Invalid login credentials' }), false);
console.log('emailCode ✓');
