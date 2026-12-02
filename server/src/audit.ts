import type { Request } from 'express';
import { AuditLog } from './database/models.js';

export async function recordAudit(req: Request, action: string, target: string, values: { applicationId?: string; reason?: string; result?: 'success' | 'failure'; adminId?: string } = {}) {
  await AuditLog.create({
    adminId: values.adminId ?? req.admin?.id ?? 'system', action, target,
    applicationId: values.applicationId ?? '', reason: values.reason ?? '',
    result: values.result ?? 'success', requestId: req.requestId,
  });
}
