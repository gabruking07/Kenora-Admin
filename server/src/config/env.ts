import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const defaultEnvFile = fileURLToPath(new URL('../../../secret/admin.env', import.meta.url));
dotenv.config({ path: process.env.ADMIN_ENV_FILE ? resolve(process.env.ADMIN_ENV_FILE) : defaultEnvFile });

const parsed = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5173'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  ENCRYPTION_KEY: z.string().min(32, 'ENCRYPTION_KEY must be at least 32 characters'),
  ARROWS_API_URL: z.string().trim().default(''),
  ARROWS_SERVICE_SECRET: z.string().trim().default('').refine((value) => !value || value.length >= 32, 'ARROWS_SERVICE_SECRET must be at least 32 characters when set'),
  ARROWS_SERVICE_KEY_ID: z.string().trim().regex(/^[A-Za-z0-9_-]{1,80}$/).default('legacy'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24).default(8),
  BOOTSTRAP_ADMIN_EMAIL: z.string().trim().email().optional(),
  BOOTSTRAP_ADMIN_NAME: z.string().trim().min(2).max(100).optional(),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().min(16).max(256).optional(),
}).safeParse(process.env);

if (!parsed.success) {
  throw new Error(`Invalid Admin API environment: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
}

export const env = parsed.data;
if (env.NODE_ENV === 'production' && env.ARROWS_API_URL) {
  let secure = false;
  try { secure = new URL(env.ARROWS_API_URL).protocol === 'https:'; } catch { /* The API URL is unconfigured until it is a valid origin. */ }
  if (!secure) throw new Error('ARROWS_API_URL must use HTTPS in production.');
}
