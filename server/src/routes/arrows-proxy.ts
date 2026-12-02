import { Router } from 'express';
import { recordAudit } from '../audit.js';
import { arrowsPermission, signedArrowsRequest } from '../integrations/arrows.js';
import { requireAuth } from '../security.js';

export const arrowsProxyRouter = Router();
arrowsProxyRouter.use(requireAuth);
arrowsProxyRouter.all('/*path', async (req, res) => {
  const prefix = '/api/v1/arrows/admin';
  const route = req.originalUrl.slice(prefix.length) || '/';
  const permission = arrowsPermission(req.method, route);
  if (!permission) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Arrows route is not available.' } });
  if (!req.admin!.appScopes.includes('arrows') || (req.admin!.role !== 'super_admin' && !req.admin!.permissions.includes(permission))) {
    return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'Your administrator role cannot access this Arrows operation.' } });
  }
  try {
    const result = await signedArrowsRequest(req, route);
    if (req.method !== 'GET') await recordAudit(req, `arrows.${route.split('?')[0]?.split('/').filter(Boolean).join('.')}.${req.method.toLowerCase()}`, route.split('?')[0] || 'arrows', { applicationId: 'arrows', result: result.status < 400 ? 'success' : 'failure' });
    res.status(result.status).json(result.payload);
  } catch (error) {
    const failure = error as Error & { status?: number; code?: string };
    res.status(failure.status ?? 502).json({ error: { code: failure.code ?? 'ARROWS_UNAVAILABLE', message: failure.status ? failure.message : 'Arrows API is unavailable.' } });
  }
});
