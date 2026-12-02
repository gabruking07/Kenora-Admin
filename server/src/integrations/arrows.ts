import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { integrationConfig } from './settings.js';

const permissionFor = (method: string, route: string) => {
  const resource = route.split('?')[0]?.split('/').filter(Boolean)[0] ?? '';
  if (resource === 'overview' && method === 'GET') return 'arrows.overview.read';
  if (resource === 'players' && method === 'GET') return 'arrows.players.read';
  if (resource === 'players' && method === 'PATCH') return 'arrows.players.suspend';
  if (resource === 'transactions' && method === 'GET') return 'arrows.coins.read';
  if (resource === 'transactions' && method === 'POST') return 'arrows.coins.manage';
  if (resource === 'cosmetics' && method === 'GET') return 'arrows.cosmetics.read';
  if (resource === 'cosmetics' && ['POST', 'PATCH'].includes(method)) return 'arrows.cosmetics.manage';
  if (resource === 'redeem-codes' && method === 'GET') return 'arrows.redeem_codes.read';
  if (resource === 'redeem-codes' && method === 'POST') return 'arrows.redeem_codes.create';
  if (resource === 'redeem-codes' && method === 'PATCH') return 'arrows.redeem_codes.create';
  if (resource === 'configuration' && method === 'GET') return 'arrows.config.read';
  if (resource === 'configuration' && method === 'PATCH') return 'arrows.config.manage';
  if (resource === 'purchases' && method === 'GET') return 'arrows.purchases.read';
  if (resource === 'billing-settings' && method === 'GET') return 'arrows.config.read';
  if (resource === 'billing-settings' && ['PATCH', 'DELETE'].includes(method)) return 'arrows.config.manage';
  return null;
};

export function arrowsPermission(method: string, route: string) {
  return permissionFor(method.toUpperCase(), route);
}

export async function signedArrowsRequest(req: Request, route: string) {
  const config = await integrationConfig();
  if (!config.configured) throw Object.assign(new Error('Arrows API is not configured.'), { status: 503, code: 'ARROWS_UNCONFIGURED' });
  const method = req.method.toUpperCase();
  const permission = permissionFor(method, route);
  if (!permission) throw Object.assign(new Error('Arrows route is not available to the Admin API.'), { status: 404, code: 'NOT_FOUND' });
  const keyId = config.keyId;
  const timestamp = String(Date.now());
  const nonce = randomBytes(18).toString('base64url');
  const adminId = req.admin?.id ?? '';
  const body = ['GET', 'HEAD'].includes(method) ? undefined : req.body;
  const bodyText = body === undefined ? '' : JSON.stringify(body) ?? '';
  const bodyHash = createHash('sha256').update(bodyText).digest('hex');
  const arrowsPath = `/api/v1/admin${route.startsWith('/') ? route : `/${route}`}`;
  const canonical = [keyId, timestamp, nonce, method, arrowsPath, adminId, permission, 'arrows', bodyHash].join('\n');
  const signature = createHmac('sha256', config.secret).update(canonical).digest('hex');
  const response = await fetch(`${config.url}${arrowsPath}`, {
    method,
    headers: {
      'x-kt-key-id': keyId,
      'x-kt-timestamp': timestamp,
      'x-kt-nonce': nonce,
      'x-kt-admin': adminId,
      'x-kt-permission': permission,
      'x-kt-app': 'arrows',
      'x-kt-signature': signature,
      'x-request-id': req.requestId,
      ...(bodyText ? { 'content-type': 'application/json' } : {}),
    },
    ...(bodyText ? { body: bodyText } : {}),
    signal: AbortSignal.timeout(12_000),
  });
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}
