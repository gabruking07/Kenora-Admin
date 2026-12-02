import mongoose, { Schema } from 'mongoose';

const AdminSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 255 },
  displayName: { type: String, required: true, trim: true, maxlength: 100 },
  role: { type: String, enum: ['super_admin', 'application_admin', 'game_manager', 'developer', 'finance_manager', 'support_manager', 'content_manager', 'read_only'], required: true },
  permissions: { type: [String], default: [] },
  appScopes: { type: [String], default: [] },
  active: { type: Boolean, default: true },
  passwordHash: { type: String, required: true, select: false },
  mfaEnabled: { type: Boolean, default: false },
  mfaSecretEncrypted: { type: String, default: '', select: false },
  mfaPendingSecretEncrypted: { type: String, default: '', select: false },
  lastLoginAt: Date,
}, { timestamps: true, strict: 'throw', collection: 'admin_accounts' });
AdminSchema.index({ active: 1, role: 1 });
export const Admin = mongoose.models.Admin || mongoose.model('Admin', AdminSchema);

const AdminSessionSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true },
  adminId: { type: Schema.Types.ObjectId, required: true, index: true },
  pendingMfa: { type: Boolean, default: false },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
}, { versionKey: false, strict: 'throw', collection: 'admin_sessions' });
AdminSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const AdminSession = mongoose.models.AdminSession || mongoose.model('AdminSession', AdminSessionSchema);

const ApplicationSchema = new Schema({
  appId: { type: String, required: true, unique: true, lowercase: true, match: /^[a-z0-9-]{2,64}$/ },
  name: { type: String, required: true, maxlength: 100 },
  slug: { type: String, required: true, maxlength: 64 },
  description: { type: String, default: '', maxlength: 1000 },
  category: { type: String, enum: ['games', 'productivity', 'utilities', 'finance', 'ai', 'entertainment', 'education', 'other'], default: 'other' },
  platforms: { type: [String], default: [] },
  packageName: { type: String, default: '' },
  backendUrl: { type: String, default: '' },
  status: { type: String, enum: ['development', 'testing', 'active', 'maintenance', 'disabled', 'archived'], default: 'development' },
  connectionStatus: { type: String, enum: ['connected', 'disconnected', 'unconfigured'], default: 'unconfigured' },
  currentVersion: { type: String, default: '' },
  integrationVersion: { type: String, default: '1.0.0' },
  modules: { type: [String], default: [] },
}, { timestamps: true, strict: 'throw', collection: 'admin_applications' });
export const Application = mongoose.models.Application || mongoose.model('Application', ApplicationSchema);

const AuditLogSchema = new Schema({
  adminId: { type: String, required: true },
  action: { type: String, required: true, maxlength: 120 },
  target: { type: String, required: true, maxlength: 255 },
  applicationId: { type: String, default: '' },
  reason: { type: String, default: '', maxlength: 500 },
  result: { type: String, enum: ['success', 'failure'], default: 'success' },
  requestId: { type: String, default: '', maxlength: 100 },
  createdAt: { type: Date, default: Date.now },
}, { versionKey: false, strict: 'throw', collection: 'admin_audit_logs' });
AuditLogSchema.index({ createdAt: -1 });
AuditLogSchema.index({ action: 1, target: 1, createdAt: -1 });
AuditLogSchema.index({ adminId: 1, createdAt: -1 });
export const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', AuditLogSchema);

const AccountTokenSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true },
  kind: { type: String, enum: ['invitation', 'password_reset'], required: true },
  adminId: { type: Schema.Types.ObjectId, required: true, index: true },
  expiresAt: { type: Date, required: true },
  usedAt: { type: Date, default: null },
}, { versionKey: false, strict: 'throw', collection: 'admin_account_tokens' });
AccountTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const AccountToken = mongoose.models.AccountToken || mongoose.model('AccountToken', AccountTokenSchema);

const SystemSettingSchema = new Schema({
  key: { type: String, required: true, unique: true },
  encryptedValue: { type: String, required: true },
  disabled: { type: Boolean, default: false },
  updatedBy: { type: String, required: true },
}, { timestamps: true, strict: 'throw', collection: 'admin_system_settings' });
export const SystemSetting = mongoose.models.SystemSetting || mongoose.model('SystemSetting', SystemSettingSchema);
