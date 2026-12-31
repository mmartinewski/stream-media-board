import { copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Database as BetterDatabase } from 'better-sqlite3';
import type { AppPaths } from '../config/paths.js';
import { logger } from '../lib/logger.js';
import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
} from './secretStore.js';

export const SECRET_SETTING_KEYS = [
  'integration.twitch.client_secret',
  'integration.twitch.access_token',
  'integration.twitch.refresh_token',
  'integration.twitch.oauth_state',
  'integration.twitch.device_code',
  'integration.giphy.api_key',
] as const;

const SECRET_KEY_SET = new Set<string>(SECRET_SETTING_KEYS);

export function isSecretSettingKey(key: string): boolean {
  return SECRET_KEY_SET.has(key);
}

export function getSecretSetting(db: BetterDatabase, key: string): string | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row) return null;
  return decryptSecret(row.value);
}

export function setSecretSetting(db: BetterDatabase, key: string, plaintext: string): void {
  const value = encryptSecret(plaintext);
  db.prepare(
    `INSERT INTO app_settings(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

/**
 * Encrypts any legacy plaintext integration secrets in app_settings.
 * A backup of storage.db is written before the first change (idempotent).
 */
export function migratePlaintextSecrets(
  db: BetterDatabase,
  paths: AppPaths,
): { migrated: number; backupFile: string | null } {
  const placeholders = SECRET_SETTING_KEYS.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT key, value FROM app_settings WHERE key IN (${placeholders})`)
    .all(...SECRET_SETTING_KEYS) as Array<{ key: string; value: string }>;
  const plaintextRows = rows.filter((row) => row.value !== '' && !isEncryptedSecret(row.value));
  if (plaintextRows.length === 0) {
    return { migrated: 0, backupFile: null };
  }

  let backupFile: string | null = null;
  if (existsSync(paths.databaseFile)) {
    try {
      db.pragma('wal_checkpoint(FULL)');
    } catch {
      /* best effort before copying the database file */
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupFile = join(dirname(paths.databaseFile), `storage.db.pre-secrets-${stamp}.bak`);
    copyFileSync(paths.databaseFile, backupFile);
  }

  const update = db.prepare('UPDATE app_settings SET value = ? WHERE key = ?');
  const transaction = db.transaction((entries: Array<{ key: string; value: string }>) => {
    for (const entry of entries) {
      update.run(encryptSecret(entry.value), entry.key);
    }
  });
  transaction(plaintextRows);
  // Remove old plaintext pages from the database file and WAL before exposing it.
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.exec('VACUUM');
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch (err) {
    logger.warn('failed to compact database after secret migration', {
      reason: err instanceof Error ? err.message : String(err),
    });
  }
  logger.info(`encrypted ${plaintextRows.length} legacy plaintext integration secret(s)`);
  return { migrated: plaintextRows.length, backupFile };
}
