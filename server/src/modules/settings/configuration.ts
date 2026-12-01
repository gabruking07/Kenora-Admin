import { PlatformSetting } from '../../database/models/PlatformSetting.js';
import { decryptSecret, encryptSecret } from '../../security/crypto.js';

export const platformSettingCatalog = [
  { key: 'ARROWS_API_URL', label: 'Arrows API URL', group: 'Arrows API', secret: false, description: 'The Arrows server endpoint used by the signed integration.' },
  { key: 'ARROWS_SERVICE_SECRET', label: 'Arrows service secret', group: 'Arrows API', secret: true, description: 'Shared signing secret. It must match ADMIN_SERVICE_SECRET on the Arrows API. Encrypted here and never returned by the settings list.' },
  { key: 'SMTP_HOST', label: 'SMTP host', group: 'SMTP', secret: false, description: 'Mail server hostname.' },
  { key: 'SMTP_PORT', label: 'SMTP port', group: 'SMTP', secret: false, description: 'Mail server port.' },
  { key: 'SMTP_USER', label: 'SMTP username', group: 'SMTP', secret: true, description: 'Mail server account name. The value is encrypted at rest and never returned by the settings list.' },
  { key: 'SMTP_PASSWORD', label: 'SMTP password', group: 'SMTP', secret: true, description: 'Mail server password. The value is encrypted at rest and never returned by the settings list.' },
  { key: 'SMTP_FROM', label: 'Sender address', group: 'SMTP', secret: false, description: 'From address used for administrative mail.' },
] as const;

export type PlatformSettingKey = typeof platformSettingCatalog[number]['key'];
const settingByKey = new Map(platformSettingCatalog.map((item) => [item.key, item]));

export function getPlatformSettingDefinition(key: string) {
  return settingByKey.get(key as PlatformSettingKey);
}

export async function getPlatformSetting(key: PlatformSettingKey): Promise<string> {
  const definition = getPlatformSettingDefinition(key)!;
  const record = await PlatformSetting.findOne({ key }).select('+value').lean();
  if (record) {
    if (record.disabled) return '';
    const value = record.value || '';
    return record.secret ? decryptSecret(value) : value;
  }
  return process.env[key] || '';
}

export async function listPlatformSettings() {
  const records = await PlatformSetting.find().select('+value').lean();
  const byKey = new Map(records.map((record) => [record.key, record]));
  return Promise.all(platformSettingCatalog.map(async (definition) => {
    const record = byKey.get(definition.key);
    const value = record ? (record.disabled ? '' : record.secret ? decryptSecret(record.value || '') : record.value || '') : process.env[definition.key] || '';
    return {
      ...definition,
      value: definition.secret ? undefined : value,
      configured: Boolean(value.trim()),
      source: record ? (record.disabled ? 'removed' : 'dashboard') : value ? 'environment' : 'unset',
    };
  }));
}

export async function savePlatformSetting(key: PlatformSettingKey, value: string, adminId: string) {
  const definition = getPlatformSettingDefinition(key)!;
  const storedValue = definition.secret ? encryptSecret(value) : value;
  await PlatformSetting.findOneAndUpdate(
    { key },
    { $set: { value: storedValue, secret: definition.secret, disabled: false, updatedBy: adminId } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
}

export async function removePlatformSetting(key: PlatformSettingKey, adminId: string) {
  const definition = getPlatformSettingDefinition(key)!;
  await PlatformSetting.findOneAndUpdate(
    { key },
    { $set: { value: '', secret: definition.secret, disabled: true, updatedBy: adminId } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
}
