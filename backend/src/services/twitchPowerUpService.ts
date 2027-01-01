import type { Database as BetterDatabase } from 'better-sqlite3';
import {
  deleteRewardConfigsForCommand,
  getRewardConfigByCommand,
  getRewardConfigById,
  getRewardConfigDtoById,
  insertRewardConfig,
  listRewardConfigs,
  updateRewardConfig,
  type RewardCurrency,
  type TwitchRewardConfigDto,
  type TwitchRewardConfigRow,
} from '../db/repositories/twitchRewards.js';
import { getChatCommandDtoById } from '../db/repositories/chatCommands.js';
import { getTwitchIntegrationPublic } from '../db/repositories/twitchSettings.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  createTwitchCustomPowerUp,
  deleteTwitchCustomPowerUp,
  listTwitchCustomPowerUps,
  updateTwitchCustomPowerUp,
  type TwitchCustomPowerUp,
} from './twitchHelix.js';
import {
  TWITCH_BITS_READ_SCOPE,
  TWITCH_MANAGE_POWER_UPS_SCOPE,
} from './twitchTypes.js';

const MAX_POWER_UP_TITLE_LENGTH = 45;
const MIN_POWER_UP_BITS = 10;
const MAX_POWER_UP_BITS = 10_000;
const KEY_SYNC_LAST_AT = 'chat_powerups.last_sync_at';
const KEY_SYNC_LAST_ERROR = 'chat_powerups.last_sync_error';
const KEY_SYNC_REMOTE_TOTAL = 'chat_powerups.remote_total';
const KEY_SYNC_UNKNOWN = 'chat_powerups.unknown_power_ups_json';

export interface BitsPowerUpInput {
  action: 'save' | 'remove';
  enabled?: boolean;
  title?: string;
  bits?: number;
}

export interface PowerUpSyncSummary {
  last_sync_at: string | null;
  last_sync_error: string | null;
  remote_total: number | null;
  unknown_power_ups: Array<{
    id: string;
    title: string;
    bits: number;
    is_enabled: boolean;
    is_paused: boolean;
  }>;
}

export interface TwitchPowerUpApi {
  listPowerUps(db: BetterDatabase): Promise<TwitchCustomPowerUp[]>;
  createPowerUp(
    db: BetterDatabase,
    input: { title: string; bits: number; enabled: boolean },
  ): Promise<TwitchCustomPowerUp>;
  updatePowerUp(
    db: BetterDatabase,
    powerUpId: string,
    input: { title: string; bits: number; enabled: boolean },
  ): Promise<TwitchCustomPowerUp>;
  deletePowerUp(db: BetterDatabase, powerUpId: string): Promise<void>;
}

export const defaultTwitchPowerUpApi: TwitchPowerUpApi = {
  listPowerUps: listTwitchCustomPowerUps,
  createPowerUp: (db, input) => createTwitchCustomPowerUp(db, input),
  updatePowerUp: (db, id, input) => updateTwitchCustomPowerUp(db, id, input),
  deletePowerUp: deleteTwitchCustomPowerUp,
};

function parseBooleanish(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return undefined;
}

export function validatePowerUpTitle(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new HttpError(400, 'Power-up title is required.', 'invalid_power_up_title');
  }
  const title = raw.trim();
  if (!title || title.length > MAX_POWER_UP_TITLE_LENGTH) {
    throw new HttpError(
      400,
      `Power-up title must be 1 to ${MAX_POWER_UP_TITLE_LENGTH} characters.`,
      'invalid_power_up_title',
    );
  }
  return title;
}

export function validatePowerUpBits(raw: unknown): number {
  const value =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim()
        ? Number(raw)
        : NaN;
  if (
    !Number.isInteger(value) ||
    value < MIN_POWER_UP_BITS ||
    value > MAX_POWER_UP_BITS
  ) {
    throw new HttpError(
      400,
      'Power-up Bits must be an integer between 10 and 10,000.',
      'invalid_power_up_bits',
    );
  }
  return value;
}

export function parseBitsPowerUpInput(raw: unknown): BitsPowerUpInput | undefined {
  if (raw === undefined || raw === null) return undefined;
  let value: unknown = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      throw new HttpError(400, 'Invalid Power-up payload.', 'invalid_power_up');
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Invalid Power-up payload.', 'invalid_power_up');
  }
  const body = value as Record<string, unknown>;
  const action = body.action === undefined ? 'save' : body.action;
  if (action !== 'save' && action !== 'remove') {
    throw new HttpError(400, 'Invalid Power-up action.', 'invalid_power_up');
  }
  if (action === 'remove') return { action: 'remove' };
  const enabled = body.enabled === undefined ? true : parseBooleanish(body.enabled);
  if (enabled === undefined) {
    throw new HttpError(400, 'Invalid Power-up enabled value.', 'invalid_power_up');
  }
  return {
    action: 'save',
    enabled,
    title: validatePowerUpTitle(body.title),
    bits: validatePowerUpBits(body.bits),
  };
}

