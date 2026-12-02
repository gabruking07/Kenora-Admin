import mongoose, { Schema } from 'mongoose';

export const ADMIN_ROLES = ['super_admin', 'application_admin', 'game_manager', 'developer', 'finance_manager', 'support_manager', 'content_manager', 'read_only'] as const;
export type AdminRole = typeof ADMIN_ROLES[number];

const AdminSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  displayName: { type: String, required: true, trim: true, maxlength: 100 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ADMIN_ROLES, required: true, default: 'read_only' },
  permissions: { type: [String], default: [] },
  appScopes: { type: [String], default: [] },
  mfaEnabled: { type: Boolean, default: false },
  mfaSecret: { type: String, select: false },
  pendingMfaSecret: { type: String, select: false },
  failedLogins: { type: Number, default: 0 },
  lockedUntil: { type: Date, default: null },
  active: { type: Boolean, default: true },
  lastLoginAt: { type: Date, default: null },
  sessionVersion: { type: Number, default: 0 },
}, { timestamps: true, strict: 'throw' });

export const Admin = mongoose.model('Admin', AdminSchema);
