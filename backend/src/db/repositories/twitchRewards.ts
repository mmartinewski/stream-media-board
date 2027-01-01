import type { Database as BetterDatabase } from 'better-sqlite3';

export type RewardKind = 'command' | 'wildcard';
export type RewardCurrency = 'channel_points' | 'bits';
export type RewardSyncState = 'pending' | 'synced' | 'error' | 'unmanaged' | 'missing';

export interface TwitchRewardConfigRow {
  id: number;
  kind: RewardKind;
  currency: RewardCurrency;
  command_id: number | null;
  external_id: string | null;
  title: string;
  cost: number;
  bits: number | null;
  enabled: number;
  description: string;
  background_color: string | null;
  is_user_input_required: number;
  should_redemptions_skip_request_queue: number;
  is_global_cooldown_enabled: number;
  global_cooldown_seconds: number | null;
  is_max_per_stream_enabled: number;
  max_per_stream: number | null;
  is_max_per_user_per_stream_enabled: number;
  max_per_user_per_stream: number | null;
  sync_state: RewardSyncState;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface TwitchRewardConfigDto {
  id: number;
  kind: RewardKind;
  currency: RewardCurrency;
  command_id: number | null;
  external_id: string | null;
  title: string;
  cost: number;
  bits: number | null;
  enabled: boolean;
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
  sync_state: RewardSyncState;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export type RedemptionTwitchStatus = 'UNFULFILLED' | 'FULFILLED' | 'CANCELED';
export type RedemptionLocalStatus =
  | 'queued'
  | 'playing'
  | 'waiting_for_command'
  | 'completed'
  | 'failed'
  | 'canceled'
  | 'stale';

export interface ChatRewardRedemptionRow {
  id: number;
  redemption_id: string;
  reward_config_id: number | null;
  reward_id: string;
  reward_title: string;
  kind: RewardKind;
  command_id: number | null;
  command_text: string | null;
  media_title: string | null;
  viewer_id: string;
  viewer_login: string;
  viewer_name: string;
  cost: number;
  user_input: string | null;
  twitch_status: RedemptionTwitchStatus;
  local_status: RedemptionLocalStatus;
  consumed_at: string | null;
  consumed_reason: string | null;
  fulfilled_at: string | null;
  canceled_at: string | null;
  redeemed_at: string;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatRewardRedemptionDto {
  id: number;
  redemption_id: string;
  reward_config_id: number | null;
  reward_id: string;
  reward_title: string;
  kind: RewardKind;
  command_id: number | null;
  command_text: string | null;
  media_title: string | null;
  viewer_id: string;
  viewer_login: string;
  viewer_name: string;
  cost: number;
  user_input: string | null;
  twitch_status: RedemptionTwitchStatus;
  local_status: RedemptionLocalStatus;
  consumed_at: string | null;
  consumed_reason: string | null;
  fulfilled_at: string | null;
  canceled_at: string | null;
  redeemed_at: string;
  error: string | null;
  created_at: string;
  updated_at: string;
}

function ensureRewardColumn(
  db: BetterDatabase,
  column: string,
  definition: string,
): void {
  const columns = db.prepare('PRAGMA table_info(twitch_reward_configs)').all() as Array<{
    name: string;
  }>;
  if (columns.some((entry) => entry.name === column)) return;
  db.exec(`ALTER TABLE twitch_reward_configs ADD COLUMN ${column} ${definition}`);
}

export function ensureTwitchRewardsSchema(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS twitch_reward_configs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK (kind IN ('command', 'wildcard')),
      currency TEXT NOT NULL DEFAULT 'channel_points'
        CHECK (currency IN ('channel_points', 'bits')),
      command_id INTEGER,
      external_id TEXT,
      title TEXT NOT NULL,
      cost INTEGER NOT NULL DEFAULT 1 CHECK (cost >= 1 AND cost <= 1000000000),
      bits INTEGER,
      enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
      description TEXT NOT NULL DEFAULT '',
      background_color TEXT,
      is_user_input_required INTEGER NOT NULL DEFAULT 0 CHECK (is_user_input_required IN (0, 1)),
      should_redemptions_skip_request_queue INTEGER NOT NULL DEFAULT 0
        CHECK (should_redemptions_skip_request_queue IN (0, 1)),
      is_global_cooldown_enabled INTEGER NOT NULL DEFAULT 0
        CHECK (is_global_cooldown_enabled IN (0, 1)),
      global_cooldown_seconds INTEGER,
      is_max_per_stream_enabled INTEGER NOT NULL DEFAULT 0
        CHECK (is_max_per_stream_enabled IN (0, 1)),
      max_per_stream INTEGER,
      is_max_per_user_per_stream_enabled INTEGER NOT NULL DEFAULT 0
        CHECK (is_max_per_user_per_stream_enabled IN (0, 1)),
      max_per_user_per_stream INTEGER,
      sync_state TEXT NOT NULL DEFAULT 'pending'
        CHECK (sync_state IN ('pending', 'synced', 'error', 'unmanaged', 'missing')),
      last_error TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK (
        (kind = 'wildcard' AND command_id IS NULL)
        OR (kind = 'command' AND command_id IS NOT NULL)
      ),
      FOREIGN KEY (command_id) REFERENCES chat_commands(id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_reward_configs_command_currency
      ON twitch_reward_configs(command_id, currency)
      WHERE kind = 'command' AND command_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_reward_configs_wildcard_currency
      ON twitch_reward_configs(currency)
      WHERE kind = 'wildcard';
    CREATE INDEX IF NOT EXISTS idx_reward_configs_external_id
      ON twitch_reward_configs(external_id);

    CREATE TABLE IF NOT EXISTS chat_reward_redemptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      redemption_id TEXT NOT NULL UNIQUE,
      reward_config_id INTEGER,
      reward_id TEXT NOT NULL,
      reward_title TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL CHECK (kind IN ('command', 'wildcard')),
      command_id INTEGER,
      command_text TEXT,
      media_title TEXT,
      viewer_id TEXT NOT NULL,
      viewer_login TEXT NOT NULL,
      viewer_name TEXT NOT NULL,
      cost INTEGER NOT NULL DEFAULT 0,
      user_input TEXT,
      twitch_status TEXT NOT NULL DEFAULT 'UNFULFILLED'
        CHECK (twitch_status IN ('UNFULFILLED', 'FULFILLED', 'CANCELED')),
      local_status TEXT NOT NULL DEFAULT 'queued'
        CHECK (local_status IN (
          'queued', 'playing', 'waiting_for_command', 'completed', 'failed', 'canceled', 'stale'
        )),
      consumed_at TEXT,
      consumed_reason TEXT,
      fulfilled_at TEXT,
      canceled_at TEXT,
      redeemed_at TEXT NOT NULL,
      error TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (reward_config_id)
        REFERENCES twitch_reward_configs(id) ON DELETE SET NULL,
      FOREIGN KEY (command_id) REFERENCES chat_commands(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_reward_redemptions_pending
      ON chat_reward_redemptions(twitch_status, redeemed_at);
    CREATE INDEX IF NOT EXISTS idx_reward_redemptions_reward
      ON chat_reward_redemptions(reward_config_id, twitch_status);
  `);

  ensureRewardColumn(db, 'description', "TEXT NOT NULL DEFAULT ''");
  ensureRewardColumn(db, 'background_color', 'TEXT');
  ensureRewardColumn(db, 'is_user_input_required', 'INTEGER NOT NULL DEFAULT 0');
  ensureRewardColumn(
    db,
    'should_redemptions_skip_request_queue',
    'INTEGER NOT NULL DEFAULT 0',
  );
  ensureRewardColumn(db, 'is_global_cooldown_enabled', 'INTEGER NOT NULL DEFAULT 0');
  ensureRewardColumn(db, 'global_cooldown_seconds', 'INTEGER');
  ensureRewardColumn(db, 'is_max_per_stream_enabled', 'INTEGER NOT NULL DEFAULT 0');
  ensureRewardColumn(db, 'max_per_stream', 'INTEGER');
  ensureRewardColumn(
    db,
    'is_max_per_user_per_stream_enabled',
    'INTEGER NOT NULL DEFAULT 0',
  );
  ensureRewardColumn(db, 'max_per_user_per_stream', 'INTEGER');
}

function configRowToDto(row: TwitchRewardConfigRow): TwitchRewardConfigDto {
  return {
    id: row.id,
    kind: row.kind,
    currency: row.currency,
    command_id: row.command_id,
    external_id: row.external_id,
    title: row.title,
    cost: row.cost,
    bits: row.bits,
    enabled: row.enabled === 1,
    description: row.description ?? '',
    background_color: row.background_color ?? null,
    is_user_input_required: row.is_user_input_required === 1,
    should_redemptions_skip_request_queue:
      row.should_redemptions_skip_request_queue === 1,
    is_global_cooldown_enabled: row.is_global_cooldown_enabled === 1,
    global_cooldown_seconds: row.global_cooldown_seconds ?? null,
    is_max_per_stream_enabled: row.is_max_per_stream_enabled === 1,
    max_per_stream: row.max_per_stream ?? null,
    is_max_per_user_per_stream_enabled:
      row.is_max_per_user_per_stream_enabled === 1,
    max_per_user_per_stream: row.max_per_user_per_stream ?? null,
    sync_state: row.sync_state,
    last_error: row.last_error,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function toRedemptionDto(row: ChatRewardRedemptionRow): ChatRewardRedemptionDto {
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

export function getRewardConfigById(
  db: BetterDatabase,
  id: number,
): TwitchRewardConfigRow | undefined {
  return db.prepare('SELECT * FROM twitch_reward_configs WHERE id = ?').get(id) as
    | TwitchRewardConfigRow
    | undefined;
}

export function getRewardConfigDtoById(
  db: BetterDatabase,
  id: number,
): TwitchRewardConfigDto | undefined {
  const row = getRewardConfigById(db, id);
  return row ? configRowToDto(row) : undefined;
}

export function listRewardConfigs(
  db: BetterDatabase,
  options?: { currency?: RewardCurrency; kind?: RewardKind },
): TwitchRewardConfigRow[] {
  const where: string[] = [];
  const params: string[] = [];
  if (options?.currency) {
    where.push('currency = ?');
    params.push(options.currency);
  }
  if (options?.kind) {
    where.push('kind = ?');
    params.push(options.kind);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return db
    .prepare(`SELECT * FROM twitch_reward_configs ${whereSql} ORDER BY id ASC`)
    .all(...params) as TwitchRewardConfigRow[];
}

export function listRewardConfigDtos(
  db: BetterDatabase,
  options?: { currency?: RewardCurrency; kind?: RewardKind },
): TwitchRewardConfigDto[] {
  return listRewardConfigs(db, options).map(configRowToDto);
}

export function getRewardConfigByCommand(
  db: BetterDatabase,
  commandId: number,
  currency: RewardCurrency = 'channel_points',
): TwitchRewardConfigRow | undefined {
  return db
    .prepare(
      `SELECT * FROM twitch_reward_configs
       WHERE kind = 'command' AND command_id = ? AND currency = ?`,
    )
    .get(commandId, currency) as TwitchRewardConfigRow | undefined;
}

export function getChannelPointsRewardDtoForCommand(
  db: BetterDatabase,
  commandId: number,
): TwitchRewardConfigDto | null {
  const row = getRewardConfigByCommand(db, commandId, 'channel_points');
  return row ? configRowToDto(row) : null;
}

export function getBitsPowerUpDtoForCommand(
  db: BetterDatabase,
  commandId: number,
): TwitchRewardConfigDto | null {
  const row = getRewardConfigByCommand(db, commandId, 'bits');
  return row ? configRowToDto(row) : null;
}

export function getWildcardRewardConfig(
  db: BetterDatabase,
  currency: RewardCurrency = 'channel_points',
): TwitchRewardConfigRow | undefined {
  return db
    .prepare(
      `SELECT * FROM twitch_reward_configs
       WHERE kind = 'wildcard' AND currency = ?`,
    )
    .get(currency) as TwitchRewardConfigRow | undefined;
}

export function getRewardConfigByExternalId(
  db: BetterDatabase,
  externalId: string,
  currency: RewardCurrency = 'channel_points',
): TwitchRewardConfigRow | undefined {
  return db
    .prepare(
      'SELECT * FROM twitch_reward_configs WHERE external_id = ? AND currency = ?',
    )
    .get(externalId, currency) as TwitchRewardConfigRow | undefined;
}

export function insertRewardConfig(
  db: BetterDatabase,
  input: {
    kind: RewardKind;
    currency: RewardCurrency;
    command_id: number | null;
    external_id?: string | null;
    title: string;
    cost: number;
    bits?: number | null;
    enabled: boolean;
    description?: string;
    background_color?: string | null;
    is_user_input_required?: boolean;
    should_redemptions_skip_request_queue?: boolean;
    is_global_cooldown_enabled?: boolean;
    global_cooldown_seconds?: number | null;
    is_max_per_stream_enabled?: boolean;
    max_per_stream?: number | null;
    is_max_per_user_per_stream_enabled?: boolean;
    max_per_user_per_stream?: number | null;
    sync_state?: RewardSyncState;
    last_error?: string | null;
  },
): TwitchRewardConfigRow {
  const result = db
    .prepare(
      `INSERT INTO twitch_reward_configs (
         kind, currency, command_id, external_id, title, cost, bits, enabled,
         description, background_color, is_user_input_required,
         should_redemptions_skip_request_queue, is_global_cooldown_enabled,
         global_cooldown_seconds, is_max_per_stream_enabled, max_per_stream,
         is_max_per_user_per_stream_enabled, max_per_user_per_stream,
         sync_state, last_error
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.kind,
      input.currency,
      input.command_id,
      input.external_id ?? null,
      input.title,
      input.cost,
      input.bits ?? null,
      input.enabled ? 1 : 0,
      input.description ?? '',
      input.background_color ?? null,
      input.is_user_input_required ? 1 : 0,
      input.should_redemptions_skip_request_queue ? 1 : 0,
      input.is_global_cooldown_enabled ? 1 : 0,
      input.global_cooldown_seconds ?? null,
      input.is_max_per_stream_enabled ? 1 : 0,
      input.max_per_stream ?? null,
      input.is_max_per_user_per_stream_enabled ? 1 : 0,
      input.max_per_user_per_stream ?? null,
      input.sync_state ?? 'pending',
      input.last_error ?? null,
    );
  return getRewardConfigById(db, Number(result.lastInsertRowid))!;
}

export function updateRewardConfig(
  db: BetterDatabase,
  id: number,
  input: {
    title?: string;
    cost?: number;
    bits?: number | null;
    enabled?: boolean;
    description?: string;
    background_color?: string | null;
    is_user_input_required?: boolean;
    should_redemptions_skip_request_queue?: boolean;
    is_global_cooldown_enabled?: boolean;
    global_cooldown_seconds?: number | null;
    is_max_per_stream_enabled?: boolean;
    max_per_stream?: number | null;
    is_max_per_user_per_stream_enabled?: boolean;
    max_per_user_per_stream?: number | null;
    external_id?: string | null;
    sync_state?: RewardSyncState;
    last_error?: string | null;
  },
): TwitchRewardConfigRow {
  const current = getRewardConfigById(db, id);
  if (!current) throw new Error('reward_config_not_found');
  db.prepare(
    `UPDATE twitch_reward_configs SET
       title = ?, cost = ?, bits = ?, enabled = ?, description = ?,
       background_color = ?, is_user_input_required = ?,
       should_redemptions_skip_request_queue = ?,
       is_global_cooldown_enabled = ?, global_cooldown_seconds = ?,
       is_max_per_stream_enabled = ?, max_per_stream = ?,
       is_max_per_user_per_stream_enabled = ?, max_per_user_per_stream = ?,
       external_id = ?, sync_state = ?, last_error = ?,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(
    input.title ?? current.title,
    input.cost ?? current.cost,
    input.bits === undefined ? current.bits : input.bits,
    input.enabled === undefined ? current.enabled : input.enabled ? 1 : 0,
    input.description === undefined ? current.description : input.description,
    input.background_color === undefined
      ? current.background_color
      : input.background_color,
    input.is_user_input_required === undefined
      ? current.is_user_input_required
      : input.is_user_input_required
        ? 1
        : 0,
    input.should_redemptions_skip_request_queue === undefined
      ? current.should_redemptions_skip_request_queue
      : input.should_redemptions_skip_request_queue
        ? 1
        : 0,
    input.is_global_cooldown_enabled === undefined
      ? current.is_global_cooldown_enabled
      : input.is_global_cooldown_enabled
        ? 1
        : 0,
    input.global_cooldown_seconds === undefined
      ? current.global_cooldown_seconds
      : input.global_cooldown_seconds,
    input.is_max_per_stream_enabled === undefined
      ? current.is_max_per_stream_enabled
      : input.is_max_per_stream_enabled
        ? 1
        : 0,
    input.max_per_stream === undefined ? current.max_per_stream : input.max_per_stream,
    input.is_max_per_user_per_stream_enabled === undefined
      ? current.is_max_per_user_per_stream_enabled
      : input.is_max_per_user_per_stream_enabled
        ? 1
        : 0,
    input.max_per_user_per_stream === undefined
      ? current.max_per_user_per_stream
      : input.max_per_user_per_stream,
    input.external_id === undefined ? current.external_id : input.external_id,
    input.sync_state ?? current.sync_state,
    input.last_error === undefined ? current.last_error : input.last_error,
    id,
  );
  return getRewardConfigById(db, id)!;
}

export function deleteRewardConfigById(db: BetterDatabase, id: number): boolean {
  return (
    db.prepare('DELETE FROM twitch_reward_configs WHERE id = ?').run(id).changes > 0
  );
}

export function deleteRewardConfigsForCommand(
  db: BetterDatabase,
  commandId: number,
  currency?: RewardCurrency,
): void {
  if (currency) {
    db.prepare(
      `DELETE FROM twitch_reward_configs
       WHERE kind = 'command' AND command_id = ? AND currency = ?`,
    ).run(commandId, currency);
  } else {
    db.prepare(
      `DELETE FROM twitch_reward_configs WHERE kind = 'command' AND command_id = ?`,
    ).run(commandId);
  }
}

export function getRedemptionByRedemptionId(
  db: BetterDatabase,
  redemptionId: string,
): ChatRewardRedemptionRow | undefined {
  return db
    .prepare('SELECT * FROM chat_reward_redemptions WHERE redemption_id = ?')
    .get(redemptionId) as ChatRewardRedemptionRow | undefined;
}

export function getRedemptionById(
  db: BetterDatabase,
  id: number,
): ChatRewardRedemptionRow | undefined {
  return db
    .prepare('SELECT * FROM chat_reward_redemptions WHERE id = ?')
    .get(id) as ChatRewardRedemptionRow | undefined;
}

export function insertRedemption(
  db: BetterDatabase,
  input: {
    redemption_id: string;
    reward_config_id: number | null;
    reward_id: string;
    reward_title: string;
    kind: RewardKind;
    command_id: number | null;
    command_text: string | null;
    media_title: string | null;
    viewer_id: string;
    viewer_login: string;
    viewer_name: string;
    cost: number;
    user_input: string | null;
    twitch_status: RedemptionTwitchStatus;
    local_status: RedemptionLocalStatus;
    redeemed_at: string;
    error?: string | null;
  },
): ChatRewardRedemptionRow {
  const result = db
    .prepare(
      `INSERT INTO chat_reward_redemptions (
         redemption_id, reward_config_id, reward_id, reward_title, kind,
         command_id, command_text, media_title, viewer_id, viewer_login,
         viewer_name, cost, user_input, twitch_status, local_status, redeemed_at,
         error
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.redemption_id,
      input.reward_config_id,
      input.reward_id,
      input.reward_title,
      input.kind,
      input.command_id,
      input.command_text,
      input.media_title,
      input.viewer_id,
      input.viewer_login,
      input.viewer_name,
      input.cost,
      input.user_input,
      input.twitch_status,
      input.local_status,
      input.redeemed_at,
      input.error ?? null,
    );
  return getRedemptionById(db, Number(result.lastInsertRowid))!;
}

export function updateRedemption(
  db: BetterDatabase,
  id: number,
  input: {
    twitch_status?: RedemptionTwitchStatus;
    local_status?: RedemptionLocalStatus;
    consumed_at?: string | null;
    consumed_reason?: string | null;
    fulfilled_at?: string | null;
    canceled_at?: string | null;
    error?: string | null;
    command_id?: number | null;
    command_text?: string | null;
    media_title?: string | null;
    reward_config_id?: number | null;
  },
): ChatRewardRedemptionRow {
  const current = getRedemptionById(db, id);
  if (!current) throw new Error('reward_redemption_not_found');
  db.prepare(
    `UPDATE chat_reward_redemptions SET
       twitch_status = ?, local_status = ?, consumed_at = ?, consumed_reason = ?,
       fulfilled_at = ?, canceled_at = ?, error = ?, command_id = ?,
       command_text = ?, media_title = ?, reward_config_id = ?,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(
    input.twitch_status ?? current.twitch_status,
    input.local_status ?? current.local_status,
    input.consumed_at === undefined ? current.consumed_at : input.consumed_at,
    input.consumed_reason === undefined ? current.consumed_reason : input.consumed_reason,
    input.fulfilled_at === undefined ? current.fulfilled_at : input.fulfilled_at,
    input.canceled_at === undefined ? current.canceled_at : input.canceled_at,
    input.error === undefined ? current.error : input.error,
    input.command_id === undefined ? current.command_id : input.command_id,
    input.command_text === undefined ? current.command_text : input.command_text,
    input.media_title === undefined ? current.media_title : input.media_title,
    input.reward_config_id === undefined
      ? current.reward_config_id
      : input.reward_config_id,
    id,
  );
  return getRedemptionById(db, id)!;
}

export function listPendingRedemptions(
  db: BetterDatabase,
): ChatRewardRedemptionDto[] {
  const rows = db
    .prepare(
      `SELECT * FROM chat_reward_redemptions
       WHERE twitch_status = 'UNFULFILLED'
       ORDER BY redeemed_at ASC, id ASC`,
    )
    .all() as ChatRewardRedemptionRow[];
  return rows.map(toRedemptionDto);
}

export function listUnfulfilledRedemptionsForReward(
  db: BetterDatabase,
  rewardConfigId: number,
): ChatRewardRedemptionRow[] {
  return db
    .prepare(
      `SELECT * FROM chat_reward_redemptions
       WHERE reward_config_id = ? AND twitch_status = 'UNFULFILLED'
       ORDER BY redeemed_at ASC, id ASC`,
    )
    .all(rewardConfigId) as ChatRewardRedemptionRow[];
}

export function listAvailableWildcardCredits(
  db: BetterDatabase,
  viewerId: string,
): ChatRewardRedemptionRow[] {
  return db
    .prepare(
      `SELECT r.* FROM chat_reward_redemptions r
       LEFT JOIN twitch_reward_configs c ON c.id = r.reward_config_id
       WHERE r.kind = 'wildcard'
         AND r.viewer_id = ?
         AND r.twitch_status = 'UNFULFILLED'
         AND r.consumed_at IS NULL
         AND r.reward_config_id IS NOT NULL
         AND c.currency = 'channel_points'
       ORDER BY r.redeemed_at ASC, r.id ASC`,
    )
    .all(viewerId) as ChatRewardRedemptionRow[];
}

export function getRedemptionDtoById(
  db: BetterDatabase,
  id: number,
): ChatRewardRedemptionDto | undefined {
  const row = getRedemptionById(db, id);
  return row ? toRedemptionDto(row) : undefined;
}

export function redemptionRowToDto(
  row: ChatRewardRedemptionRow,
): ChatRewardRedemptionDto {
  return toRedemptionDto(row);
}
