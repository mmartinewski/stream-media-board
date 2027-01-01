import type { Database as BetterDatabase } from 'better-sqlite3';
import {
  deleteRewardConfigById,
  deleteRewardConfigsForCommand,
  getRedemptionById,
  getRedemptionByRedemptionId,
  getRedemptionDtoById,
  getRewardConfigByCommand,
  getRewardConfigByExternalId,
  getRewardConfigById,
  getRewardConfigDtoById,
  getWildcardRewardConfig,
  insertRedemption,
  insertRewardConfig,
  listAvailableWildcardCredits,
  listPendingRedemptions,
  listRewardConfigs,
  listUnfulfilledRedemptionsForReward,
  updateRedemption,
  updateRewardConfig,
  type ChatRewardRedemptionDto,
  type ChatRewardRedemptionRow,
  type RedemptionLocalStatus,
  type RewardCurrency,
  type TwitchRewardConfigDto,
  type TwitchRewardConfigRow,
} from '../db/repositories/twitchRewards.js';
import { getChatCommandDtoById } from '../db/repositories/chatCommands.js';
import { cancelPaidQueueItemByRedemptionLocalId } from '../db/repositories/paidPlaybackQueue.js';
import { logChatActivity } from '../db/repositories/chatActivity.js';
import { publishBrowserSourceStopForLane } from './browserSourceHub.js';
import { getTwitchIntegrationPublic } from '../db/repositories/twitchSettings.js';
import { HttpError } from '../middleware/errorHandler.js';
import { logger } from '../lib/logger.js';
import {
  createTwitchCustomReward,
  deleteTwitchCustomReward,
  listTwitchCustomRewards,
  listTwitchRewardRedemptions,
  updateTwitchCustomReward,
  updateTwitchRedemptionStatus,
  type TwitchCustomReward,
  type TwitchCustomRewardInput,
  type TwitchRewardRedemption,
} from './twitchHelix.js';
import {
  TWITCH_MANAGE_REDEMPTIONS_SCOPE,
  TWITCH_READ_REDEMPTIONS_SCOPE,
} from './twitchTypes.js';
import {
  getPaidLoopClipDurationSeconds,
  parsePaidLoopClipDurationSeconds,
  setPaidLoopClipDurationSeconds,
} from './chatCommandSettings.js';
import {
  getPowerUpSyncSummary,
  removePowerUpConfigRemote,
  removePowerUpsRemoteForCommand,
  syncCommandPowerUpsWithTwitch,
  type BitsPowerUpInput,
  type PowerUpSyncSummary,
} from './twitchPowerUpService.js';

const MAX_REWARD_TITLE_LENGTH = 45;
const MAX_REWARD_DESCRIPTION_LENGTH = 200;
const MIN_REWARD_COST = 1;
const MAX_REWARD_COST = 1_000_000_000;
const MIN_GLOBAL_COOLDOWN_SECONDS = 1;
const MAX_GLOBAL_COOLDOWN_SECONDS = 7 * 24 * 60 * 60;
const MIN_STREAM_LIMIT = 1;
const MAX_STREAM_LIMIT = 1_000_000;
const REWARD_BACKGROUND_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const KEY_SYNC_LAST_AT = 'chat_rewards.last_sync_at';
const KEY_SYNC_LAST_ERROR = 'chat_rewards.last_sync_error';
const KEY_SYNC_REMOTE_TOTAL = 'chat_rewards.remote_total';
const KEY_SYNC_UNKNOWN = 'chat_rewards.unknown_rewards_json';

export interface ChannelPointsRewardInput {
  action: 'save' | 'remove';
  enabled?: boolean;
  title?: string;
  cost?: number;
  description?: string;
  backgroundColor?: string | null;
  isUserInputRequired?: boolean;
  shouldRedemptionsSkipRequestQueue?: boolean;
  isGlobalCooldownEnabled?: boolean;
  globalCooldownSeconds?: number | null;
  isMaxPerStreamEnabled?: boolean;
  maxPerStream?: number | null;
  isMaxPerUserPerStreamEnabled?: boolean;
  maxPerUserPerStream?: number | null;
}

interface NormalizedRewardFields {
  description: string;
  background_color: string | null;
  is_user_input_required: boolean;
  should_redemptions_skip_request_queue: boolean;
  is_global_cooldown_enabled: boolean;
  global_cooldown_seconds: number | null;
  is_max_per_stream_enabled: boolean;
  max_per_stream: number | null;
  is_max_per_user_per_stream_enabled: boolean;
  max_per_user_per_stream: number | null;
}

export interface RewardsSyncSummary {
  last_sync_at: string | null;
  last_sync_error: string | null;
  remote_total: number | null;
  unknown_rewards: Array<{
    id: string;
    title: string;
    cost: number;
    is_enabled: boolean;
    is_paused: boolean;
  }>;
}

export interface RewardsSettingsResponse {
  wildcard_reward: TwitchRewardConfigDto | null;
  paid_loop_clip_duration_seconds: number;
  sync: RewardsSyncSummary;
  bits_sync: PowerUpSyncSummary;
}

