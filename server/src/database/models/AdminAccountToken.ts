import mongoose, { Schema } from 'mongoose';
import { ADMIN_ROLES } from './Admin.js';

const AdminAccountTokenSchema = new Schema({
  kind: { type: String, enum: ['invitation', 'password_reset'], required: true },
  tokenHash: { type: String, required: true, unique: true, index: true },
  email: { type: String, required: true, lowercase: true, trim: true, index: true },
  displayName: { type: String, trim: true, maxlength: 100 },
  role: { type: String, enum: [...ADMIN_ROLES] },
  permissions: { type: [String], default: [] },
  appScopes: { type: [String], default: [] },
  createdBy: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  usedAt: { type: Date, default: null },
}, { timestamps: true, strict: 'throw', collection: 'admin_account_tokens' });

AdminAccountTokenSchema.index({ email: 1, kind: 1, usedAt: 1 });

export const AdminAccountToken = mongoose.model('AdminAccountToken', AdminAccountTokenSchema);
