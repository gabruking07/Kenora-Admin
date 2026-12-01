import { Router } from 'express';
import { z } from 'zod';
import { AuditLog } from '../../database/models/AuditLog.js';
import { requireAdmin, requireSuperAdmin } from '../../middleware/http.js';
import { getPlatformSettingDefinition, listPlatformSettings, removePlatformSetting, savePlatformSetting, type PlatformSettingKey } from './configuration.js';

export const settingsRouter = Router();
settingsRouter.use('/configurations', requireAdmin, requireSuperAdmin);

settingsRouter.get('/configurations', async (_req, res) => {
  res.json({ data: { items: await listPlatformSettings() } });
});

settingsRouter.put('/configurations/:key', async (req, res) => {
  const key = String(req.params.key || '');
  const definition = getPlatformSettingDefinition(key);
  if (!definition) return res.status(404).json({ error: { code: 'SETTING_NOT_SUPPORTED', message: 'This integration setting is not supported.' }, requestId: req.requestId });
  const parsed = z.object({ value: z.string().trim().min(1).max(definition.secret ? 8192 : 2048) }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a value for this setting.' }, requestId: req.requestId });
  const value = parsed.data.value;
  if (key === 'ARROWS_API_URL') {
    const url = z.string().url().safeParse(value);
    if (!url.success || !/^https?:$/.test(new URL(value).protocol)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid HTTP or HTTPS Arrows API URL.' }, requestId: req.requestId });
  }
  if (key === 'ARROWS_SERVICE_SECRET' && value.length < 32) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'The shared service secret must contain at least 32 characters.' }, requestId: req.requestId });
  if (key === 'SMTP_PORT' && (!/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'SMTP port must be a number from 1 to 65535.' }, requestId: req.requestId });
  await savePlatformSetting(key as PlatformSettingKey, value, req.admin!.id);
  await AuditLog.create({ adminId: req.admin!.id, action: 'settings.configuration.update', target: key, after: { configured: true }, requestId: req.requestId });
  res.json({ data: { items: await listPlatformSettings() } });
});

settingsRouter.delete('/configurations/:key', async (req, res) => {
  const key = String(req.params.key || '');
  if (!getPlatformSettingDefinition(key)) return res.status(404).json({ error: { code: 'SETTING_NOT_SUPPORTED', message: 'This integration setting is not supported.' }, requestId: req.requestId });
  await removePlatformSetting(key as PlatformSettingKey, req.admin!.id);
  await AuditLog.create({ adminId: req.admin!.id, action: 'settings.configuration.remove', target: key, after: { configured: false }, requestId: req.requestId });
  res.json({ data: { items: await listPlatformSettings() } });
});
