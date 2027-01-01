-- Canonical v1 schema. See section 5 of the technical specification.
-- Kept idempotent so it can run on successive startups.

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    thumbnail_original_path TEXT,
    thumbnail_cropped_path TEXT,
    thumbnail_crop_meta TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS clip_categories (
    clip_id INTEGER NOT NULL,
    category_id INTEGER NOT NULL,
    PRIMARY KEY (clip_id, category_id),
    FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS clips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    youtube_url TEXT NOT NULL,
    start_time TEXT NOT NULL,            -- HH:MM:SS.mmm format (see section 6.2)
    end_time TEXT NOT NULL,              -- HH:MM:SS.mmm format (see section 6.2)
    category_id INTEGER,
    tags TEXT,
    thumbnail_original_path TEXT NOT NULL,
    thumbnail_cropped_path TEXT NOT NULL,
    thumbnail_crop_meta TEXT,
    audio_path TEXT NOT NULL,
    clip_type TEXT NOT NULL DEFAULT 'audio',
    video_path TEXT,
    video_width INTEGER,
    video_height INTEGER,
    video_orientation TEXT,
    default_layout_area_id INTEGER,
    stage_category_id INTEGER,            -- playback surface; NULL only for audio clips
    video_crop_meta TEXT,                 -- normalized display crop JSON; NULL = full frame
    mirror INTEGER NOT NULL DEFAULT 0,    -- playback-only horizontal mirror; file untouched
    loop INTEGER NOT NULL DEFAULT 0,      -- repeat video until stopped or replaced
    volume INTEGER NOT NULL DEFAULT 75,
    audio_normalize INTEGER NOT NULL DEFAULT 0,
    audio_fade INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

INSERT OR IGNORE INTO app_settings(key, value) VALUES ('playback_volume', '75');

CREATE TABLE IF NOT EXISTS twitch_stream_presets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL DEFAULT '',
    game_id TEXT NOT NULL DEFAULT '',
    game_name TEXT NOT NULL DEFAULT '',
    game_box_art_url TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    broadcaster_language TEXT NOT NULL DEFAULT 'pt',
    content_classification_labels TEXT NOT NULL DEFAULT '[]',
    is_branded_content INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS alert_media_triggers (
    alert_kind TEXT PRIMARY KEY,
    media_source TEXT NOT NULL CHECK (media_source IN ('clip', 'gif')),
    clip_id INTEGER REFERENCES clips(id) ON DELETE SET NULL,
    gif_provider TEXT,
    gif_external_id TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS streamerbot_webhook_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    received_at TEXT NOT NULL,
    event_type TEXT,
    alert_kind TEXT,
    alert_id TEXT,
    error TEXT,
    payload_json TEXT NOT NULL,
    alert_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_streamerbot_webhook_events_received_at
    ON streamerbot_webhook_events(received_at DESC);

CREATE INDEX IF NOT EXISTS idx_streamerbot_webhook_events_event_type
    ON streamerbot_webhook_events(event_type);

CREATE TABLE IF NOT EXISTS macros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    event_message TEXT NOT NULL,
    thumbnail_original_path TEXT,
    thumbnail_cropped_path TEXT,
    thumbnail_crop_meta TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS control_dashboards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL DEFAULT 'Painel',
    columns INTEGER NOT NULL DEFAULT 12,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS control_dashboard_widgets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dashboard_id INTEGER NOT NULL,
    widget_type TEXT NOT NULL CHECK (widget_type IN ('macro', 'clip', 'markdown', 'gif')),
    grid_x INTEGER NOT NULL DEFAULT 0,
    grid_y INTEGER NOT NULL DEFAULT 0,
    grid_w INTEGER NOT NULL DEFAULT 2,
    grid_h INTEGER NOT NULL DEFAULT 2,
    macro_id INTEGER,
    clip_id INTEGER,
    gif_provider TEXT,
    gif_external_id TEXT,
    markdown_body TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (dashboard_id) REFERENCES control_dashboards(id) ON DELETE CASCADE,
    FOREIGN KEY (macro_id) REFERENCES macros(id) ON DELETE SET NULL,
    FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS app_auth (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    password_updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    csrf_token TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_app_sessions_token_hash ON app_sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_app_sessions_expires_at ON app_sessions(expires_at);

CREATE TABLE IF NOT EXISTS security_audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    event TEXT NOT NULL,
    ip TEXT,
    detail TEXT
);

CREATE TABLE IF NOT EXISTS chat_commands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    command TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    clip_id INTEGER,
    gif_provider TEXT,
    gif_external_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (clip_id IS NOT NULL AND gif_provider IS NULL AND gif_external_id IS NULL)
        OR
        (clip_id IS NULL AND gif_provider IS NOT NULL AND gif_external_id IS NOT NULL)
    ),
    FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE,
    FOREIGN KEY (gif_provider, gif_external_id)
        REFERENCES media_search_cache(provider, external_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_commands_command
    ON chat_commands(command COLLATE NOCASE);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_commands_clip
    ON chat_commands(clip_id) WHERE clip_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_commands_gif
    ON chat_commands(gif_provider, gif_external_id) WHERE gif_provider IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_command_icons (
    command_id INTEGER PRIMARY KEY,
    file_28 TEXT NOT NULL,
    file_56 TEXT NOT NULL,
    file_112 TEXT NOT NULL,
    version TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (command_id) REFERENCES chat_commands(id) ON DELETE CASCADE
);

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

CREATE TABLE IF NOT EXISTS paid_playback_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lane_key TEXT NOT NULL,
    stage_category_id INTEGER,
    redemption_local_id INTEGER,
    redemption_id TEXT,
    command_id INTEGER,
    media_source TEXT NOT NULL CHECK (media_source IN ('clip', 'gif')),
    clip_id INTEGER,
    gif_provider TEXT,
    gif_external_id TEXT,
    media_title TEXT,
    viewer_id TEXT,
    viewer_login TEXT,
    viewer_name TEXT,
    cost INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'channel_points'
        CHECK (currency IN ('channel_points', 'bits')),
    status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'playing', 'completed', 'failed', 'canceled')),
    playback_token TEXT UNIQUE,
    redeemed_at TEXT NOT NULL,
    enqueued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TEXT,
    completed_at TEXT,
    canceled_at TEXT,
    max_display_duration_sec INTEGER,
    expected_duration_ms INTEGER,
    watchdog_at INTEGER,
    error TEXT,
    credit_released INTEGER NOT NULL DEFAULT 0 CHECK (credit_released IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (redemption_local_id)
        REFERENCES chat_reward_redemptions(id) ON DELETE SET NULL,
    FOREIGN KEY (command_id) REFERENCES chat_commands(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_paid_queue_redemption
    ON paid_playback_queue(redemption_local_id)
    WHERE redemption_local_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_paid_queue_playing_single
    ON paid_playback_queue(status)
    WHERE status = 'playing';
CREATE INDEX IF NOT EXISTS idx_paid_queue_lane_status
    ON paid_playback_queue(lane_key, status, redeemed_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_paid_queue_bits_redemption
    ON paid_playback_queue(redemption_id)
    WHERE currency = 'bits' AND redemption_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    category TEXT NOT NULL CHECK (category IN ('command', 'reward', 'queue')),
    status TEXT NOT NULL,
    command_text TEXT,
    viewer_name TEXT,
    media_title TEXT,
    detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_chat_activity_created
    ON chat_activity_log(id DESC);
