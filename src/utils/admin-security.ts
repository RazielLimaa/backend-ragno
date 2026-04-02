import bcrypt from 'bcryptjs';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const PASSWORD_ROUNDS = 12;

function getRequiredSecret(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

function getEncryptionKey() {
  const rawKey = getRequiredSecret('ADMIN_DATA_ENCRYPTION_KEY');
  const isHex = /^[0-9a-fA-F]{64}$/.test(rawKey);
  const key = isHex ? Buffer.from(rawKey, 'hex') : Buffer.from(rawKey, 'base64');

  if (key.length !== 32) {
    throw new Error('ADMIN_DATA_ENCRYPTION_KEY must be 32 bytes in hex or base64');
  }

  return key;
}

function getLookupSecret() {
  return process.env.ADMIN_LOOKUP_SECRET ?? getRequiredSecret('ADMIN_DATA_ENCRYPTION_KEY');
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function createEmailLookupHash(email: string) {
  return createHmac('sha256', getLookupSecret())
    .update(normalizeEmail(email))
    .digest('hex');
}

export function encryptAdminValue(value: string) {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptAdminValue(payload: string | null | undefined) {
  if (!payload) {
    return null;
  }

  const [ivHex, tagHex, encryptedHex] = payload.split(':');
  if (!ivHex || !tagHex || !encryptedHex) {
    throw new Error('Invalid encrypted payload');
  }

  const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, 'hex')),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

export async function hashAdminPassword(password: string) {
  return bcrypt.hash(password, PASSWORD_ROUNDS);
}

export async function verifyAdminPassword(password: string, passwordHash: string) {
  return bcrypt.compare(password, passwordHash);
}

export function validateSetupKey(input: string) {
  const expected = getRequiredSecret('ADMIN_SETUP_KEY');
  const received = Buffer.from(input);
  const target = Buffer.from(expected);

  if (received.length !== target.length) {
    return false;
  }

  return timingSafeEqual(received, target);
}

export function assertStrongPassword(password: string) {
  const strongPasswordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{12,}$/;

  if (!strongPasswordRegex.test(password)) {
    throw new Error('Password must be at least 12 characters and include uppercase, lowercase, number and symbol');
  }
}

export function sanitizeAdminUser(user: {
  id: string;
  role: string;
  createdAt: Date;
  updatedAt: Date;
  emailCiphertext: string;
  nameCiphertext: string | null;
}) {
  return {
    id: user.id,
    role: user.role,
    email: decryptAdminValue(user.emailCiphertext),
    name: decryptAdminValue(user.nameCiphertext),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
