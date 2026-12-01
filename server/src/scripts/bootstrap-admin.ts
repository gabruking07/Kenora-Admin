import mongoose from 'mongoose';
import argon2 from 'argon2';
import { env } from '../config/env.js';
import { Admin } from '../database/models/Admin.js';
import { Application } from '../database/models/Application.js';

const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
const displayName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'Platform Administrator';
if (!email || !password || password.length < 16 || password.startsWith('replace-with-')) throw new Error('Set BOOTSTRAP_ADMIN_EMAIL and a unique BOOTSTRAP_ADMIN_PASSWORD of at least 16 characters in the private environment.');

await mongoose.connect(env.MONGODB_URI);
try {
  if (await Admin.exists({})) throw new Error('Bootstrap refused: an administrator already exists.');
  await Admin.create({ email, displayName, passwordHash: await argon2.hash(password, { type: argon2.argon2id }), role: 'super_admin', permissions: [], appScopes: [], mfaEnabled: false });
  await Application.updateOne({ appId: 'arrows' }, { $setOnInsert: {
    appId: 'arrows', name: 'Arrows Logic Escape', slug: 'arrows', description: 'Directional puzzle game for Android.', category: 'games', platforms: ['android'], packageName: 'com.arrows.puzzle',
    playStoreUrl: '', websiteUrl: '', backendUrl: '', healthPath: '/health', integrationVersion: '1.0.0', currentVersion: '1.0', modules: ['players','cosmetics','redeem-codes','configuration','transactions','purchases'], status: 'development', connectionStatus: 'unconfigured',
  } }, { upsert: true });
  console.info(`Created the initial Super Admin ${email}. Sign in and enable MFA before adding other administrators.`);
} finally { await mongoose.disconnect(); }
