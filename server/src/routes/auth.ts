import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import { AccountToken, Admin, AdminSession } from '../database/models.js';
import { recordAudit } from '../audit.js';
import { createSession, decryptValue, encryptValue, hashSessionToken, hashToken, loadAdminSession, randomBase32, readSessionToken, requireAuth, setSessionCookie, clearSessionCookie, verifyTotp } from '../security.js';

export const authRouter = Router();
authRouter.use(loadAdminSession);

const rolePermissions: Record<string, string[]> = {
  application_admin: ['applications.read', 'applications.manage', 'analytics.read', 'audit_logs.read', 'arrows.overview.read', 'arrows.players.read', 'arrows.players.suspend', 'arrows.coins.read', 'arrows.coins.manage', 'arrows.cosmetics.read', 'arrows.cosmetics.manage', 'arrows.redeem_codes.read', 'arrows.redeem_codes.create', 'arrows.config.read', 'arrows.config.manage', 'arrows.purchases.read'],
  game_manager: ['applications.read', 'analytics.read', 'audit_logs.read', 'arrows.overview.read', 'arrows.players.read', 'arrows.players.suspend', 'arrows.coins.read', 'arrows.coins.manage', 'arrows.cosmetics.read', 'arrows.cosmetics.manage', 'arrows.redeem_codes.read', 'arrows.redeem_codes.create', 'arrows.config.read', 'arrows.config.manage', 'arrows.purchases.read'],
  developer: ['applications.read', 'applications.manage', 'analytics.read', 'audit_logs.read', 'arrows.overview.read', 'arrows.config.read'],
  finance_manager: ['applications.read', 'analytics.read', 'audit_logs.read', 'arrows.overview.read', 'arrows.coins.read', 'arrows.purchases.read'],
  support_manager: ['applications.read', 'audit_logs.read', 'arrows.overview.read', 'arrows.players.read', 'arrows.players.suspend'],
  content_manager: ['applications.read', 'audit_logs.read', 'arrows.overview.read', 'arrows.cosmetics.read', 'arrows.cosmetics.manage', 'arrows.redeem_codes.read', 'arrows.redeem_codes.create', 'arrows.config.read', 'arrows.config.manage'],
  read_only: ['applications.read', 'analytics.read', 'audit_logs.read', 'arrows.overview.read', 'arrows.players.read', 'arrows.coins.read', 'arrows.cosmetics.read', 'arrows.redeem_codes.read', 'arrows.config.read', 'arrows.purchases.read'],
};

export function permissionsFor(role: string, appScopes: string[]) {
  if (role === 'super_admin') return ['applications.read', 'applications.manage', 'analytics.read', 'audit_logs.read', 'system.read', 'system.manage', ...rolePermissions.application_admin];
  const arrows = new Set(rolePermissions[role] ?? []);
  if (!appScopes.includes('arrows')) for (const permission of [...arrows]) if (permission.startsWith('arrows.')) arrows.delete(permission);
  return [...arrows];
}

const passwordSchema = z.string().min(16).max(256);
const loginSchema = z.object({ email: z.string().trim().email().max(255), password: z.string().min(1).max(256) }).strict();

authRouter.post('/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid email and password.' } });
  const email = parsed.data.email.toLowerCase();
  const admin = await Admin.findOne({ email }).select('+passwordHash +mfaSecretEncrypted').lean();
  if (!admin || !admin.active || !(await argon2.verify(admin.passwordHash, parsed.data.password).catch(() => false))) {
    await recordAudit(req, 'auth.login', email, { result: 'failure', adminId: admin ? String(admin._id) : 'unknown' });
    return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } });
  }
  const pendingMfa = Boolean(admin.mfaEnabled);
  const session = await createSession(String(admin._id), pendingMfa);
  setSessionCookie(res, session.token, session.expiresAt);
  if (!pendingMfa) {
    await Admin.updateOne({ _id: admin._id }, { $set: { lastLoginAt: new Date() } });
    await recordAudit(req, 'auth.login', email, { adminId: String(admin._id) });
  }
  res.json({ data: { mfaRequired: pendingMfa } });
});

authRouter.get('/auth/me', requireAuth, (req, res) => res.json({ data: { admin: req.admin } }));

