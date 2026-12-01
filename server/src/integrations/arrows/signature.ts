import { createHmac } from 'node:crypto';

export const ARROWS_SERVICE_KEY_ID = 'legacy';

export function signArrowsServiceRequest(input: {
  timestamp: string;
  nonce: string;
  method: string;
  path: string;
  adminId: string;
  permission: string;
  app: string;
  bodyHash: string;
}, secret: string): string {
  const canonical = [ARROWS_SERVICE_KEY_ID, input.timestamp, input.nonce, input.method.toUpperCase(), input.path, input.adminId, input.permission, input.app, input.bodyHash].join('\n');
  return createHmac('sha256', secret).update(canonical).digest('hex');
}
