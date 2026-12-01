import { Router } from 'express';
import { Admin } from '../database/models/Admin.js';
import { Application } from '../database/models/Application.js';
import { AuditLog } from '../database/models/AuditLog.js';
import { requireAdmin, requireAppScope, requirePermission } from '../middleware/http.js';
import { callArrowsAdmin, type ArrowResource } from '../integrations/arrows/client.js';
import { applicationsRouter } from '../modules/applications/routes.js';
import { authRouter } from '../modules/auth/routes.js';
import { settingsRouter } from '../modules/settings/routes.js';
import { getPlatformSetting } from '../modules/settings/configuration.js';

export const apiRouter = Router();
apiRouter.use('/auth', authRouter);
apiRouter.use('/applications', applicationsRouter);
apiRouter.use('/system', settingsRouter);

apiRouter.get('/overview', requireAdmin, requirePermission('applications.read'), async (_req, res) => {
  const [total, active, development, recent] = await Promise.all([
    Application.countDocuments(), Application.countDocuments({ status: 'active' }), Application.countDocuments({ status: { $in: ['development', 'testing'] } }), AuditLog.find().sort({ createdAt: -1 }).limit(8).lean(),
  ]);
  const arrows = await Application.findOne({ appId: 'arrows' }).lean();
  res.json({ data: { applications: { total, active, development }, users: { value: null, availability: 'not_collected' }, revenue: { value: null, availability: 'not_connected' }, arrows: { status: arrows?.connectionStatus ?? 'unregistered' }, recentActivity: recent } });
});

apiRouter.get('/administrators', requireAdmin, requirePermission('administrators.manage'), async (_req, res) => {
  const items = await Admin.find().select('email displayName role permissions appScopes mfaEnabled active lastLoginAt createdAt').sort({ createdAt: -1 }).lean();
  res.json({ data: { items, total: items.length } });
});

apiRouter.get('/search', requireAdmin, requirePermission('applications.read'), async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
  if (q.length < 1) return res.json({ data: { applications: [], audit: [] } });
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const [applications, audit] = await Promise.all([
    Application.find({ $or: [{ name: new RegExp(escaped, 'i') }, { appId: new RegExp(escaped, 'i') }, { description: new RegExp(escaped, 'i') }] }).limit(20).lean(),
    req.admin!.role === 'super_admin' || req.admin!.permissions.includes('audit_logs.read') ? AuditLog.find({ $or: [{ action: new RegExp(escaped, 'i') }, { target: new RegExp(escaped, 'i') }] }).sort({ createdAt: -1 }).limit(20).lean() : Promise.resolve([]),
  ]);
  res.json({ data: { applications, audit } });
});

apiRouter.post('/administrators/invitations', requireAdmin, requirePermission('administrators.manage'), async (_req, res) => res.status(503).json({ error: { code: 'EMAIL_NOT_CONFIGURED', message: 'Administrator invitations require SMTP, which is not configured.' } }));

apiRouter.get('/audit-logs', requireAdmin, requirePermission('audit_logs.read'), async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const before = req.query.before ? new Date(String(req.query.before)) : undefined;
  const query = before && !Number.isNaN(before.valueOf()) ? { createdAt: { $lt: before } } : {};
  const items = await AuditLog.find(query).sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ data: { items, nextCursor: items.length === limit ? items.at(-1)?.createdAt : null } });
});

const resources: Record<ArrowResource, { get: string; post?: string; patch?: string; delete?: string }> = {
  overview: { get: 'arrows.overview.read' },
  players: { get: 'arrows.players.read', patch: 'arrows.players.suspend' },
  cosmetics: { get: 'arrows.cosmetics.read', post: 'arrows.cosmetics.manage', patch: 'arrows.cosmetics.manage' },
  'redeem-codes': { get: 'arrows.redeem_codes.read', post: 'arrows.redeem_codes.create', patch: 'arrows.redeem_codes.create' },
  configuration: { get: 'arrows.config.read', patch: 'arrows.config.manage' },
  'billing-settings': { get: 'arrows.config.read', patch: 'arrows.config.manage', delete: 'arrows.config.manage' },
  transactions: { get: 'arrows.coins.read', post: 'arrows.coins.manage' },
  purchases: { get: 'arrows.purchases.read' },
};