export interface TwitchRewardApi {
  listCustomRewards(db: BetterDatabase): Promise<TwitchCustomReward[]>;
  createCustomReward(
    db: BetterDatabase,
    input: TwitchCustomRewardInput,
  ): Promise<TwitchCustomReward>;
  updateCustomReward(
    db: BetterDatabase,
    rewardId: string,
    input: TwitchCustomRewardInput,
  ): Promise<TwitchCustomReward>;
  deleteCustomReward(db: BetterDatabase, rewardId: string): Promise<void>;
  listRedemptions(
    db: BetterDatabase,
    rewardId: string,
    status?: 'UNFULFILLED' | 'FULFILLED' | 'CANCELED',
  ): Promise<TwitchRewardRedemption[]>;
  updateRedemptionStatus(
    db: BetterDatabase,
    rewardId: string,
    redemptionId: string,
    status: 'FULFILLED' | 'CANCELED',
  ): Promise<void>;
}

export const defaultTwitchRewardApi: TwitchRewardApi = {
  listCustomRewards: listTwitchCustomRewards,
  createCustomReward: createTwitchCustomReward,
  updateCustomReward: updateTwitchCustomReward,
  deleteCustomReward: deleteTwitchCustomReward,
  listRedemptions: listTwitchRewardRedemptions,
  updateRedemptionStatus: updateTwitchRedemptionStatus,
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

function validateRewardTitle(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new HttpError(400, 'Reward title is required.', 'invalid_reward_title');
  }
  const title = raw.trim();
  if (!title) {
    throw new HttpError(400, 'Reward title is required.', 'invalid_reward_title');
  }
  if (title.length > MAX_REWARD_TITLE_LENGTH) {
    throw new HttpError(
      400,
      `Reward title must be at most ${MAX_REWARD_TITLE_LENGTH} characters.`,
      'invalid_reward_title',
    );
  }
  return title;
}

function validateRewardCost(raw: unknown): number {
  const value =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim()
        ? Number(raw)
        : NaN;
  if (
    !Number.isInteger(value) ||
    value < MIN_REWARD_COST ||
    value > MAX_REWARD_COST
  ) {
    throw new HttpError(
      400,
      'Reward cost must be an integer between 1 and 1,000,000,000 points.',
      'invalid_reward_cost',
    );
  }
  return value;
}

function validateRewardDescription(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return '';
  if (typeof raw !== 'string') {
    throw new HttpError(400, 'Invalid reward description.', 'invalid_reward_description');
  }
  const description = raw.trim();
  if (description.length > MAX_REWARD_DESCRIPTION_LENGTH) {
    throw new HttpError(
      400,
      `Reward description must be at most ${MAX_REWARD_DESCRIPTION_LENGTH} characters.`,
      'invalid_reward_description',
    );
  }
  return description;
}

function validateRewardBackgroundColor(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string') {
    throw new HttpError(
      400,
      'Background color must be a hex color like #9147FF.',
      'invalid_reward_background_color',
    );
  }
  const color = raw.trim();
  if (!color) return null;
  if (!REWARD_BACKGROUND_COLOR_PATTERN.test(color)) {
    throw new HttpError(
      400,
      'Background color must be a hex color like #9147FF.',
      'invalid_reward_background_color',
    );
  }
  return color.toUpperCase();
}

function parseOptionalRewardBoolean(
  raw: unknown,
  label: string,
): boolean | undefined {
  if (raw === undefined) return undefined;
  const value = parseBooleanish(raw);
  if (value === undefined) {
    throw new HttpError(400, `Invalid reward ${label} value.`, 'invalid_reward');
  }
  return value;
}

function validateOptionalRewardInteger(
  raw: unknown,
  min: number,
  max: number,
  code: string,
  message: string,
): number | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw === 'string' && !raw.trim()) return null;
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, message, code);
  }
  return value;
}

