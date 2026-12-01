import { Router } from 'express';
import { z } from 'zod';
import { Application } from '../../database/models/Application.js';
import { AuditLog } from '../../database/models/AuditLog.js';
import { requireAdmin, requireAppScope, requirePermission } from '../../middleware/http.js';
import { getPlatformSetting } from '../settings/configuration.js';

export const applicationsRouter = Router();
const urlOrEmpty = z.string().refine((v) => !v || (v.startsWith('https://') && !v.includes('@')), 'Use a public HTTPS URL.').max(500);
const appSchema = z.object({
  appId: z.string().regex(/^[a-z0-9-]{2,64}$/), name: z.string().trim().min(2).max(100), slug: z.string().regex(/^[a-z0-9-]{2,64}$/),
  description: z.string().max(1000).default(''), category: z.enum(['games','productivity','utilities','finance','ai','entertainment','education','other']),
  platforms: z.array(z.enum(['android','web','windows'])).max(3).default([]), packageName: z.string().max(255).default(''),
  playStoreUrl: urlOrEmpty.default(''), websiteUrl: urlOrEmpty.default(''), backendUrl: urlOrEmpty.default(''), healthPath: z.string().startsWith('/').max(200).default('/health'),
  integrationVersion: z.string().max(50).default(''), currentVersion: z.string().max(50).default(''), assignedAdminIds: z.array(z.string()).default([]), modules: z.array(z.string().max(80)).default([]),
  status: z.enum(['development','testing','active','maintenance','disabled','archived']).default('development'),
}).strict();

applicationsRouter.get('/', requireAdmin, requirePermission('applications.read'), async (req, res) => {
  const items = await Application.find().sort({ updatedAt: -1 }).lean();
  res.json({ data: { items, total: items.length } });
});

applicationsRouter.post('/', requireAdmin, requirePermission('applications.manage'), async (req, res) => {
  const parsed = appSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues.map((i) => i.message).join(' ') }, requestId: req.requestId });
  const item = await Application.create({ ...parsed.data, connectionStatus: parsed.data.backendUrl ? 'unverified' : 'unconfigured' });
  await AuditLog.create({ adminId: req.admin!.id, applicationId: item.appId, action: 'applications.create', target: item.appId, after: { name: item.name, status: item.status }, requestId: req.requestId });
  res.status(201).json({ data: { item } });
});

applicationsRouter.patch('/:appId', requireAdmin, requirePermission('applications.manage'), async (req, res) => {
  const parsed = appSchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues.map((i) => i.message).join(' ') }, requestId: req.requestId });
  const before = await Application.findOne({ appId: req.params.appId });
  if (!before) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Application was not found.' }, requestId: req.requestId });
  const item = await Application.findOneAndUpdate({ appId: req.params.appId }, { $set: parsed.data, ...(parsed.data.backendUrl !== undefined ? { $set: { ...parsed.data, connectionStatus: parsed.data.backendUrl ? 'unverified' : 'unconfigured' } } : {}) }, { new: true, runValidators: true });
  await AuditLog.create({ adminId: req.admin!.id, applicationId: req.params.appId, action: 'applications.update', target: req.params.appId, before: { name: before.name, status: before.status }, after: { name: item?.name, status: item?.status }, requestId: req.requestId });
  res.json({ data: { item } });
});

applicationsRouter.post('/:appId/connection-check', requireAdmin, requirePermission('applications.manage'), requireAppScope('arrows'), async (req, res) => {
  const app = await Application.findOne({ appId: req.params.appId });
  if (!app) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Application was not found.' }, requestId: req.requestId });
  if (app.appId !== 'arrows') return res.status(409).json({ error: { code: 'VERIFICATION_UNAVAILABLE', message: 'Only the Arrows signed integration has a health adapter. This endpoint is not fetched from user supplied URLs.' }, requestId: req.requestId });
  const [apiUrl, serviceSecret] = await Promise.all([getPlatformSetting('ARROWS_API_URL'), getPlatformSetting('ARROWS_SERVICE_SECRET')]);
  const configured = Boolean(apiUrl && serviceSecret);
  if (!configured) {
    app.connectionStatus = 'unconfigured';
    await app.save();
    return res.json({ data: { status: 'unconfigured', checkedAt: new Date().toISOString() } });
  }
  try {
    const { callArrowsAdmin } = await import('../../integrations/arrows/client.js');
    const result = await callArrowsAdmin<{ data?: unknown }>({ method: 'GET', path: 'overview', permission: 'arrows.overview.read', adminId: req.admin!.id });
    app.connectionStatus = 'connected';
    await app.save();
    return res.json({ data: { status: 'connected', checkedAt: new Date().toISOString(), health: result } });
  } catch {
    app.connectionStatus = 'disconnected';
    await app.save();
    return res.json({ data: { status: 'disconnected', checkedAt: new Date().toISOString() } });
  }
});
