import { Router } from 'express';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import argon2 from 'argon2';
import { authenticator } from 'otplib';
import { z } from 'zod';
import { Admin } from '../../database/models/Admin.js';
import { AdminAccountToken } from '../../database/models/AdminAccountToken.js';
import { AuditLog } from '../../database/models/AuditLog.js';
import { env } from '../../config/env.js';
import { decryptSecret, encryptSecret } from '../../security/crypto.js';
import { requireAdmin } from '../../middleware/http.js';

export const authRouter = Router();
const credentials = z.object({ email: z.string().email().max(255), password: z.string().min(1).max(256) });
const otpSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
const tokenPasswordSchema = z.object({ token: z.string().min(32).max(256), password: z.string().min(16).max(256) }).strict();

function hashAccountToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function publicAdmin(admin: { _id: unknown; email: string; displayName: string; role: string; permissions: string[]; appScopes: string[]; mfaEnabled: boolean; lastLoginAt?: Date | null }) {
  return { id: String(admin._id), email: admin.email, displayName: admin.displayName, role: admin.role, permissions: admin.permissions, appScopes: admin.appScopes, mfaEnabled: admin.mfaEnabled, lastLoginAt: admin.lastLoginAt ?? null };
}

function regenerateSession(req: Request) {
  return new Promise<void>((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
}

authRouter.post('/login', async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid email and password.' }, requestId: req.requestId });
  const email = parsed.data.email.toLowerCase();
  const admin = await Admin.findOne({ email }).select('+passwordHash +mfaSecret');
  const now = new Date();
  if (!admin || !admin.active || (admin.lockedUntil && admin.lockedUntil > now)) {
    return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' }, requestId: req.requestId });
  }
  const valid = await argon2.verify(admin.passwordHash, parsed.data.password).catch(() => false);
  if (!valid) {
    admin.failedLogins += 1;
    if (admin.failedLogins >= 8) admin.lockedUntil = new Date(Date.now() + 15 * 60_000);
    await admin.save();
    return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' }, requestId: req.requestId });
  }
  admin.failedLogins = 0;
  admin.lockedUntil = null;
  await admin.save();
  await regenerateSession(req);
  if (admin.mfaEnabled) {
    req.session.mfaAdminId = String(admin._id);
    req.session.mfaAdminSessionVersion = admin.sessionVersion ?? 0;
    req.session.mfaExpiresAt = Date.now() + 2 * 60_000;
    return res.json({ data: { mfaRequired: true } });
  }
  req.session.adminId = String(admin._id);
  req.session.adminSessionVersion = admin.sessionVersion ?? 0;
  admin.lastLoginAt = now;
  await admin.save();
  await AuditLog.create({ adminId: String(admin._id), action: 'auth.login', target: String(admin._id), requestId: req.requestId });
  return res.json({ data: { mfaRequired: false, admin: publicAdmin(admin) } });
});

authRouter.post('/mfa/verify', async (req, res) => {
  const parsed = otpSchema.safeParse(req.body);
  const adminId = req.session.mfaAdminId;
  if (!parsed.success || !adminId || req.session.mfaAdminSessionVersion === undefined || !req.session.mfaExpiresAt || req.session.mfaExpiresAt < Date.now()) {
    return res.status(401).json({ error: { code: 'MFA_CHALLENGE_EXPIRED', message: 'Sign in again to restart verification.' }, requestId: req.requestId });
  }
  const admin = await Admin.findById(adminId).select('+mfaSecret');
  if (!admin?.active || (admin.sessionVersion ?? 0) !== req.session.mfaAdminSessionVersion || !admin.mfaSecret || !authenticator.check(parsed.data.code, decryptSecret(admin.mfaSecret))) {
    return res.status(401).json({ error: { code: 'MFA_INVALID', message: 'Verification code is invalid.' }, requestId: req.requestId });
  }
  delete req.session.mfaAdminId;
  delete req.session.mfaAdminSessionVersion;
  delete req.session.mfaExpiresAt;
  req.session.adminId = String(admin._id);
  req.session.adminSessionVersion = admin.sessionVersion ?? 0;
  admin.lastLoginAt = new Date();
  await admin.save();
  await AuditLog.create({ adminId: String(admin._id), action: 'auth.login.mfa', target: String(admin._id), requestId: req.requestId });
  res.json({ data: { admin: publicAdmin(admin) } });
});

authRouter.post('/logout', requireAdmin, async (req, res) => {
  const adminId = req.session.adminId!;
  await AuditLog.create({ adminId, action: 'auth.logout', target: adminId, requestId: req.requestId });
  req.session.destroy((error) => error ? res.status(500).json({ error: { code: 'LOGOUT_FAILED', message: 'Unable to close this session.' }, requestId: req.requestId }) : res.clearCookie('kt_admin.sid', { httpOnly: true, sameSite: 'strict', secure: env.NODE_ENV === 'production', path: '/' }).json({ data: { signedOut: true } }));
});

authRouter.get('/me', requireAdmin, async (req, res) => {
  const admin = await Admin.findById(req.admin!.id).lean();
  res.json({ data: { admin: admin ? publicAdmin(admin) : null } });
});

authRouter.post('/mfa/setup', requireAdmin, async (req, res) => {
  const secret = authenticator.generateSecret();
  const admin = await Admin.findById(req.admin!.id).select('+pendingMfaSecret');
  if (!admin) return res.status(404).end();
  admin.pendingMfaSecret = encryptSecret(secret);
  await admin.save();
  const otpauthUrl = authenticator.keyuri(admin.email, 'KenoraTech Admin', secret);
  res.json({ data: { secret, otpauthUrl } });
});

authRouter.post('/mfa/enable', requireAdmin, async (req, res) => {
  const parsed = otpSchema.safeParse(req.body);
  const admin = await Admin.findById(req.admin!.id).select('+pendingMfaSecret +mfaSecret');
  if (!parsed.success || !admin?.pendingMfaSecret || !authenticator.check(parsed.data.code, decryptSecret(admin.pendingMfaSecret))) {
    return res.status(400).json({ error: { code: 'MFA_INVALID', message: 'Enter a current code from your authenticator app.' }, requestId: req.requestId });
  }
  admin.mfaSecret = admin.pendingMfaSecret;
  admin.pendingMfaSecret = undefined;
  admin.mfaEnabled = true;
  await admin.save();
  await AuditLog.create({ adminId: req.admin!.id, action: 'security.mfa.enabled', target: req.admin!.id, requestId: req.requestId });
  res.json({ data: { enabled: true } });
});

authRouter.post('/invitation/accept', async (req, res) => {
  const parsed = tokenPasswordSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Use a valid invitation link and a password of at least 16 characters.' }, requestId: req.requestId });
  const now = new Date();
  const invitation = await AdminAccountToken.findOneAndUpdate(
    { kind: 'invitation', tokenHash: hashAccountToken(parsed.data.token), usedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } }, { new: true },
  );
  if (!invitation?.role || !invitation.displayName) return res.status(400).json({ error: { code: 'INVITATION_INVALID', message: 'This invitation is invalid, expired, or has already been used.' }, requestId: req.requestId });
  const admin = await Admin.create({
    email: invitation.email,
    displayName: invitation.displayName,
    passwordHash: await argon2.hash(parsed.data.password, { type: argon2.argon2id }),
    role: invitation.role,
    permissions: invitation.permissions,
    appScopes: invitation.appScopes,
    mfaEnabled: false,
  });
  await AuditLog.create({ adminId: String(admin._id), action: 'administrators.invitation.accept', target: invitation.email, requestId: req.requestId });
  res.status(201).json({ data: { accepted: true } });
});

authRouter.post('/password-reset/complete', async (req, res) => {
  const parsed = tokenPasswordSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Use a valid reset link and a password of at least 16 characters.' }, requestId: req.requestId });
  const now = new Date();
  const reset = await AdminAccountToken.findOneAndUpdate(
    { kind: 'password_reset', tokenHash: hashAccountToken(parsed.data.token), usedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } }, { new: true },
  );
  if (!reset) return res.status(400).json({ error: { code: 'RESET_INVALID', message: 'This reset link is invalid, expired, or has already been used.' }, requestId: req.requestId });
  const admin = await Admin.findOne({ email: reset.email, active: true }).select('+passwordHash');
  if (!admin) return res.status(400).json({ error: { code: 'RESET_INVALID', message: 'This reset link is invalid, expired, or has already been used.' }, requestId: req.requestId });
  admin.passwordHash = await argon2.hash(parsed.data.password, { type: argon2.argon2id });
  admin.sessionVersion = (admin.sessionVersion || 0) + 1;
  await admin.save();
  await AuditLog.create({ adminId: String(admin._id), action: 'auth.password.reset', target: String(admin._id), requestId: req.requestId });
  res.json({ data: { reset: true } });
});