function resolveRewardFields(
  input: ChannelPointsRewardInput,
  existing: TwitchRewardConfigRow | undefined,
): NormalizedRewardFields {
  const description = validateRewardDescription(input.description);
  const backgroundColor = validateRewardBackgroundColor(input.backgroundColor);
  const globalCooldownSeconds = validateOptionalRewardInteger(
    input.globalCooldownSeconds,
    MIN_GLOBAL_COOLDOWN_SECONDS,
    MAX_GLOBAL_COOLDOWN_SECONDS,
    'invalid_reward_cooldown',
    `Cooldown must be between ${MIN_GLOBAL_COOLDOWN_SECONDS} and ${MAX_GLOBAL_COOLDOWN_SECONDS} seconds.`,
  );
  const maxPerStream = validateOptionalRewardInteger(
    input.maxPerStream,
    MIN_STREAM_LIMIT,
    MAX_STREAM_LIMIT,
    'invalid_reward_limit',
    `Max redemptions per stream must be between ${MIN_STREAM_LIMIT} and ${MAX_STREAM_LIMIT}.`,
  );
  const maxPerUserPerStream = validateOptionalRewardInteger(
    input.maxPerUserPerStream,
    MIN_STREAM_LIMIT,
    MAX_STREAM_LIMIT,
    'invalid_reward_limit',
    `Max redemptions per user per stream must be between ${MIN_STREAM_LIMIT} and ${MAX_STREAM_LIMIT}.`,
  );
  const fields: NormalizedRewardFields = {
    description: description ?? existing?.description ?? '',
    background_color:
      backgroundColor === undefined
        ? existing?.background_color ?? null
        : backgroundColor,
    is_user_input_required:
      input.isUserInputRequired ??
      (existing ? existing.is_user_input_required === 1 : false),
    should_redemptions_skip_request_queue:
      input.shouldRedemptionsSkipRequestQueue ??
      (existing ? existing.should_redemptions_skip_request_queue === 1 : false),
    is_global_cooldown_enabled:
      input.isGlobalCooldownEnabled ??
      (existing ? existing.is_global_cooldown_enabled === 1 : false),
    global_cooldown_seconds:
      globalCooldownSeconds === undefined
        ? existing?.global_cooldown_seconds ?? null
        : globalCooldownSeconds,
    is_max_per_stream_enabled:
      input.isMaxPerStreamEnabled ??
      (existing ? existing.is_max_per_stream_enabled === 1 : false),
    max_per_stream:
      maxPerStream === undefined
        ? existing?.max_per_stream ?? null
        : maxPerStream,
    is_max_per_user_per_stream_enabled:
      input.isMaxPerUserPerStreamEnabled ??
      (existing ? existing.is_max_per_user_per_stream_enabled === 1 : false),
    max_per_user_per_stream:
      maxPerUserPerStream === undefined
        ? existing?.max_per_user_per_stream ?? null
        : maxPerUserPerStream,
  };
  if (
    fields.is_global_cooldown_enabled &&
    fields.global_cooldown_seconds == null
  ) {
    throw new HttpError(
      400,
      'Cooldown seconds are required when cooldown is enabled.',
      'invalid_reward_cooldown',
    );
  }
  if (fields.is_max_per_stream_enabled && fields.max_per_stream == null) {
    throw new HttpError(
      400,
      'Max redemptions per stream is required when the limit is enabled.',
      'invalid_reward_limit',
    );
  }
  if (
    fields.is_max_per_user_per_stream_enabled &&
    fields.max_per_user_per_stream == null
  ) {
    throw new HttpError(
      400,
      'Max redemptions per user per stream is required when the limit is enabled.',
      'invalid_reward_limit',
    );
  }
  return fields;
}

function rewardConfigChanged(
  existing: TwitchRewardConfigRow,
  title: string,
  cost: number,
  enabled: boolean,
  fields: NormalizedRewardFields,
): boolean {
  return (
    existing.title !== title ||
    existing.cost !== cost ||
    (existing.enabled === 1) !== enabled ||
    existing.description !== fields.description ||
    (existing.background_color ?? null) !== fields.background_color ||
    (existing.is_user_input_required === 1) !== fields.is_user_input_required ||
    (existing.should_redemptions_skip_request_queue === 1) !==
      fields.should_redemptions_skip_request_queue ||
    (existing.is_global_cooldown_enabled === 1) !==
      fields.is_global_cooldown_enabled ||
    (existing.global_cooldown_seconds ?? null) !== fields.global_cooldown_seconds ||
    (existing.is_max_per_stream_enabled === 1) !==
      fields.is_max_per_stream_enabled ||
    (existing.max_per_stream ?? null) !== fields.max_per_stream ||
    (existing.is_max_per_user_per_stream_enabled === 1) !==
      fields.is_max_per_user_per_stream_enabled ||
    (existing.max_per_user_per_stream ?? null) !== fields.max_per_user_per_stream
  );
}

function rewardBodyField(
  body: Record<string, unknown>,
  snakeKey: string,
  camelKey: string,
): unknown {
  return body[snakeKey] !== undefined ? body[snakeKey] : body[camelKey];
}

