import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';

const key = () => createHash('sha256').update(process.env.ENCRYPTION_KEY || '').digest();

export function encryptSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecret(value: string): string {
  const [version, ivText, tagText, cipherText] = value.split('.');
  if (version !== 'v1' || !ivText || !tagText || !cipherText) throw new Error('Encrypted secret format is invalid.');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(cipherText, 'base64url')), decipher.final()]).toString('utf8');
}
