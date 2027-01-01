import type { TwitchPresetContentPanelMapping } from './contentPanelTypes.js';

export interface TwitchIntegrationConfigPublic {
  client_id_configured: boolean;
  connected: boolean;
  broadcaster_login: string | null;
  broadcaster_display_name: string | null;
  granted_scopes: string[];
  required_scopes: string[];
  missing_required_scopes: string[];
}

export interface TwitchIntegrationConfigUpdate {
  client_id?: string;
  client_secret?: string;
  remove_client_secret?: boolean;
}

export interface TwitchCategoryResult {
  id: string;
  name: string;
  box_art_url: string;
}

export interface TwitchContentClassificationLabel {
  id: string;
  name: string;
  description: string;
}

export interface TwitchChannelInfo {
  broadcaster_id: string;
  broadcaster_login: string;
  broadcaster_name: string;
  broadcaster_language: string;
  game_id: string;
  game_name: string;
  title: string;
  tags: string[];
  content_classification_labels: string[];
  is_branded_content: boolean;
}

export interface TwitchStreamPresetDto {
  id: number;
  name: string;
  sort_order: number;
  title: string;
  game_id: string;
  game_name: string;
  game_box_art_url: string;
  tags: string[];
  broadcaster_language: string;
  content_classification_labels: string[];
  is_branded_content: boolean;
  content_panels: TwitchPresetContentPanelMapping[];
  created_at: string;
  updated_at: string;
}

export interface TwitchStreamPresetInput {
  name: string;
  sort_order?: number;
  title: string;
  game_id: string;
  game_name: string;
  game_box_art_url?: string;
  tags: string[];
  broadcaster_language: string;
  content_classification_labels: string[];
  is_branded_content: boolean;
  content_panels: TwitchPresetContentPanelMapping[];
}

export interface TwitchChannelUpdatePayload {
  title?: string;
  game_id?: string;
  tags?: string[];
  broadcaster_language?: string;
  content_classification_labels?: Array<{ id: string; is_enabled: boolean }>;
  is_branded_content?: boolean;
}

export const TWITCH_BROADCAST_SCOPE = 'channel:manage:broadcast';
export const TWITCH_CHAT_SCOPE = 'user:read:chat';
export const TWITCH_READ_REDEMPTIONS_SCOPE = 'channel:read:redemptions';
export const TWITCH_MANAGE_REDEMPTIONS_SCOPE = 'channel:manage:redemptions';
export const TWITCH_MANAGE_POWER_UPS_SCOPE = 'channel:manage:power_ups';
export const TWITCH_BITS_READ_SCOPE = 'bits:read';

/** Scopes the SMB currently requires when connecting the broadcaster account. */
export const TWITCH_REQUIRED_SCOPES: readonly string[] = [
  TWITCH_BROADCAST_SCOPE,
  TWITCH_CHAT_SCOPE,
  TWITCH_READ_REDEMPTIONS_SCOPE,
  TWITCH_MANAGE_REDEMPTIONS_SCOPE,
  TWITCH_MANAGE_POWER_UPS_SCOPE,
  TWITCH_BITS_READ_SCOPE,
];

export const TWITCH_REQUIRED_SCOPES_STRING = TWITCH_REQUIRED_SCOPES.join(' ');

export const TWITCH_STREAM_LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'pt', label: 'Português' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'ru', label: 'Русский' },
  { code: 'zh', label: '中文' },
  { code: 'other', label: 'Other' },
];
