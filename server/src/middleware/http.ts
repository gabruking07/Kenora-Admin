import type { NextFunction, Request, Response } from 'express';
import { Admin, type AdminRole } from '../database/models/Admin.js';

export interface AdminContext {
  id: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: string[];
  appScopes: string[];
}

declare global {
  namespace Express { interface Request { admin?: AdminContext; requestId: string } }
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.session.adminId) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' }, requestId: req.requestId });
  const admin = await Admin.findById(req.session.adminId).lean();
  if (!admin || !admin.active || req.session.adminSessionVersion !== (admin.sessionVersion ?? 0)) {
    req.session.destroy(() => undefined);
    return res.status(401).json({ error: { code: 'SESSION_INVALID', message: 'Your session has ended.' }, requestId: req.requestId });
  }
  req.admin = { id: String(admin._id), email: admin.email, displayName: admin.displayName, role: admin.role as AdminRole, permissions: admin.permissions, appScopes: admin.appScopes };
  next();
}

export function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.admin?.role !== 'super_admin' && !req.admin?.permissions.includes(permission)) {
      return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'You do not have permission to perform this action.' }, requestId: req.requestId });
    }
    next();
  };
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.admin?.role !== 'super_admin') {
    return res.status(403).json({ error: { code: 'SUPER_ADMIN_REQUIRED', message: 'Only a Super Admin can manage platform configuration.' }, requestId: req.requestId });
  }
  next();
}

export function requireAppScope(applicationId = 'arrows') {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.admin?.role !== 'super_admin' && !req.admin?.appScopes.includes(applicationId)) {
      return res.status(403).json({ error: { code: 'APP_SCOPE_DENIED', message: 'You are not assigned to this application.' }, requestId: req.requestId });
    }
    next();
  };
}

export function originGuard(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (!origin || origin !== process.env.FRONTEND_ORIGIN) return res.status(403).json({ error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not allowed.' }, requestId: req.requestId });
  next();
}