authRouter.post('/auth/logout', async (req, res) => {
  const token = readSessionToken(req);
  if (token) await AdminSession.deleteOne({ tokenHash: hashSessionToken(token) });
  if (req.admin) await recordAudit(req, 'auth.logout', req.admin.email);
  clearSessionCookie(res);
  res.json({ data: { signedOut: true } });
});

authRouter.post('/auth/mfa/verify', async (req, res) => {
  if (!req.admin || !req.adminSession?.pendingMfa) return res.status(401).json({ error: { code: 'MFA_SESSION_REQUIRED', message: 'Sign in with your password first.' } });
  const parsed = z.object({ code: z.string().regex(/^\d{6}$/) }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a six digit code.' } });
  const admin = await Admin.findById(req.admin.id).select('+mfaSecretEncrypted');
  if (!admin?.mfaSecretEncrypted || !verifyTotp(decryptValue(admin.mfaSecretEncrypted), parsed.data.code)) {
    await recordAudit(req, 'auth.mfa.verify', req.admin.email, { result: 'failure' });
    return res.status(401).json({ error: { code: 'MFA_INVALID', message: 'The authenticator code is invalid or expired.' } });
  }
  await AdminSession.updateOne({ _id: req.adminSession.id }, { $set: { pendingMfa: false } });
  admin.lastLoginAt = new Date(); await admin.save();
  await recordAudit(req, 'auth.login', admin.email);
  res.json({ data: { verified: true } });
});

authRouter.post('/auth/mfa/setup', requireAuth, async (req, res) => {
  if (req.admin!.mfaEnabled) return res.status(409).json({ error: { code: 'MFA_ALREADY_ENABLED', message: 'Multi-factor authentication is already enabled.' } });
  const secret = randomBase32();
  await Admin.updateOne({ _id: req.admin!.id }, { $set: { mfaPendingSecretEncrypted: encryptValue(secret) } });
  const label = encodeURIComponent(`KenoraTech Admin:${req.admin!.email}`);
  const issuer = encodeURIComponent('KenoraTech Admin');
  res.json({ data: { secret, otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30` } });
});

authRouter.post('/auth/mfa/enable', requireAuth, async (req, res) => {
  const parsed = z.object({ code: z.string().regex(/^\d{6}$/) }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a six digit code.' } });
  const admin = await Admin.findById(req.admin!.id).select('+mfaPendingSecretEncrypted');
  if (!admin?.mfaPendingSecretEncrypted || !verifyTotp(decryptValue(admin.mfaPendingSecretEncrypted), parsed.data.code)) {
    return res.status(400).json({ error: { code: 'MFA_INVALID', message: 'The authenticator code is invalid or expired.' } });
  }
  admin.mfaSecretEncrypted = admin.mfaPendingSecretEncrypted;
  admin.mfaPendingSecretEncrypted = '';
  admin.mfaEnabled = true;
  await admin.save();
  await recordAudit(req, 'auth.mfa.enabled', admin.email);
  res.json({ data: { enabled: true } });
});

const roleSchema = z.enum(['application_admin', 'game_manager', 'developer', 'finance_manager', 'support_manager', 'content_manager', 'read_only']);
authRouter.get('/administrators', requireAuth, async (req, res) => {
  const [items, total] = await Promise.all([Admin.find().select('-passwordHash -mfaSecretEncrypted -mfaPendingSecretEncrypted').sort({ createdAt: -1 }).lean(), Admin.countDocuments()]);
  res.json({ data: { items: items.map((item) => ({ ...item, _id: String(item._id) })), total } });
});

authRouter.post('/administrators/invitations', requireAuth, async (req, res) => {
  if (req.admin!.role !== 'super_admin') return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'Only Super Admins can invite administrators.' } });
  const parsed = z.object({ email: z.string().trim().email().max(255), displayName: z.string().trim().min(2).max(100), role: roleSchema, appScopes: z.array(z.string().regex(/^[a-z0-9-]{2,64}$/)).max(20) }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Provide a valid name, email, role, and application scope.' } });
  const email = parsed.data.email.toLowerCase();
  if (await Admin.exists({ email })) return res.status(409).json({ error: { code: 'ADMIN_EXISTS', message: 'An administrator with this email already exists.' } });
  const passwordHash = await argon2.hash(randomBytes(48).toString('base64url'));
  const appScopes = [...new Set(parsed.data.appScopes)];
  const admin = await Admin.create({ email, displayName: parsed.data.displayName, role: parsed.data.role, appScopes, permissions: permissionsFor(parsed.data.role, appScopes), active: false, passwordHash });
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 48 * 60 * 60_000);
  await AccountToken.create({ tokenHash: hashToken(token), kind: 'invitation', adminId: admin._id, expiresAt });
  await recordAudit(req, 'admin.invitation.create', email);
  res.status(201).json({ data: { token, expiresAt: expiresAt.toISOString() } });
});

authRouter.post('/administrators/:id/password-reset', requireAuth, async (req, res) => {
  if (req.admin!.role !== 'super_admin') return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'Only Super Admins can issue password reset links.' } });
  const admin = await Admin.findById(req.params.id);
  if (!admin?.active) return res.status(404).json({ error: { code: 'ADMIN_NOT_FOUND', message: 'Administrator was not found.' } });
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 30 * 60_000);
  await AccountToken.create({ tokenHash: hashToken(token), kind: 'password_reset', adminId: admin._id, expiresAt });
  await recordAudit(req, 'admin.password_reset.issue', admin.email);
  res.status(201).json({ data: { token, expiresAt: expiresAt.toISOString() } });
});

authRouter.patch('/administrators/:id', requireAuth, async (req, res) => {
  if (req.admin!.role !== 'super_admin') return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'Only Super Admins can change administrator status.' } });
  const parsed = z.object({ active: z.boolean() }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Provide an account status.' } });
  if (String(req.params.id) === req.admin!.id && !parsed.data.active) return res.status(409).json({ error: { code: 'CANNOT_DISABLE_SELF', message: 'You cannot disable your own account.' } });
  const target = await Admin.findById(req.params.id);
  if (!target) return res.status(404).json({ error: { code: 'ADMIN_NOT_FOUND', message: 'Administrator was not found.' } });
  if (!parsed.data.active && target.role === 'super_admin' && await Admin.countDocuments({ role: 'super_admin', active: true }) <= 1) return res.status(409).json({ error: { code: 'LAST_SUPER_ADMIN', message: 'The last active Super Admin cannot be disabled.' } });
  target.active = parsed.data.active; await target.save();
  if (!target.active) await AdminSession.deleteMany({ adminId: target._id });
  await recordAudit(req, `admin.account.${target.active ? 'enable' : 'disable'}`, target.email);
  res.json({ data: { id: String(target._id), active: target.active } });
});

async function completeAccountToken(req: any, res: any, kind: 'invitation' | 'password_reset') {
  const parsed = z.object({ token: z.string().min(32).max(128), password: passwordSchema }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Use the one-time link and a password with at least 16 characters.' } });
  const tokenRecord = await AccountToken.findOneAndUpdate({ tokenHash: hashToken(parsed.data.token), kind, usedAt: null, expiresAt: { $gt: new Date() } }, { $set: { usedAt: new Date() } }, { new: true });
  if (!tokenRecord) return res.status(400).json({ error: { code: 'ACCOUNT_TOKEN_INVALID', message: 'This link is invalid, expired, or already used.' } });
  const admin = await Admin.findById(tokenRecord.adminId);
  if (!admin || (kind === 'password_reset' && !admin.active)) return res.status(400).json({ error: { code: 'ACCOUNT_TOKEN_INVALID', message: 'This link is invalid, expired, or already used.' } });
  admin.passwordHash = await argon2.hash(parsed.data.password);
  if (kind === 'invitation') admin.active = true;
  await admin.save();
  await AdminSession.deleteMany({ adminId: admin._id });
  await AccountToken.updateMany({ adminId: admin._id, usedAt: null }, { $set: { usedAt: new Date() } });
  res.json({ data: { updated: true } });
}

authRouter.post('/auth/invitation/accept', (req, res) => completeAccountToken(req, res, 'invitation'));
authRouter.post('/auth/password-reset/complete', (req, res) => completeAccountToken(req, res, 'password_reset'));
