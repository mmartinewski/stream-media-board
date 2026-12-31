import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AppPaths } from '../config/paths.js';
import { logger } from '../lib/logger.js';

const ENCRYPTED_PREFIX = 'enc:v1:';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

let masterKey: Buffer | null = null;
let configuredKeyFile: string | null = null;

/**
 * Initializes the local secret store. Values are encrypted with AES-256-GCM;
 * the master key lives in a local key file under the per-user AppData folder
 * (already ACL-restricted to the Windows user profile; mode 0600 elsewhere).
 *
 * We intentionally avoid spawning PowerShell/DPAPI helpers from the backend:
 * security products on some machines flag a Node process launching PowerShell
 * with DPAPI code as suspicious behavior. The fallback file key is documented
 * in docs/security.md.
 */
export function initSecretStore(paths: AppPaths): void {
  const keyFile = join(paths.database, 'secrets.key');
  if (masterKey && configuredKeyFile === keyFile) return;

  mkdirSync(dirname(keyFile), { recursive: true });
  masterKey = loadOrCreateKey(keyFile);
  configuredKeyFile = keyFile;
}

export function isEncryptedSecret(value: string): boolean {
  return value.startsWith(ENCRYPTED_PREFIX);
}

export function encryptSecret(plaintext: string): string {
  const key = requireKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, tag, encrypted]).toString('base64url');
  return `${ENCRYPTED_PREFIX}${payload}`;
}

export function decryptSecret(stored: string): string {
  if (!isEncryptedSecret(stored)) return stored;
  const key = requireKey();
  const payload = Buffer.from(stored.slice(ENCRYPTED_PREFIX.length), 'base64url');
  if (payload.length < IV_BYTES + TAG_BYTES) {
    throw new Error('Invalid encrypted secret payload.');
  }
  const iv = payload.subarray(0, IV_BYTES);
  const tag = payload.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const encrypted = payload.subarray(IV_BYTES + TAG_BYTES);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Failed to decrypt stored secret.');
  }
}

function requireKey(): Buffer {
  if (!masterKey) {
    throw new Error('Secret store is not initialized.');
  }
  return masterKey;
}

function loadOrCreateKey(keyFile: string): Buffer {
  if (existsSync(keyFile)) {
    const raw = readFileSync(keyFile, 'utf8').trim();
    const encoded = raw.startsWith('file:') ? raw.slice('file:'.length).trim() : raw;
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== KEY_BYTES) {
      throw new Error('Invalid secret store key length.');
    }
    return key;
  }

  const key = randomBytes(KEY_BYTES);
  writeFileSync(keyFile, `file:${key.toString('base64')}\n`, { mode: 0o600 });
  logger.info('created local secret store key file');
  return key;
}