apiRouter.all('/arrows/admin/:resource', requireAdmin, async (req, res) => {
  const resourceName = String(req.params.resource || '');
  const resource = resources[resourceName as ArrowResource];
  if (!resource) return res.status(404).json({ error: { code: 'RESOURCE_NOT_FOUND', message: 'Arrows resource is not supported.' }, requestId: req.requestId });
  if (resourceName === 'billing-settings' && req.admin!.role !== 'super_admin') return res.status(403).json({ error: { code: 'SUPER_ADMIN_REQUIRED', message: 'Only a Super Admin can manage billing configuration.' }, requestId: req.requestId });
  const permission = req.method === 'GET' ? resource.get : req.method === 'POST' ? resource.post : req.method === 'PATCH' ? resource.patch : req.method === 'DELETE' ? resource.delete : undefined;
  if (!permission) return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'This operation is not available.' }, requestId: req.requestId });
  const ownPermissions = req.admin!.permissions;
  if (req.admin!.role !== 'super_admin' && !ownPermissions.includes(permission)) return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'You do not have permission to perform this action.' }, requestId: req.requestId });
  if (req.admin!.role !== 'super_admin' && !req.admin!.appScopes.includes('arrows')) return res.status(403).json({ error: { code: 'APP_SCOPE_DENIED', message: 'You are not assigned to Arrows.' }, requestId: req.requestId });
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query)) if (typeof value === 'string' && ['q','page','limit','status','start','end'].includes(key)) query.set(key, value);
  try {
    const result = await callArrowsAdmin({ method: req.method, path: resourceName, permission, adminId: req.admin!.id, requestId: req.requestId, query, body: req.method === 'GET' ? undefined : req.body });
    res.json(result);
  } catch (error) {
    const e = error as Error & { status?: number; code?: string; missing?: string[] };
    res.status(e.status || 503).json({ error: { code: e.code || 'ARROWS_UNAVAILABLE', message: e.message || 'Arrows is unavailable.', ...(e.missing ? { missing: e.missing } : {}) }, requestId: req.requestId });
  }
});

apiRouter.patch('/arrows/admin/:resource/:id', requireAdmin, async (req, res) => {
  const resource = String(req.params.resource || '') as ArrowResource;
  const definition = resources[resource];
  if (!definition?.patch) return res.status(404).json({ error: { code: 'RESOURCE_NOT_FOUND', message: 'Arrows resource is not supported.' }, requestId: req.requestId });
  if (req.admin!.role !== 'super_admin' && (!req.admin!.permissions.includes(definition.patch) || !req.admin!.appScopes.includes('arrows'))) return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'You do not have permission to perform this action.' }, requestId: req.requestId });
  try {
    const result = await callArrowsAdmin({ method: 'PATCH', path: `${resource}/${encodeURIComponent(String(req.params.id || ''))}`, permission: definition.patch, adminId: req.admin!.id, requestId: req.requestId, body: req.body });
    res.json(result);
  } catch (error) {
    const e = error as Error & { status?: number; code?: string; missing?: string[] };
    res.status(e.status || 503).json({ error: { code: e.code || 'ARROWS_UNAVAILABLE', message: e.message || 'Arrows is unavailable.', ...(e.missing ? { missing: e.missing } : {}) }, requestId: req.requestId });
  }
});

apiRouter.get('/system/status', requireAdmin, requirePermission('security.read'), async (_req, res) => {
  const [arrowsUrl, arrowsSecret] = await Promise.all([getPlatformSetting('ARROWS_API_URL'), getPlatformSetting('ARROWS_SERVICE_SECRET')]);
  const arrowsConfigured = Boolean(arrowsUrl && arrowsSecret);
  res.json({ data: { database: 'connected', arrows: arrowsConfigured ? 'configured' : 'unconfigured', email: 'unconfigured', mfa: 'available', billing: 'not_connected' } });
});
