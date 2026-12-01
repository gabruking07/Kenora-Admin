import mongoose, { Schema } from 'mongoose';

const PlatformSettingSchema = new Schema({
  key: { type: String, required: true, unique: true, index: true },
  value: { type: String, default: '', select: false },
  secret: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  updatedBy: { type: String, required: true },
}, { timestamps: true, strict: 'throw', collection: 'platform_settings' });

export const PlatformSetting = mongoose.model('PlatformSetting', PlatformSettingSchema);
