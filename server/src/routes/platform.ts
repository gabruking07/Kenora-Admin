import { Router } from 'express';
import { z } from 'zod';
import { Application, AuditLog } from '../database/models.js';
import { env } from '../config/env.js';
import { requireAuth, requirePermission } from '../security.js';
import { recordAudit } from '../audit.js';
import { getSetting, integrationConfig, isSettingKey, setSetting, disableSetting, supportedSettings } from '../integrations/settings.js';
import { signedArrowsRequest } from '../integrations/arrows.js';

export const platformRouter = Router();
platformRouter.use(requireAuth);

const categories = ['games', 'productivity', 'utilities', 'finance', 'ai', 'entertainment', 'education', 'other'] as const;
const statuses = ['development', 'testing', 'active', 'maintenance', 'disabled', 'archived'] as const;
const appInput = z.object({
  appId: z.string().trim().regex(/^[a-z0-9-]{2,64}$/), name: z.string().trim().min(2).max(100), slug: z.string().trim().regex(/^[a-z0-9-]{2,64}$/),
  description: z.string().max(1000).default(''), category: z.enum(categories), platforms: z.array(z.enum(['android', 'web', 'windows', 'ios'])).max(8),
  packageName: z.string().max(255).default(''), backendUrl: z.string().max(2048).default(''), status: z.enum(statuses), currentVersion: z.string().max(40).default(''),
  integrationVersion: z.string().max(40).default('1.0.0'), modules: z.array(z.string().max(80)).max(80).default([]),
}).strict();

async function arrowsHealth() {
  const config = await integrationConfig();
  if (!config.configured) return { configured: false, connected: false, billing: false };
  try {
    const response = await fetch(`${config.url}/health`, { signal: AbortSignal.timeout(4_000) });
    const health = await response.json() as { status?: string; billing?: string };
    return { configured: true, connected: response.ok && health.status === 'ok', billing: health.billing === 'configured' };
  } catch { return { configured: true, connected: false, billing: false }; }
}

platformRouter.get('/overview', requirePermission('applications.read'), async (req, res) => {
  const canReadAudit = req.admin!.role === 'super_admin' || req.admin!.permissions.includes('audit_logs.read');
  const [apps, active, development, recentActivity] = await Promise.all([
    Application.countDocuments(), Application.countDocuments({ status: 'active' }), Application.countDocuments({ status: { $in: ['development', 'testing'] } }),
    canReadAudit ? AuditLog.find().sort({ createdAt: -1 }).limit(8).lean() : Promise.resolve([]),
  ]);
  let arrows = { status: 'unconfigured' };
  let playerCount: number | null = null;
  if (req.admin!.appScopes.includes('arrows') && req.admin!.permissions.includes('arrows.overview.read')) {
    const health = await arrowsHealth();
    arrows = { status: health.connected ? 'connected' : health.configured ? 'disconnected' : 'unconfigured' };
    if (health.connected) {
      try {
        const result = await signedArrowsRequest(req, '/overview');
        if (result.status >= 200 && result.status < 300) playerCount = result.payload?.data?.players?.total ?? null;
      } catch { /* The dashboard reports this source as unavailable instead of filling in a placeholder. */ }
    }
  }
  res.json({ data: {
    applications: { total: apps, active, development },
    users: { value: playerCount, availability: playerCount === null ? 'not_collected' : 'connected_source' },
    revenue: { value: null, availability: 'not_configured' }, arrows,
    recentActivity: recentActivity.map((entry) => ({ action: entry.action, target: entry.target, adminId: entry.adminId, createdAt: entry.createdAt, result: entry.result })),
  } });
});

platformRouter.get('/applications', requirePermission('applications.read'), async (_req, res) => {
  const health = await arrowsHealth();
  const records = await Application.find().sort({ name: 1 }).lean();
  const items = records.map((item) => item.appId === 'arrows' ? { ...item, connectionStatus: health.connected ? 'connected' : health.configured ? 'disconnected' : 'unconfigured' } : item);
  res.json({ data: { items, total: items.length } });
});

