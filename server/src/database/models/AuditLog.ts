import mongoose, { Schema } from 'mongoose';

const AuditLogSchema = new Schema({
  adminId: { type: String, required: true, index: true },
  applicationId: { type: String, default: null, index: true },
  action: { type: String, required: true, maxlength: 120 },
  target: { type: String, required: true, maxlength: 200 },
  reason: { type: String, default: '', maxlength: 1000 },
  before: { type: Schema.Types.Mixed, default: undefined },
  after: { type: Schema.Types.Mixed, default: undefined },
  requestId: { type: String, required: true },
  result: { type: String, enum: ['success', 'failure'], default: 'success' },
}, { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' });
AuditLogSchema.index({ createdAt: -1 });
AuditLogSchema.index({ adminId: 1, createdAt: -1 });

export const AuditLog = mongoose.model('AuditLog', AuditLogSchema);