export function parseChannelPointsRewardInput(
  raw: unknown,
): ChannelPointsRewardInput | undefined {
  if (raw === undefined || raw === null) return undefined;
  let value: unknown = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      throw new HttpError(400, 'Invalid reward payload.', 'invalid_reward');
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Invalid reward payload.', 'invalid_reward');
  }
  const body = value as Record<string, unknown>;
  const action = body.action === undefined ? 'save' : body.action;
  if (action !== 'save' && action !== 'remove') {
    throw new HttpError(400, 'Invalid reward action.', 'invalid_reward');
  }
  if (action === 'remove') return { action: 'remove' };
  const enabled = body.enabled === undefined ? true : parseBooleanish(body.enabled);
  if (enabled === undefined) {
    throw new HttpError(400, 'Invalid reward enabled value.', 'invalid_reward');
  }
  return {
    action: 'save',
    enabled,
    title: validateRewardTitle(body.title),
    cost: validateRewardCost(body.cost),
    description: validateRewardDescription(body.description),
    backgroundColor: validateRewardBackgroundColor(
      rewardBodyField(body, 'background_color', 'backgroundColor'),
    ),
    isUserInputRequired: parseOptionalRewardBoolean(
      rewardBodyField(body, 'is_user_input_required', 'isUserInputRequired'),
      'viewer input',
    ),
    shouldRedemptionsSkipRequestQueue: parseOptionalRewardBoolean(
      rewardBodyField(
        body,
        'should_redemptions_skip_request_queue',
        'shouldRedemptionsSkipRequestQueue',
      ),
      'skip queue',
    ),
    isGlobalCooldownEnabled: parseOptionalRewardBoolean(
      rewardBodyField(
        body,
        'is_global_cooldown_enabled',
        'isGlobalCooldownEnabled',
      ),
      'global cooldown',
    ),
    globalCooldownSeconds: validateOptionalRewardInteger(
      rewardBodyField(body, 'global_cooldown_seconds', 'globalCooldownSeconds'),
      MIN_GLOBAL_COOLDOWN_SECONDS,
      MAX_GLOBAL_COOLDOWN_SECONDS,
      'invalid_reward_cooldown',
      `Cooldown must be between ${MIN_GLOBAL_COOLDOWN_SECONDS} and ${MAX_GLOBAL_COOLDOWN_SECONDS} seconds.`,
    ),
    isMaxPerStreamEnabled: parseOptionalRewardBoolean(
      rewardBodyField(body, 'is_max_per_stream_enabled', 'isMaxPerStreamEnabled'),
      'max per stream',
    ),
    maxPerStream: validateOptionalRewardInteger(
      rewardBodyField(body, 'max_per_stream', 'maxPerStream'),
      MIN_STREAM_LIMIT,
      MAX_STREAM_LIMIT,
      'invalid_reward_limit',
      `Max redemptions per stream must be between ${MIN_STREAM_LIMIT} and ${MAX_STREAM_LIMIT}.`,
    ),
    isMaxPerUserPerStreamEnabled: parseOptionalRewardBoolean(
      rewardBodyField(
        body,
        'is_max_per_user_per_stream_enabled',
        'isMaxPerUserPerStreamEnabled',
      ),
      'max per user per stream',
    ),
    maxPerUserPerStream: validateOptionalRewardInteger(
      rewardBodyField(body, 'max_per_user_per_stream', 'maxPerUserPerStream'),
      MIN_STREAM_LIMIT,
      MAX_STREAM_LIMIT,
      'invalid_reward_limit',
      `Max redemptions per user per stream must be between ${MIN_STREAM_LIMIT} and ${MAX_STREAM_LIMIT}.`,
    ),
  };
}

