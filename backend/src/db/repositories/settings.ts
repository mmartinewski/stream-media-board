import type { Database as BetterDatabase } from 'better-sqlite3';

const VOLUME_KEY = 'playback_volume';
const CUE_VOLUME_KEY = 'cue_volume';
const CUE_CUSTOM_SOUND_KEY = 'cue_custom_sound';

export interface CueCustomSoundMeta {
  filename: string;
  originalName: string;
  mimeType: string;
  updatedAt: string;
}

export function getPlaybackVolume(db: BetterDatabase): number {
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(VOLUME_KEY) as { value: string } | undefined;

  if (!row) return 75;

  const parsed = Number(row.value);
  if (!Number.isFinite(parsed)) return 75;
  return clampVolume(parsed);
}

export function setPlaybackVolume(db: BetterDatabase, value: number): number {
  const safe = clampVolume(value);
  db.prepare(
    `INSERT INTO app_settings(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(VOLUME_KEY, String(safe));
  return safe;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 75;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function readKey(db: BetterDatabase, key: string): string | null {
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function writeKey(db: BetterDatabase, key: string, value: string): void {
  db.prepare(
    `INSERT INTO app_settings(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

export function getCueVolume(db: BetterDatabase): number {
  const raw = readKey(db, CUE_VOLUME_KEY);
  if (raw === null) return 70;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 70;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

export function setCueVolume(db: BetterDatabase, value: number): number {
  const safe = Math.max(0, Math.min(100, Math.round(Number.isFinite(value) ? value : 70)));
  writeKey(db, CUE_VOLUME_KEY, String(safe));
  return safe;
}

export function getCueCustomSound(db: BetterDatabase): CueCustomSoundMeta | null {
  const raw = readKey(db, CUE_CUSTOM_SOUND_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CueCustomSoundMeta>;
    if (
      typeof parsed.filename !== 'string' ||
      !parsed.filename.trim() ||
      typeof parsed.originalName !== 'string' ||
      typeof parsed.mimeType !== 'string' ||
      typeof parsed.updatedAt !== 'string'
    ) {
      return null;
    }
    return {
      filename: parsed.filename,
      originalName: parsed.originalName,
      mimeType: parsed.mimeType,
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

export function setCueCustomSound(db: BetterDatabase, meta: CueCustomSoundMeta): void {
  writeKey(db, CUE_CUSTOM_SOUND_KEY, JSON.stringify(meta));
}

export function clearCueCustomSound(db: BetterDatabase): void {
  db.prepare('DELETE FROM app_settings WHERE key = ?').run(CUE_CUSTOM_SOUND_KEY);
}
