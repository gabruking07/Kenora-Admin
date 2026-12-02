import mongoose from 'mongoose';
import argon2 from 'argon2';
import { env } from '../config/env.js';
import { Admin } from '../database/models.js';
import { permissionsFor } from '../routes/auth.js';

if (!env.BOOTSTRAP_ADMIN_EMAIL || !env.BOOTSTRAP_ADMIN_NAME || !env.BOOTSTRAP_ADMIN_PASSWORD) {
  throw new Error('Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME, and BOOTSTRAP_ADMIN_PASSWORD for this one-time command.');
}
if (env.BOOTSTRAP_ADMIN_PASSWORD.startsWith('replace-with-')) throw new Error('Replace the sample bootstrap password before running this command.');

await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
try {
  if (await Admin.countDocuments() > 0) throw new Error('An administrator account already exists; bootstrap will not create another initial administrator.');
  const appScopes = ['arrows'];
  await Admin.create({
    email: env.BOOTSTRAP_ADMIN_EMAIL.toLowerCase(), displayName: env.BOOTSTRAP_ADMIN_NAME,
    role: 'super_admin', permissions: permissionsFor('super_admin', appScopes), appScopes,
    active: true, mfaEnabled: false, passwordHash: await argon2.hash(env.BOOTSTRAP_ADMIN_PASSWORD),
  });
  console.info(`Created the initial Super Admin account for ${env.BOOTSTRAP_ADMIN_EMAIL}.`);
} finally { await mongoose.disconnect(); }
