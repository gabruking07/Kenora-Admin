import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { env } from './config/env.js';
import { Admin, AdminSession } from './database/models.js';

export const hashToken = (value: string) => createHash('sha256').update(value).digest('hex');
export const hashSessionToken = (value: string) => createHmac('sha256', env.SESSION_SECRET).update(value).digest('hex');
const encryptionKey = () => createHash('sha256').update(env.ENCRYPTION_KEY).digest();

export function encryptValue(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${ciphertext.toString('base64url')}`;
}

export function decryptValue(value: string): string {
  const [version, ivText, tagText, encryptedText] = value.split(':');
  if (version !== 'v1' || !ivText || !tagText || !encryptedText) throw new Error('Encrypted setting has an unsupported format.');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedText, 'base64url')), decipher.final()]).toString('utf8');
}

const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function randomBase32(size = 20): string {
  const input = randomBytes(size);
  let bits = 0; let value = 0; let output = '';
  for (const byte of input) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { output += base32Alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) output += base32Alphabet[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(value: string): Buffer {
  let bits = 0; let buffer = 0; const bytes: number[] = [];
  for (const character of value.toUpperCase().replace(/=+$/g, '').replace(/\s/g, '')) {
    const index = base32Alphabet.indexOf(character);
    if (index < 0) throw new Error('Invalid MFA secret.');
    buffer = (buffer << 5) | index; bits += 5;
    if (bits >= 8) { bytes.push((buffer >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}

export function verifyTotp(secret: string, code: string, now = Date.now()): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const key = decodeBase32(secret);
  const counter = Math.floor(now / 30_000);
  for (let drift = -1; drift <= 1; drift += 1) {
    const message = Buffer.alloc(8); message.writeBigUInt64BE(BigInt(counter + drift));
    const digest = createHmac('sha1', key).update(message).digest();
    const offset = digest[digest.length - 1]! & 15;
    const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
    const expected = String(number).padStart(6, '0');
    const supplied = Buffer.from(code); const candidate = Buffer.from(expected);
    if (supplied.length === candidate.length && timingSafeEqual(supplied, candidate)) return true;
  }
  return false;
}

export interface SafeAdmin {
  id: string;
  _id: string;
  email: string;
  displayName: string;
  role: string;
  permissions: string[];
  appScopes: string[];
  mfaEnabled: boolean;
  active: boolean;
  lastLoginAt?: Date;
  createdAt: Date;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      admin?: SafeAdmin;
      adminSession?: { id: string; pendingMfa: boolean };
    }
  }
}

export function serializeAdmin(admin: any): SafeAdmin {
  return {
    id: String(admin._id), _id: String(admin._id), email: admin.email,
    displayName: admin.displayName, role: admin.role, permissions: admin.permissions ?? [],
    appScopes: admin.appScopes ?? [], mfaEnabled: Boolean(admin.mfaEnabled), active: Boolean(admin.active),
    lastLoginAt: admin.lastLoginAt, createdAt: admin.createdAt,
  };
}

const cookieName = () => env.NODE_ENV === 'production' ? '__Host-kt_admin' : 'kt_admin';
export function readSessionToken(req: Request): string {
  const raw = req.headers.cookie ?? '';
  const prefix = `${cookieName()}=`;
  const item = raw.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix));
  if (!item) return '';
  try { return decodeURIComponent(item.slice(prefix.length)); } catch { return ''; }
}

export function setSessionCookie(res: Response, token: string, expiresAt: Date) {
  const secure = env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${cookieName()}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Expires=${expiresAt.toUTCString()}${secure}`);
}

export function clearSessionCookie(res: Response) {
  const secure = env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${cookieName()}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}

export async function loadAdminSession(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = readSessionToken(req);
    if (token) {
      const session = await AdminSession.findOne({ tokenHash: hashSessionToken(token), expiresAt: { $gt: new Date() } }).lean();
      if (session) {
        const admin = await Admin.findById(session.adminId).lean();
        if (admin?.active) {
          req.admin = serializeAdmin(admin);
          req.adminSession = { id: String(session._id), pendingMfa: session.pendingMfa };
        }
      }
    }
    next();
  } catch (error) { next(error); }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.admin || !req.adminSession) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } });
  if (req.adminSession.pendingMfa) return res.status(403).json({ error: { code: 'MFA_REQUIRED', message: 'Complete multi-factor verification to continue.' } });
  next();
}

export function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.admin || req.adminSession?.pendingMfa) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } });
    if (req.admin.role !== 'super_admin' && !req.admin.permissions.includes(permission)) return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'Your administrator role cannot perform this action.' } });
    next();
  };
}

export async function createSession(adminId: string, pendingMfa: boolean) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 60 * 60_000);
  const session = await AdminSession.create({ tokenHash: hashSessionToken(token), adminId, pendingMfa, expiresAt });
  return { token, expiresAt, sessionId: String(session._id) };
}