export function parseBitsPowerUpField(
  body: Record<string, unknown>,
  key = 'bits_power_up',
): BitsPowerUpInput | undefined {
  return parseBitsPowerUpInput(body[key]);
}

function appSetting(db: BetterDatabase, key: string): string | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

function setAppSetting(db: BetterDatabase, key: string, value: string): void {
  db.prepare(
    `INSERT INTO app_settings(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

function deleteAppSetting(db: BetterDatabase, key: string): void {
  db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
}

export function getPowerUpSyncSummary(db: BetterDatabase): PowerUpSyncSummary {
  const totalRaw = appSetting(db, KEY_SYNC_REMOTE_TOTAL);
  let unknown: PowerUpSyncSummary['unknown_power_ups'] = [];
  try {
    const parsed = JSON.parse(appSetting(db, KEY_SYNC_UNKNOWN) ?? '[]') as unknown;
    if (Array.isArray(parsed)) {
      unknown = parsed.filter(
        (item): item is PowerUpSyncSummary['unknown_power_ups'][number] =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as { id?: unknown }).id === 'string' &&
          typeof (item as { title?: unknown }).title === 'string',
      );
    }
  } catch {
    unknown = [];
  }
  return {
    last_sync_at: appSetting(db, KEY_SYNC_LAST_AT),
    last_sync_error: appSetting(db, KEY_SYNC_LAST_ERROR),
    remote_total:
      totalRaw !== null && Number.isFinite(Number(totalRaw)) ? Number(totalRaw) : null,
    unknown_power_ups: unknown,
  };
}

function requirePowerUpScopes(db: BetterDatabase): void {
  const twitch = getTwitchIntegrationPublic(db);
  if (!twitch.connected) {
    throw new HttpError(
      409,
      'Twitch is not connected. Connect the broadcaster account to manage Bits Power-ups.',
      'twitch_not_connected',
    );
  }
  if (
    twitch.missing_required_scopes.includes(TWITCH_MANAGE_POWER_UPS_SCOPE) ||
    twitch.missing_required_scopes.includes(TWITCH_BITS_READ_SCOPE)
  ) {
    throw new HttpError(
      409,
      'Reconnect Twitch to grant Bits Power-ups permissions.',
      'twitch_power_ups_scope_missing',
    );
  }
}

function commandEnabled(db: BetterDatabase, config: TwitchRewardConfigRow): boolean {
  if (config.command_id == null) return false;
  const command = getChatCommandDtoById(db, config.command_id);
  return command ? command.enabled : false;
}

function markSyncError(
  db: BetterDatabase,
  config: TwitchRewardConfigRow,
  error: unknown,
): TwitchRewardConfigDto {
  const message = error instanceof Error ? error.message : String(error);
  const rawStatus =
    error && typeof error === 'object' && 'status' in error
      ? (error as { status?: unknown }).status
      : undefined;
  const status = typeof rawStatus === 'number' ? rawStatus : 502;
  let state: TwitchRewardConfigRow['sync_state'] = 'error';
  if (status === 403) state = 'unmanaged';
  else if (status === 404) state = 'missing';
  updateRewardConfig(db, config.id, { sync_state: state, last_error: message });
  return getRewardConfigDtoById(db, config.id)!;
}

export function getPowerUpForCommand(
  db: BetterDatabase,
  commandId: number,
): TwitchRewardConfigDto | null {
  const row = getRewardConfigByCommand(db, commandId, 'bits');
  return row ? getRewardConfigDtoById(db, row.id) ?? null : null;
}

export function savePowerUpForCommand(
  db: BetterDatabase,
  commandId: number,
  input: BitsPowerUpInput,
): TwitchRewardConfigDto | null {
  const command = getChatCommandDtoById(db, commandId);
  if (!command) {
    throw new HttpError(404, 'Chat command not found.', 'chat_command_not_found');
  }
  if (input.action === 'remove') {
    deleteRewardConfigsForCommand(db, commandId, 'bits');
    return null;
  }
  const title = validatePowerUpTitle(input.title);
  const bits = validatePowerUpBits(input.bits);
  const enabled = input.enabled ?? true;
  const existing = getRewardConfigByCommand(db, commandId, 'bits');
  if (existing) {
    const changed =
      existing.title !== title ||
      existing.bits !== bits ||
      (existing.enabled === 1) !== enabled;
    const updated = updateRewardConfig(db, existing.id, {
      title,
      bits,
      cost: bits,
      enabled,
      ...(changed ? { sync_state: 'pending', last_error: null } : {}),
    });
    return getRewardConfigDtoById(db, updated.id)!;
  }
  const inserted = insertRewardConfig(db, {
    kind: 'command',
    currency: 'bits',
    command_id: commandId,
    title,
    cost: bits,
    bits,
    enabled,
    sync_state: 'pending',
  });
  return getRewardConfigDtoById(db, inserted.id)!;
}

async function syncPowerUpConfig(
  db: BetterDatabase,
  configId: number,
  remoteById?: Map<string, TwitchCustomPowerUp>,
  api: TwitchPowerUpApi = defaultTwitchPowerUpApi,
): Promise<TwitchRewardConfigDto | null> {
  let config = getRewardConfigById(db, configId);
  if (!config) return null;
  try {
    requirePowerUpScopes(db);
    const enabled = config.enabled === 1 && commandEnabled(db, config);
    const bits = config.bits ?? config.cost;
    if (config.external_id) {
      if (remoteById && !remoteById.has(config.external_id)) {
        if (!config.enabled) {
          config = updateRewardConfig(db, config.id, {
            sync_state: 'pending',
            last_error: null,
          });
          return getRewardConfigDtoById(db, config.id)!;
        }
        const created = await api.createPowerUp(db, {
          title: config.title,
          bits,
          enabled,
        });
        remoteById?.set(created.id, created);
        config = updateRewardConfig(db, config.id, {
          external_id: created.id,
          sync_state: 'synced',
          last_error: null,
        });
        return getRewardConfigDtoById(db, config.id)!;
      }
      const updated = await api.updatePowerUp(db, config.external_id, {
        title: config.title,
        bits,
        enabled,
      });
      remoteById?.set(updated.id, updated);
      config = updateRewardConfig(db, config.id, {
        sync_state: 'synced',
        last_error: null,
      });
      return getRewardConfigDtoById(db, config.id)!;
    }
    if (!config.enabled) {
      config = updateRewardConfig(db, config.id, {
        sync_state: 'pending',
        last_error: null,
      });
      return getRewardConfigDtoById(db, config.id)!;
    }
    const created = await api.createPowerUp(db, {
      title: config.title,
      bits,
      enabled,
    });
    remoteById?.set(created.id, created);
    config = updateRewardConfig(db, config.id, {
      external_id: created.id,
      sync_state: 'synced',
      last_error: null,
    });
    return getRewardConfigDtoById(db, config.id)!;
  } catch (err) {
    return markSyncError(db, config, err);
  }
}

export async function syncCommandPowerUpsWithTwitch(
  db: BetterDatabase,
  commandId: number,
  api: TwitchPowerUpApi = defaultTwitchPowerUpApi,
): Promise<void> {
  const configs = listRewardConfigs(db, { kind: 'command', currency: 'bits' }).filter(
    (config) => config.command_id === commandId,
  );
  for (const config of configs) {
    await syncPowerUpConfig(db, config.id, undefined, api);
  }
}

export async function syncAllPowerUpsWithTwitch(
  db: BetterDatabase,
  api: TwitchPowerUpApi = defaultTwitchPowerUpApi,
): Promise<PowerUpSyncSummary> {
  try {
    requirePowerUpScopes(db);
    const remote = await api.listPowerUps(db);
    const remoteById = new Map(remote.map((powerUp) => [powerUp.id, powerUp]));
    const configs = listRewardConfigs(db, { currency: 'bits' });
    for (const config of configs) {
      await syncPowerUpConfig(db, config.id, remoteById, api);
    }
    const knownIds = new Set(
      listRewardConfigs(db, { currency: 'bits' })
        .map((config) => config.external_id)
        .filter((id): id is string => Boolean(id)),
    );
    const unknown = Array.from(remoteById.values())
      .filter((powerUp) => !knownIds.has(powerUp.id))
      .map((powerUp) => ({
        id: powerUp.id,
        title: powerUp.title,
        bits: powerUp.bits,
        is_enabled: powerUp.is_enabled,
        is_paused: powerUp.is_paused,
      }));
    setAppSetting(db, KEY_SYNC_LAST_AT, new Date().toISOString());
    setAppSetting(db, KEY_SYNC_REMOTE_TOTAL, String(remoteById.size));
    setAppSetting(db, KEY_SYNC_UNKNOWN, JSON.stringify(unknown));
    deleteAppSetting(db, KEY_SYNC_LAST_ERROR);
    return getPowerUpSyncSummary(db);
  } catch (err) {
    setAppSetting(
      db,
      KEY_SYNC_LAST_ERROR,
      err instanceof Error ? err.message : String(err),
    );
    throw err;
  }
}

export async function removePowerUpConfigRemote(
  db: BetterDatabase,
  config: TwitchRewardConfigRow,
  api: TwitchPowerUpApi = defaultTwitchPowerUpApi,
): Promise<void> {
  if (!config.external_id) return;
  requirePowerUpScopes(db);
  try {
    await api.deletePowerUp(db, config.external_id);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return;
    throw err;
  }
}

export async function removePowerUpsRemoteForCommand(
  db: BetterDatabase,
  commandId: number,
  api: TwitchPowerUpApi = defaultTwitchPowerUpApi,
): Promise<void> {
  const configs = listRewardConfigs(db, {
    kind: 'command',
    currency: 'bits',
  }).filter((config) => config.command_id === commandId);
  for (const config of configs) {
    await removePowerUpConfigRemote(db, config, api);
  }
}

export type { RewardCurrency };