platformRouter.post('/applications', requirePermission('applications.manage'), async (req, res) => {
  const parsed = appInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Application details are invalid.' } });
  if (parsed.data.appId === 'arrows') return res.status(409).json({ error: { code: 'APP_ID_RESERVED', message: 'Arrows is already registered.' } });
  try {
    const item = await Application.create({ ...parsed.data, connectionStatus: parsed.data.backendUrl ? 'disconnected' : 'unconfigured' });
    await recordAudit(req, 'application.create', item.appId, { applicationId: item.appId });
    res.status(201).json({ data: { item } });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return res.status(409).json({ error: { code: 'APPLICATION_EXISTS', message: 'An application with this ID already exists.' } });
    throw error;
  }
});

platformRouter.patch('/applications/:id', requirePermission('applications.manage'), async (req, res) => {
  const parsed = appInput.omit({ appId: true }).partial().strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Application details are invalid.' } });
  const item = await Application.findOneAndUpdate({ appId: req.params.id }, { $set: parsed.data }, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ error: { code: 'APPLICATION_NOT_FOUND', message: 'Application was not found.' } });
  await recordAudit(req, 'application.update', item.appId, { applicationId: item.appId });
  res.json({ data: { item } });
});

platformRouter.post('/applications/:id/connection-check', requirePermission('applications.manage'), async (req, res) => {
  const item = await Application.findOne({ appId: req.params.id });
  if (!item) return res.status(404).json({ error: { code: 'APPLICATION_NOT_FOUND', message: 'Application was not found.' } });
  let status = 'unconfigured';
  if (item.appId === 'arrows') {
    const result = await arrowsHealth();
    status = result.connected ? 'connected' : result.configured ? 'disconnected' : 'unconfigured';
  }
  item.connectionStatus = status as typeof item.connectionStatus; await item.save();
  await recordAudit(req, 'application.connection_check', item.appId, { applicationId: item.appId });
  res.json({ data: { status } });
});

platformRouter.get('/analytics/summary', async (req, res) => {
  const [registered, active, developing] = await Promise.all([Application.countDocuments(), Application.countDocuments({ status: 'active' }), Application.countDocuments({ status: { $in: ['development', 'testing'] } })]);
  const canReadAudit = req.admin!.role === 'super_admin' || req.admin!.permissions.includes('audit_logs.read');
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  const sevenDaysAgo = new Date(start.getTime() - 6 * 86_400_000);
  if (!canReadAudit) return res.json({ data: { applications: { registered, active, developing }, adminActivity: { available: false, today: null, lastSevenDays: null, daily: [], recent: [] } } });
  const [today, lastSevenDays, groups, recent] = await Promise.all([
    AuditLog.countDocuments({ createdAt: { $gte: start } }), AuditLog.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
    AuditLog.aggregate([{ $match: { createdAt: { $gte: sevenDaysAgo } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } }, count: { $sum: 1 } } }]),
    AuditLog.find().sort({ createdAt: -1 }).limit(10).lean(),
  ]);
  const byDate = new Map(groups.map((row) => [row._id as string, row.count as number]));
  const daily = Array.from({ length: 7 }, (_, index) => { const date = new Date(sevenDaysAgo.getTime() + index * 86_400_000).toISOString().slice(0, 10); return { date, count: byDate.get(date) ?? 0 }; });
  res.json({ data: { applications: { registered, active, developing }, adminActivity: { available: true, today, lastSevenDays, daily, recent } } });
});

platformRouter.get('/audit-logs', requirePermission('audit_logs.read'), async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 100));
  const query: Record<string, unknown> = {};
  if (typeof req.query.cursor === 'string' && req.query.cursor) {
    const cursor = await AuditLog.findById(req.query.cursor).select('createdAt').lean();
    if (cursor) query.$and = [{ $or: [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor._id } }] }];
  }
  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    const text = req.query.q.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const filter = { $or: [{ action: new RegExp(text, 'i') }, { target: new RegExp(text, 'i') }, { adminId: new RegExp(text, 'i') }] };
    query.$and = [...(query.$and as unknown[] ?? []), filter];
  }
  const items = await AuditLog.find(query).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
  res.json({ data: { items, nextCursor: items.length === limit ? String(items.at(-1)!._id) : null } });
});