export function parseChannelPointsRewardField(
  body: Record<string, unknown>,
  key = 'channel_points_reward',
): ChannelPointsRewardInput | undefined {
  return parseChannelPointsRewardInput(body[key]);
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

export function getRewardsSyncSummary(db: BetterDatabase): RewardsSyncSummary {
  const totalRaw = appSetting(db, KEY_SYNC_REMOTE_TOTAL);
  let unknown: RewardsSyncSummary['unknown_rewards'] = [];
  try {
    const parsed = JSON.parse(appSetting(db, KEY_SYNC_UNKNOWN) ?? '[]') as unknown;
    if (Array.isArray(parsed)) {
      unknown = parsed.filter(
        (item): item is RewardsSyncSummary['unknown_rewards'][number] =>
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
    remote_total: totalRaw !== null && Number.isFinite(Number(totalRaw)) ? Number(totalRaw) : null,
    unknown_rewards: unknown,
  };
}

function recordSyncError(db: BetterDatabase, message: string): void {
  setAppSetting(db, KEY_SYNC_LAST_ERROR, message);
}

function clearSyncError(db: BetterDatabase): void {
  deleteAppSetting(db, KEY_SYNC_LAST_ERROR);
}

function requireRewardScopes(db: BetterDatabase): void {
  const twitch = getTwitchIntegrationPublic(db);
  if (!twitch.connected) {
    throw new HttpError(
      409,
      'Twitch is not connected. Connect the broadcaster account to manage Channel Points rewards.',
      'twitch_not_connected',
    );
  }
  const missing = twitch.missing_required_scopes;
  if (
    missing.includes(TWITCH_READ_REDEMPTIONS_SCOPE) ||
    missing.includes(TWITCH_MANAGE_REDEMPTIONS_SCOPE)
  ) {
    throw new HttpError(
      409,
      'Reconnect Twitch to grant Channel Points redemption permissions.',
      'twitch_redemptions_scope_missing',
    );
  }
}

function rewardCommandEnabled(db: BetterDatabase, config: TwitchRewardConfigRow): boolean {
  if (config.kind !== 'command' || config.command_id == null) return true;
  const command = getChatCommandDtoById(db, config.command_id);
  return command ? command.enabled : false;
}

function markRewardSyncError(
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
  updateRewardConfig(db, config.id, {
    sync_state: state,
    last_error: message,
  });
  return getRewardConfigDtoById(db, config.id)!;
}

export function getChannelPointsRewardForCommand(
  db: BetterDatabase,
  commandId: number,
): TwitchRewardConfigDto | null {
  const row = getRewardConfigByCommand(db, commandId, 'channel_points');
  return row ? getRewardConfigDtoById(db, row.id) ?? null : null;
}

export function getWildcardChannelPointsReward(
  db: BetterDatabase,
): TwitchRewardConfigDto | null {
  const row = getWildcardRewardConfig(db, 'channel_points');
  return row ? getRewardConfigDtoById(db, row.id) ?? null : null;
}

export function getRewardsSettings(db: BetterDatabase): RewardsSettingsResponse {
  return {
    wildcard_reward: getWildcardChannelPointsReward(db),
    paid_loop_clip_duration_seconds: getPaidLoopClipDurationSeconds(db),
    sync: getRewardsSyncSummary(db),
    bits_sync: getPowerUpSyncSummary(db),
  };
}

export function updatePaidLoopClipDuration(
  db: BetterDatabase,
  raw: unknown,
): number {
  return setPaidLoopClipDurationSeconds(db, raw);
}

export function validatePaidLoopClipDuration(raw: unknown): number {
  return parsePaidLoopClipDurationSeconds(raw);
}

/**
 * Saves or removes a command reward inside the caller's transaction. Remote
 * cleanup must happen before this call when the reward is being removed.
 */
export function saveChannelPointsRewardForCommand(
  db: BetterDatabase,
  commandId: number,
  input: ChannelPointsRewardInput,
): TwitchRewardConfigDto | null {
  const command = getChatCommandDtoById(db, commandId);
  if (!command) {
    throw new HttpError(404, 'Chat command not found.', 'chat_command_not_found');
  }
  if (input.action === 'remove') {
    deleteRewardConfigsForCommand(db, commandId, 'channel_points');
    return null;
  }
  const title = validateRewardTitle(input.title);
  const cost = validateRewardCost(input.cost);
  const enabled = input.enabled ?? true;
  const existing = getRewardConfigByCommand(db, commandId, 'channel_points');
  const fields = resolveRewardFields(input, existing);
  if (existing) {
    const changed = rewardConfigChanged(existing, title, cost, enabled, fields);
    const updated = updateRewardConfig(db, existing.id, {
      title,
      cost,
      enabled,
      ...fields,
      ...(changed ? { sync_state: 'pending', last_error: null } : {}),
    });
    return getRewardConfigDtoById(db, updated.id)!;
  }
  const inserted = insertRewardConfig(db, {
    kind: 'command',
    currency: 'channel_points',
    command_id: commandId,
    title,
    cost,
    enabled,
    ...fields,
    sync_state: 'pending',
  });
  return getRewardConfigDtoById(db, inserted.id)!;
}

export function saveWildcardChannelPointsReward(
  db: BetterDatabase,
  input: ChannelPointsRewardInput,
): TwitchRewardConfigDto | null {
  if (input.action === 'remove') {
    const existing = getWildcardRewardConfig(db, 'channel_points');
    if (existing) deleteRewardConfigById(db, existing.id);
    return null;
  }
  const title = validateRewardTitle(input.title);
  const cost = validateRewardCost(input.cost);
  const enabled = input.enabled ?? true;
  const existing = getWildcardRewardConfig(db, 'channel_points');
  const fields = resolveRewardFields(input, existing);
  if (existing) {
    const changed = rewardConfigChanged(existing, title, cost, enabled, fields);
    const updated = updateRewardConfig(db, existing.id, {
      title,
      cost,
      enabled,
      ...fields,
      ...(changed ? { sync_state: 'pending', last_error: null } : {}),
    });
    return getRewardConfigDtoById(db, updated.id)!;
  }
  const inserted = insertRewardConfig(db, {
    kind: 'wildcard',
    currency: 'channel_points',
    command_id: null,
    title,
    cost,
    enabled,
    ...fields,
    sync_state: 'pending',
  });
  return getRewardConfigDtoById(db, inserted.id)!;
}

function rewardEnabledForTwitch(
  db: BetterDatabase,
  config: TwitchRewardConfigRow,
): boolean {
  return config.enabled === 1 && rewardCommandEnabled(db, config);
}

function rewardApiInput(
  config: TwitchRewardConfigRow,
  enabled: boolean,
): TwitchCustomRewardInput {
  return {
    title: config.title,
    cost: config.cost,
    enabled,
    description: config.description ?? '',
    backgroundColor: config.background_color ?? null,
    isUserInputRequired: config.is_user_input_required === 1,
    shouldRedemptionsSkipRequestQueue:
      config.should_redemptions_skip_request_queue === 1,
    isGlobalCooldownEnabled: config.is_global_cooldown_enabled === 1,
    globalCooldownSeconds: config.global_cooldown_seconds ?? null,
    isMaxPerStreamEnabled: config.is_max_per_stream_enabled === 1,
    maxPerStream: config.max_per_stream ?? null,
    isMaxPerUserPerStreamEnabled:
      config.is_max_per_user_per_stream_enabled === 1,
    maxPerUserPerStream: config.max_per_user_per_stream ?? null,
  };
}

async function syncRewardConfig(
  db: BetterDatabase,
  configId: number,
  remoteById?: Map<string, TwitchCustomReward>,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<TwitchRewardConfigDto | null> {
  let config = getRewardConfigById(db, configId);
  if (!config) return null;
  try {
    requireRewardScopes(db);
    const enabled = rewardEnabledForTwitch(db, config);
    if (config.external_id) {
      if (remoteById && !remoteById.has(config.external_id)) {
        // The reward disappeared on Twitch. Recreate only when it should be enabled.
        if (!config.enabled) {
          config = updateRewardConfig(db, config.id, {
            sync_state: 'pending',
            last_error: null,
          });
          return getRewardConfigDtoById(db, config.id)!;
        }
        const created = await api.createCustomReward(db, rewardApiInput(config, enabled));
        remoteById?.set(created.id, created);
        config = updateRewardConfig(db, config.id, {
          external_id: created.id,
          sync_state: 'synced',
          last_error: null,
        });
        return getRewardConfigDtoById(db, config.id)!;
      }
      const updated = await api.updateCustomReward(
        db,
        config.external_id,
        rewardApiInput(config, enabled),
      );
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
    const created = await api.createCustomReward(db, rewardApiInput(config, enabled));
    remoteById?.set(created.id, created);
    config = updateRewardConfig(db, config.id, {
      external_id: created.id,
      sync_state: 'synced',
      last_error: null,
    });
    return getRewardConfigDtoById(db, config.id)!;
  } catch (err) {
    return markRewardSyncError(db, config, err);
  }
}

export async function syncCommandRewardsWithTwitch(
  db: BetterDatabase,
  commandId: number,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<void> {
  const configs = listRewardConfigs(db, { kind: 'command' }).filter(
    (config) => config.command_id === commandId,
  );
  for (const config of configs) {
    await syncRewardConfig(db, config.id, undefined, api);
  }
  await syncCommandPowerUpsWithTwitch(db, commandId);
}

export async function syncRewardConfigById(
  db: BetterDatabase,
  configId: number,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<TwitchRewardConfigDto | null> {
  return syncRewardConfig(db, configId, undefined, api);
}

export async function syncWildcardRewardWithTwitch(
  db: BetterDatabase,
  configId: number,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<TwitchRewardConfigDto | null> {
  return syncRewardConfig(db, configId, undefined, api);
}

export async function syncAllRewardsWithTwitch(
  db: BetterDatabase,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<RewardsSyncSummary> {
  try {
    requireRewardScopes(db);
    const remote = await api.listCustomRewards(db);
    const remoteById = new Map(remote.map((reward) => [reward.id, reward]));
    const configs = listRewardConfigs(db, { currency: 'channel_points' });
    for (const config of configs) {
      await syncRewardConfig(db, config.id, remoteById, api);
    }
    const knownExternalIds = new Set(
      listRewardConfigs(db, { currency: 'channel_points' })
        .map((config) => config.external_id)
        .filter((id): id is string => Boolean(id)),
    );
    const unknown = Array.from(remoteById.values())
      .filter((reward) => !knownExternalIds.has(reward.id))
      .map((reward) => ({
        id: reward.id,
        title: reward.title,
        cost: reward.cost,
        is_enabled: reward.is_enabled,
        is_paused: reward.is_paused,
      }));
    setAppSetting(db, KEY_SYNC_LAST_AT, new Date().toISOString());
    setAppSetting(db, KEY_SYNC_REMOTE_TOTAL, String(remoteById.size));
    setAppSetting(db, KEY_SYNC_UNKNOWN, JSON.stringify(unknown));
    clearSyncError(db);
    return getRewardsSyncSummary(db);
  } catch (err) {
    recordSyncError(db, err instanceof Error ? err.message : String(err));
    throw err;
  }
}

async function cancelPendingRedemptionsForConfig(
  db: BetterDatabase,
  config: TwitchRewardConfigRow,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<void> {
  const pending = listUnfulfilledRedemptionsForReward(db, config.id);
  for (const redemption of pending) {
    await api.updateRedemptionStatus(
      db,
      redemption.reward_id || config.external_id || '',
      redemption.redemption_id,
      'CANCELED',
    );
    updateRedemption(db, redemption.id, {
      twitch_status: 'CANCELED',
      local_status: 'canceled',
      canceled_at: new Date().toISOString(),
      error: null,
    });
    const queued = cancelPaidQueueItemByRedemptionLocalId(
      db,
      redemption.id,
      'Reward removed',
    );
    if (queued?.status === 'canceled' && queued.started_at) {
      publishBrowserSourceStopForLane(queued.lane_key);
    }
  }
}

export async function removeRewardConfigsRemoteForCommand(
  db: BetterDatabase,
  commandId: number,
  options?: { currency?: RewardCurrency },
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<void> {
  const configs = listRewardConfigs(db, {
    kind: 'command',
    currency: options?.currency,
  }).filter((config) => config.command_id === commandId);
  for (const config of configs) {
    await removeSingleRewardConfigRemote(db, config, api);
  }
}

export async function prepareRewardCleanupForCommandMutation(
  db: BetterDatabase,
  commandId: number | null | undefined,
  chatInput: { action: 'save' | 'remove' } | undefined,
  rewardInput: ChannelPointsRewardInput | undefined,
  powerUpInput?: BitsPowerUpInput,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<void> {
  if (commandId == null) return;
  if (chatInput?.action === 'remove') {
    await removeRewardConfigsRemoteForCommand(db, commandId, undefined, api);
  } else if (rewardInput?.action === 'remove') {
    await removeRewardConfigsRemoteForCommand(
      db,
      commandId,
      { currency: 'channel_points' },
      api,
    );
  } else if (powerUpInput?.action === 'remove') {
    await removePowerUpsRemoteForCommand(db, commandId);
  }
}

export async function removeWildcardRewardRemote(
  db: BetterDatabase,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<void> {
  const config = getWildcardRewardConfig(db, 'channel_points');
  if (config) await removeSingleRewardConfigRemote(db, config, api);
}

async function removeSingleRewardConfigRemote(
  db: BetterDatabase,
  config: TwitchRewardConfigRow,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<void> {
  if (config.currency === 'bits') {
    await removePowerUpConfigRemote(db, config);
    return;
  }
  if (!config.external_id) {
    await cancelPendingRedemptionsForConfig(db, config, api);
    return;
  }
  requireRewardScopes(db);
  await cancelPendingRedemptionsForConfig(db, config, api);
  try {
    await api.deleteCustomReward(db, config.external_id);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) {
      return;
    }
    throw err;
  }
}

export async function handleRewardRedemptionEvent(
  db: BetterDatabase,
  event: TwitchRewardRedemption & { reward?: { id: string; title: string; cost: number } },
): Promise<ChatRewardRedemptionDto | null> {
  if (event.status === 'CANCELED') return null;
  const twitchStatus: 'UNFULFILLED' | 'FULFILLED' =
    event.status === 'FULFILLED' ? 'FULFILLED' : 'UNFULFILLED';
  const rewardId = event.reward?.id ?? event.reward_id;
  if (!rewardId) return null;
  const config = getRewardConfigByExternalId(db, rewardId, 'channel_points');
  if (!config) {
    logger.info(`ignored redemption for unmanaged reward ${rewardId}`);
    return null;
  }
  const existing = getRedemptionByRedemptionId(db, event.id);
  if (existing) return getRedemptionDtoById(db, existing.id) ?? null;

  const command =
    config.kind === 'command' && config.command_id != null
      ? getChatCommandDtoById(db, config.command_id)
      : undefined;
  let localStatus: RedemptionLocalStatus = 'queued';
  let error: string | null = null;
  if (config.kind === 'wildcard') {
    localStatus = 'waiting_for_command';
  } else if (!command) {
    localStatus = 'stale';
    error = 'Command or media no longer exists.';
  } else if (!command.enabled) {
    localStatus = 'stale';
    error = 'Command is disabled.';
  }
  const inserted = insertRedemption(db, {
    redemption_id: event.id,
    reward_config_id: config.id,
    reward_id: rewardId,
    reward_title: event.reward?.title ?? config.title,
    kind: config.kind,
    command_id: command?.id ?? null,
    command_text: command?.command ?? null,
    media_title: command?.media_title ?? null,
    viewer_id: event.user_id,
    viewer_login: event.user_login,
    viewer_name: event.user_name,
    cost: event.reward?.cost ?? config.cost,
    user_input: event.user_input ?? null,
    twitch_status: twitchStatus,
    local_status: localStatus,
    redeemed_at: event.redeemed_at,
    error,
  });
  logChatActivity(db, {
    category: 'reward',
    status: localStatus,
    commandText: command?.command ?? null,
    viewerName: event.user_name ?? event.user_login,
    mediaTitle: command?.media_title ?? null,
    detail: `${config.title} (${event.reward?.cost ?? config.cost} points)`,
  });
  return getRedemptionDtoById(db, inserted.id) ?? null;
}

export async function reconcilePendingRedemptions(
  db: BetterDatabase,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<{ added: number; pending: ChatRewardRedemptionDto[] }> {
  requireRewardScopes(db);
  const configs = listRewardConfigs(db, {
    currency: 'channel_points',
  }).filter((config) => Boolean(config.external_id));
  let added = 0;
  for (const config of configs) {
    const remote = await api.listRedemptions(
      db,
      config.external_id!,
      'UNFULFILLED',
    );
    for (const redemption of remote) {
      const existing = getRedemptionByRedemptionId(db, redemption.id);
      if (existing) continue;
      const command =
        config.kind === 'command' && config.command_id != null
          ? getChatCommandDtoById(db, config.command_id)
          : undefined;
      let localStatus: RedemptionLocalStatus =
        config.kind === 'wildcard' ? 'waiting_for_command' : 'queued';
      let error: string | null = null;
      if (config.kind === 'command') {
        if (!command) {
          localStatus = 'stale';
          error = 'Command or media no longer exists.';
        } else if (!command.enabled) {
          localStatus = 'stale';
          error = 'Command is disabled.';
        }
      }
      insertRedemption(db, {
        redemption_id: redemption.id,
        reward_config_id: config.id,
        reward_id: redemption.reward?.id ?? config.external_id!,
        reward_title: redemption.reward?.title ?? config.title,
        kind: config.kind,
        command_id: command?.id ?? null,
        command_text: command?.command ?? null,
        media_title: command?.media_title ?? null,
        viewer_id: redemption.user_id,
        viewer_login: redemption.user_login,
        viewer_name: redemption.user_name,
        cost: redemption.reward?.cost ?? config.cost,
        user_input: redemption.user_input ?? null,
        twitch_status: 'UNFULFILLED',
        local_status: localStatus,
        redeemed_at: redemption.redeemed_at,
        error,
      });
      added += 1;
    }
  }
  setAppSetting(db, KEY_SYNC_LAST_AT, new Date().toISOString());
  return { added, pending: listPendingRedemptions(db) };
}

export async function cancelPendingRedemption(
  db: BetterDatabase,
  localId: number,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<ChatRewardRedemptionDto> {
  const row = getRedemptionById(db, localId);
  if (!row) {
    throw new HttpError(404, 'Redemption not found.', 'redemption_not_found');
  }
  if (row.twitch_status !== 'UNFULFILLED') {
    throw new HttpError(409, 'Redemption is no longer pending.', 'redemption_not_pending');
  }
  requireRewardScopes(db);
  await api.updateRedemptionStatus(
    db,
    row.reward_id,
    row.redemption_id,
    'CANCELED',
  );
  const updated = updateRedemption(db, row.id, {
    twitch_status: 'CANCELED',
    local_status: 'canceled',
    canceled_at: new Date().toISOString(),
    error: null,
  });
  const queued = cancelPaidQueueItemByRedemptionLocalId(
    db,
    row.id,
    'Redemption canceled',
  );
  if (queued?.status === 'canceled' && queued.started_at) {
    publishBrowserSourceStopForLane(queued.lane_key);
  }
  return getRedemptionDtoById(db, updated.id) ?? rowToDtoFallback(updated);
}

export async function fulfillPendingRedemption(
  db: BetterDatabase,
  localId: number,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<ChatRewardRedemptionDto> {
  const row = getRedemptionById(db, localId);
  if (!row) {
    throw new HttpError(404, 'Redemption not found.', 'redemption_not_found');
  }
  if (row.twitch_status === 'FULFILLED') {
    return getRedemptionDtoById(db, row.id) ?? rowToDtoFallback(row);
  }
  if (row.twitch_status !== 'UNFULFILLED') {
    throw new HttpError(409, 'Redemption is no longer pending.', 'redemption_not_pending');
  }
  requireRewardScopes(db);
  await api.updateRedemptionStatus(
    db,
    row.reward_id,
    row.redemption_id,
    'FULFILLED',
  );
  const updated = updateRedemption(db, row.id, {
    twitch_status: 'FULFILLED',
    local_status: 'completed',
    fulfilled_at: new Date().toISOString(),
    error: null,
  });
  return getRedemptionDtoById(db, updated.id) ?? rowToDtoFallback(updated);
}

function rowToDtoFallback(row: ChatRewardRedemptionRow): ChatRewardRedemptionDto {
  return {
    id: row.id,
    redemption_id: row.redemption_id,
    reward_config_id: row.reward_config_id,
    reward_id: row.reward_id,
    reward_title: row.reward_title,
    kind: row.kind,
    command_id: row.command_id,
    command_text: row.command_text,
    media_title: row.media_title,
    viewer_id: row.viewer_id,
    viewer_login: row.viewer_login,
    viewer_name: row.viewer_name,
    cost: row.cost,
    user_input: row.user_input,
    twitch_status: row.twitch_status,
    local_status: row.local_status,
    consumed_at: row.consumed_at,
    consumed_reason: row.consumed_reason,
    fulfilled_at: row.fulfilled_at,
    canceled_at: row.canceled_at,
    redeemed_at: row.redeemed_at,
    error: row.error,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Reserves the viewer's oldest available wildcard credit for a command blocked
 * by policy (not_eligible/rate_limited). Phase 1C calls this immediately before
 * creating a paid queue item. The redemption stays UNFULFILLED until playback
 * completes.
 */
export function reserveWildcardCreditForBlockedCommand(
  db: BetterDatabase,
  input: {
    viewerId: string;
    commandId: number;
    reason: 'not_eligible' | 'rate_limited';
    mediaTitle?: string | null;
  },
): ChatRewardRedemptionDto | null {
  return db.transaction(() => {
    const command = getChatCommandDtoById(db, input.commandId);
    if (!command) return null;
    const credits = listAvailableWildcardCredits(db, input.viewerId);
    const credit = credits[0];
    if (!credit) return null;
    const updated = updateRedemption(db, credit.id, {
      consumed_at: new Date().toISOString(),
      consumed_reason: input.reason,
      local_status: 'queued',
      command_id: command.id,
      command_text: command.command,
      media_title: input.mediaTitle ?? command.media_title,
      error: null,
    });
    return getRedemptionDtoById(db, updated.id) ?? null;
  })();
}

/**
 * Returns a reserved wildcard credit to the available FIFO pool when the
 * playback failed before starting. Only items still in `queued` are released;
 * later lifecycle states are handled by the paid queue.
 */
export function releaseWildcardCreditReservation(
  db: BetterDatabase,
  redemptionId: string,
): ChatRewardRedemptionDto | null {
  const row = getRedemptionByRedemptionId(db, redemptionId);
  if (
    !row ||
    row.kind !== 'wildcard' ||
    row.twitch_status !== 'UNFULFILLED' ||
    !row.consumed_at ||
    row.local_status !== 'queued'
  ) {
    return row ? getRedemptionDtoById(db, row.id) ?? null : null;
  }
  const updated = updateRedemption(db, row.id, {
    consumed_at: null,
    consumed_reason: null,
    command_id: null,
    command_text: null,
    media_title: null,
    local_status: 'waiting_for_command',
    error: null,
  });
  return getRedemptionDtoById(db, updated.id) ?? null;
}
