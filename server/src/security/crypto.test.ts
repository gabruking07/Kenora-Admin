import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { decryptSecret, encryptSecret } from './crypto.js';

process.env.ENCRYPTION_KEY = 'unit-test-key-that-is-not-used-in-production';

test('encrypted secrets round-trip and use distinct IVs', () => {
  const one = encryptSecret('totp-secret');
  const two = encryptSecret('totp-secret');
  assert.equal(decryptSecret(one), 'totp-secret');
  assert.notEqual(one, two);
});

test('encrypted secrets reject tampering', () => {
  const value = encryptSecret('test-secret');
  const fields = value.split('.');
  fields[3] = `${fields[3]}AA`;
  assert.throws(() => decryptSecret(fields.join('.')));
});