platformRouter.get('/search', requirePermission('applications.read'), async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (!q) return res.json({ data: { applications: [], audit: [] } });
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(escaped, 'i');
  const applications = await Application.find({ $or: [{ appId: expression }, { name: expression }, { slug: expression }, { description: expression }, { category: expression }, { status: expression }] }).limit(20).lean();
  const audit = req.admin!.role === 'super_admin' || req.admin!.permissions.includes('audit_logs.read') ? await AuditLog.find({ $or: [{ action: expression }, { target: expression }] }).sort({ createdAt: -1 }).limit(20).lean() : [];
  res.json({ data: { applications, audit } });
});

platformRouter.get('/system/status', async (req, res) => {
  const health = await arrowsHealth();
  let billing = 'unconfigured';
  if (health.connected) billing = health.billing ? 'configured' : 'unconfigured';
  res.json({ data: { database: 'connected', arrows: health.connected ? 'configured' : health.configured ? 'disconnected' : 'unconfigured', email: 'unconfigured', mfa: req.admin!.mfaEnabled ? 'configured' : 'unconfigured', billing } });
});

platformRouter.get('/system/configurations', async (req, res) => {
  if (req.admin!.role !== 'super_admin') return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'Only Super Admins can manage integration settings.' } });
  const items = await Promise.all(Object.entries(supportedSettings).map(async ([key, spec]) => {
    const value = await getSetting(key as keyof typeof supportedSettings);
    return { key, ...spec, configured: value.configured, source: value.source, ...(spec.secret ? {} : { value: value.value }) };
  }));
  res.json({ data: { items } });
});

platformRouter.put('/system/configurations/:key', async (req, res) => {
  if (req.admin!.role !== 'super_admin') return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'Only Super Admins can manage integration settings.' } });
  const key = req.params.key;
  if (!isSettingKey(key)) return res.status(404).json({ error: { code: 'SETTING_NOT_FOUND', message: 'This setting is not editable from the dashboard.' } });
  const parsed = z.object({ value: z.string().trim().min(1).max(key.includes('SECRET') || key.includes('PASSWORD') ? 4096 : 2048) }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid setting value.' } });
  if (key === 'ARROWS_API_URL') {
    try { const url = new URL(parsed.data.value); if (!['https:', 'http:'].includes(url.protocol) || (env.NODE_ENV === 'production' && url.protocol !== 'https:') || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error(); }
    catch { return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter an API origin such as https://arrows-api.example.com.' } }); }
  }
  if (key === 'ARROWS_SERVICE_SECRET' && parsed.data.value.length < 32) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'The Arrows service secret must be at least 32 characters.' } });
  if (key === 'ARROWS_SERVICE_KEY_ID' && !/^[A-Za-z0-9_-]{1,80}$/.test(parsed.data.value)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'The Arrows service key ID is invalid.' } });
  if (key === 'SMTP_PORT' && !/^\d{1,5}$/.test(parsed.data.value)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'SMTP port must be a number.' } });
  await setSetting(key, parsed.data.value, req.admin!.id);
  await recordAudit(req, 'system.setting.update', key);
  res.json({ data: { saved: true } });
});

platformRouter.delete('/system/configurations/:key', async (req, res) => {
  if (req.admin!.role !== 'super_admin') return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'Only Super Admins can manage integration settings.' } });
  const key = req.params.key;
  if (!isSettingKey(key)) return res.status(404).json({ error: { code: 'SETTING_NOT_FOUND', message: 'This setting is not editable from the dashboard.' } });
  await disableSetting(key, req.admin!.id);
  await recordAudit(req, 'system.setting.remove', key);
  res.json({ data: { removed: true } });
});

export async function seedApplications() {
  await Application.findOneAndUpdate({ appId: 'arrows' }, { $setOnInsert: {
    appId: 'arrows', name: 'Arrows Logic Escape', slug: 'arrows', description: 'Directional escape puzzle game.', category: 'games', platforms: ['android', 'web'],
    packageName: 'com.arrows.puzzle', backendUrl: '', status: 'active', connectionStatus: 'unconfigured', currentVersion: '', integrationVersion: '1.0.0', modules: [],
  } }, { upsert: true, new: true, setDefaultsOnInsert: true });
}

export { arrowsHealth };
