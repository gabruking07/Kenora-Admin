import mongoose, { Schema } from 'mongoose';

const ApplicationSchema = new Schema({
  appId: { type: String, required: true, unique: true, index: true, match: /^[a-z0-9-]+$/ },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  slug: { type: String, required: true, unique: true, lowercase: true, match: /^[a-z0-9-]+$/ },
  description: { type: String, default: '', maxlength: 1000 },
  category: { type: String, enum: ['games', 'productivity', 'utilities', 'finance', 'ai', 'entertainment', 'education', 'other'], required: true },
  platforms: { type: [String], enum: ['android', 'web', 'windows'], default: [] },
  packageName: { type: String, default: '', maxlength: 255 },
  playStoreUrl: { type: String, default: '' },
  websiteUrl: { type: String, default: '' },
  backendUrl: { type: String, default: '' },
  healthPath: { type: String, default: '/health' },
  integrationVersion: { type: String, default: '' },
  currentVersion: { type: String, default: '' },
  assignedAdminIds: { type: [String], default: [] },
  modules: { type: [String], default: [] },
  status: { type: String, enum: ['development', 'testing', 'active', 'maintenance', 'disabled', 'archived'], default: 'development' },
  connectionStatus: { type: String, enum: ['unconfigured', 'unverified', 'connected', 'disconnected'], default: 'unconfigured' },
}, { timestamps: true, strict: 'throw' });

export const Application = mongoose.model('Application', ApplicationSchema);
