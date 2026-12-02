import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { Admin } from '../database/models/Admin.js';
import { AdminAccountToken } from '../database/models/AdminAccountToken.js';
import { Application } from '../database/models/Application.js';
import { AuditLog } from '../database/models/AuditLog.js';
import { requireAdmin, requireAppScope, requirePermission, requireSuperAdmin } from '../middleware/http.js';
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

apiRouter.get('/analytics/summary', requireAdmin, requirePermission('applications.read'), async (req, res) => {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 6);
  const canReadAudit = req.admin!.role === 'super_admin' || req.admin!.permissions.includes('audit_logs.read');
  const [registered, active, developing, todayEvents, weekEvents, dailyRows, recentActivity] = await Promise.all([
    Application.countDocuments(),
    Application.countDocuments({ status: 'active' }),
    Application.countDocuments({ status: { $in: ['development', 'testing'] } }),
    canReadAudit ? AuditLog.countDocuments({ createdAt: { $gte: today } }) : Promise.resolve(null),
    canReadAudit ? AuditLog.countDocuments({ createdAt: { $gte: start } }) : Promise.resolve(null),
    canReadAudit ? AuditLog.aggregate([
      { $match: { createdAt: { $gte: start } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]) : Promise.resolve([]),
    canReadAudit ? AuditLog.find({ createdAt: { $gte: start } }).sort({ createdAt: -1 }).limit(10).lean() : Promise.resolve([]),
  ]);
  const byDay = new Map<string, number>(dailyRows.map((row: { _id: string; count: number }) => [row._id, row.count] as [string, number]));
  const activity = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + offset);
    const key = date.toISOString().slice(0, 10);
    return { date: key, count: byDay.get(key) ?? 0 };
  });
  res.json({ data: {
    applications: { registered, active, developing },
    adminActivity: { available: canReadAudit, today: todayEvents, lastSevenDays: weekEvents, daily: activity, recent: recentActivity },
  } });
});

apiRouter.get('/administrators', requireAdmin, requirePermission('administrators.manage'), async (_req, res) => {
  const items = await Admin.find().select('email displayName role permissions appScopes mfaEnabled active lastLoginAt createdAt').sort({ createdAt: -1 }).lean();
  res.json({ data: { items, total: items.length } });
});

const invitationSchema = z.object({
  email: z.string().trim().email().max(255),
  displayName: z.string().trim().min(2).max(100),
  role: z.enum(['application_admin', 'game_manager', 'developer', 'finance_manager', 'support_manager', 'content_manager', 'read_only']),
  appScopes: z.array(z.string().regex(/^[a-z0-9-]{2,64}$/)).max(20).default([]),
}).strict();

const rolePermissions = {
  application_admin: ['applications.read', 'applications.manage', 'administrators.manage', 'audit_logs.read'],
  game_manager: ['applications.read', 'arrows.overview.read', 'arrows.players.read', 'arrows.players.suspend', 'arrows.cosmetics.read', 'arrows.cosmetics.manage', 'arrows.redeem_codes.read', 'arrows.redeem_codes.create', 'arrows.config.read', 'arrows.config.manage'],
  developer: ['applications.read', 'arrows.overview.read', 'arrows.players.read', 'arrows.cosmetics.read', 'arrows.redeem_codes.read', 'arrows.config.read'],
  finance_manager: ['applications.read', 'arrows.overview.read', 'arrows.coins.read', 'arrows.coins.manage', 'arrows.purchases.read', 'audit_logs.read'],
  support_manager: ['applications.read', 'arrows.overview.read', 'arrows.players.read', 'arrows.players.suspend', 'arrows.coins.read', 'arrows.purchases.read', 'audit_logs.read'],
  content_manager: ['applications.read', 'arrows.overview.read', 'arrows.cosmetics.read', 'arrows.cosmetics.manage', 'arrows.redeem_codes.read', 'arrows.redeem_codes.create', 'arrows.config.read'],
  read_only: ['applications.read', 'arrows.overview.read', 'arrows.players.read', 'arrows.cosmetics.read', 'arrows.redeem_codes.read', 'arrows.config.read', 'arrows.coins.read', 'arrows.purchases.read', 'audit_logs.read'],
} as const;

function hashAccountToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

apiRouter.post('/administrators/invitations', requireAdmin, requireSuperAdmin, async (req, res) => {
  const parsed = invitationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues.map((issue) => issue.message).join(' ') }, requestId: req.requestId });
  const email = parsed.data.email.toLowerCase();
  if (await Admin.exists({ email })) return res.status(409).json({ error: { code: 'ADMIN_EXISTS', message: 'An administrator already uses that email address.' }, requestId: req.requestId });
  const knownApplications = new Set((await Application.find({ appId: { $in: parsed.data.appScopes } }).select('appId').lean()).map((item) => item.appId));
  if (parsed.data.appScopes.some((scope) => !knownApplications.has(scope))) return res.status(400).json({ error: { code: 'APP_SCOPE_INVALID', message: 'Choose application scopes that exist in the registry.' }, requestId: req.requestId });

  const now = new Date();
  await AdminAccountToken.updateMany({ kind: 'invitation', email, usedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } });
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60_000);
  await AdminAccountToken.create({
    kind: 'invitation', tokenHash: hashAccountToken(token), email, displayName: parsed.data.displayName,
    role: parsed.data.role, permissions: [...rolePermissions[parsed.data.role]], appScopes: parsed.data.appScopes,
    createdBy: req.admin!.id, expiresAt,
  });
  await AuditLog.create({ adminId: req.admin!.id, action: 'administrators.invitation.create', target: email, after: { role: parsed.data.role, appScopes: parsed.data.appScopes }, requestId: req.requestId });
  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json({ data: { token, expiresAt } });
});

apiRouter.post('/administrators/:id/password-reset', requireAdmin, requireSuperAdmin, async (req, res) => {
  const admin = await Admin.findById(req.params.id).select('email active');
  if (!admin || !admin.active) return res.status(404).json({ error: { code: 'ADMIN_NOT_FOUND', message: 'Active administrator was not found.' }, requestId: req.requestId });
  const now = new Date();
  await AdminAccountToken.updateMany({ kind: 'password_reset', email: admin.email, usedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } });
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + 30 * 60_000);
  await AdminAccountToken.create({ kind: 'password_reset', tokenHash: hashAccountToken(token), email: admin.email, createdBy: req.admin!.id, expiresAt });
  await AuditLog.create({ adminId: req.admin!.id, action: 'administrators.password_reset.create', target: String(admin._id), requestId: req.requestId });
  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json({ data: { token, expiresAt } });
});

apiRouter.patch('/administrators/:id', requireAdmin, requireSuperAdmin, async (req, res) => {
  const parsed = z.object({ active: z.boolean() }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Choose whether this administrator account should be active.' }, requestId: req.requestId });
  if (String(req.params.id) === req.admin!.id && !parsed.data.active) return res.status(409).json({ error: { code: 'SELF_DISABLE_BLOCKED', message: 'You cannot disable your own administrator account.' }, requestId: req.requestId });
  const target = await Admin.findById(req.params.id);
  if (!target) return res.status(404).json({ error: { code: 'ADMIN_NOT_FOUND', message: 'Administrator was not found.' }, requestId: req.requestId });
  if (target.role === 'super_admin' && target.active && !parsed.data.active && await Admin.countDocuments({ role: 'super_admin', active: true }) <= 1) {
    return res.status(409).json({ error: { code: 'LAST_SUPER_ADMIN', message: 'The last active Super Admin cannot be disabled.' }, requestId: req.requestId });
  }
  const before = target.active;
  target.active = parsed.data.active;
  target.sessionVersion = (target.sessionVersion || 0) + 1;
  await target.save();
  await AuditLog.create({ adminId: req.admin!.id, action: 'administrators.status.update', target: String(target._id), before: { active: before }, after: { active: target.active }, requestId: req.requestId });
  res.json({ data: { active: target.active } });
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
