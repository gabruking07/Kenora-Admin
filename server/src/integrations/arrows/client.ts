import { createHash, randomUUID } from 'node:crypto';
import { ARROWS_SERVICE_KEY_ID, signArrowsServiceRequest } from './signature.js';
import { getPlatformSetting } from '../../modules/settings/configuration.js';

export type ArrowResource = 'overview' | 'players' | 'cosmetics' | 'redeem-codes' | 'configuration' | 'billing-settings' | 'transactions' | 'purchases';

export async function callArrowsAdmin<T>(input: { method: string; path: string; permission: string; adminId: string; requestId?: string; query?: URLSearchParams; body?: unknown }): Promise<T> {
  const [apiUrl, serviceSecret] = await Promise.all([getPlatformSetting('ARROWS_API_URL'), getPlatformSetting('ARROWS_SERVICE_SECRET')]);
  const missing: string[] = [];
  if (!apiUrl) missing.push('ARROWS_API_URL');
  if (!serviceSecret) missing.push('ARROWS_SERVICE_SECRET');
  if (missing.length) throw Object.assign(new Error(`Missing central API setting${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}.`), { status: 503, code: 'INTEGRATION_UNCONFIGURED', missing });
  let baseUrl: URL;
  try { baseUrl = new URL(apiUrl); }
  catch { throw Object.assign(new Error('ARROWS_API_URL is not a valid URL.'), { status: 503, code: 'INTEGRATION_UNCONFIGURED', missing: ['ARROWS_API_URL'] }); }
  const path = `/api/v1/admin/${input.path}${input.query?.size ? `?${input.query}` : ''}`;
  const timestamp = String(Date.now());
  const nonce = randomUUID();
  const serializedBody = input.body === undefined ? (input.method.toUpperCase() === 'DELETE' ? '{}' : undefined) : JSON.stringify(input.body);
  const bodyHash = createHash('sha256').update(serializedBody ?? '').digest('hex');
  const signature = signArrowsServiceRequest({ timestamp, nonce, method: input.method, path, adminId: input.adminId, permission: input.permission, app: 'arrows', bodyHash }, serviceSecret);
  const response = await fetch(new URL(path, baseUrl), {
    method: input.method,
    headers: {
      'content-type': 'application/json',
      'x-kt-key-id': ARROWS_SERVICE_KEY_ID,
      'x-kt-timestamp': timestamp,
      'x-kt-nonce': nonce,
      'x-kt-admin': input.adminId,
      'x-kt-permission': input.permission,
      'x-kt-app': 'arrows',
      'x-kt-signature': signature,
      ...(input.requestId ? { 'x-request-id': input.requestId } : {}),
    },
    body: serializedBody,
    signal: AbortSignal.timeout(8_000),
  });
  const payload = await response.json().catch(() => ({ error: { code: 'UPSTREAM_ERROR', message: 'Arrows returned an unreadable response.' } }));
  if (!response.ok) throw Object.assign(new Error(payload?.error?.message || 'Arrows request failed.'), { status: response.status, code: payload?.error?.code || 'ARROWS_ERROR' });
  return payload as T;
}
