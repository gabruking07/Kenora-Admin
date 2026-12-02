import { SystemSetting } from '../database/models.js';
import { decryptValue, encryptValue } from '../security.js';
import { env } from '../config/env.js';

export const supportedSettings = {
  ARROWS_API_URL: { label: 'Arrows API URL', group: 'Arrows API', secret: false, description: 'HTTPS origin for the Arrows server-to-server API.', fallback: () => env.ARROWS_API_URL },
  ARROWS_SERVICE_SECRET: { label: 'Arrows service secret', group: 'Arrows API', secret: true, description: 'Shared signing key used by the Admin API and Arrows API.', fallback: () => env.ARROWS_SERVICE_SECRET },
  ARROWS_SERVICE_KEY_ID: { label: 'Arrows service key ID', group: 'Arrows API', secret: false, description: 'Scoped key identifier configured on the Arrows API.', fallback: () => env.ARROWS_SERVICE_KEY_ID },
  SMTP_HOST: { label: 'SMTP host', group: 'SMTP', secret: false, description: 'Mail server hostname. Sending mail is not connected yet.', fallback: () => '' },
  SMTP_PORT: { label: 'SMTP port', group: 'SMTP', secret: false, description: 'Mail server port.', fallback: () => '' },
  SMTP_USERNAME: { label: 'SMTP username', group: 'SMTP', secret: true, description: 'Mail server account name.', fallback: () => '' },
  SMTP_PASSWORD: { label: 'SMTP password', group: 'SMTP', secret: true, description: 'Mail server password.', fallback: () => '' },
  SMTP_FROM: { label: 'SMTP sender', group: 'SMTP', secret: false, description: 'Verified sender address.', fallback: () => '' },
} as const;

export type SettingKey = keyof typeof supportedSettings;
export function isSettingKey(value: string): value is SettingKey {
  return Object.prototype.hasOwnProperty.call(supportedSettings, value);
}

export async function getSetting(key: SettingKey): Promise<{ value: string; configured: boolean; source: 'dashboard' | 'environment' | 'not_configured' }> {
  const stored = await SystemSetting.findOne({ key }).lean();
  if (stored) {
    if (stored.disabled) return { value: '', configured: false, source: 'not_configured' };
    const value = decryptValue(stored.encryptedValue);
    return { value, configured: Boolean(value), source: 'dashboard' };
  }
  const value = supportedSettings[key].fallback();
  return { value, configured: Boolean(value), source: value ? 'environment' : 'not_configured' };
}

export async function setSetting(key: SettingKey, value: string, adminId: string) {
  await SystemSetting.findOneAndUpdate({ key }, { $set: { encryptedValue: encryptValue(value), disabled: false, updatedBy: adminId } }, { upsert: true, new: true, runValidators: true });
}

export async function disableSetting(key: SettingKey, adminId: string) {
  await SystemSetting.findOneAndUpdate({ key }, { $set: { encryptedValue: encryptValue(''), disabled: true, updatedBy: adminId } }, { upsert: true, new: true, runValidators: true });
}

export async function integrationConfig() {
  const [url, secret, keyId] = await Promise.all([getSetting('ARROWS_API_URL'), getSetting('ARROWS_SERVICE_SECRET'), getSetting('ARROWS_SERVICE_KEY_ID')]);
  let secureOrigin = false;
  try { secureOrigin = env.NODE_ENV !== 'production' || new URL(url.value).protocol === 'https:'; } catch { /* Report invalid URLs as unconfigured. */ }
  return { url: url.value.replace(/\/$/, ''), secret: secret.value, keyId: keyId.value || 'legacy', configured: Boolean(url.value && secret.value && secureOrigin) };
}
