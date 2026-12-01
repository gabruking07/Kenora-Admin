import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: process.env.ADMIN_ENV_FILE || '../secret/admin.env' });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5173'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  ENCRYPTION_KEY: z.string().min(32, 'ENCRYPTION_KEY must be at least 32 characters'),
  ARROWS_API_URL: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().url().optional()),
  ARROWS_SERVICE_SECRET: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().min(32).optional()),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24).default(8),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid central API environment: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
}

export const env = parsed.data;
