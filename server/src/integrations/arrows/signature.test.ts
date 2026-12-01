import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { ARROWS_SERVICE_KEY_ID, signArrowsServiceRequest } from './signature.js';

test('signs the canonical request expected by the Arrows admin middleware', () => {
  const secret = 'a'.repeat(48);
  const input = {
    timestamp: '1796101200000',
    nonce: '123e4567-e89b-42d3-a456-426614174000',
    method: 'patch',
    path: '/api/v1/admin/configuration',
    adminId: 'admin@example.com',
    permission: 'arrows.config.manage',
    app: 'arrows',
    bodyHash: 'f'.repeat(64),
  };
  const serverCanonical = [ARROWS_SERVICE_KEY_ID, input.timestamp, input.nonce, input.method.toUpperCase(), input.path, input.adminId, input.permission, input.app, input.bodyHash].join('\n');
  const expected = createHmac('sha256', secret).update(serverCanonical).digest('hex');
  assert.equal(signArrowsServiceRequest(input, secret), expected);
});
