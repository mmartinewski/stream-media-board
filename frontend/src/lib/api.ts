import type { VideoCropRect } from './videoCrop';

export interface HealthResponse {
  status: 'ok';
  version: string;
  appData: string;
}

export interface AuthSessionResponse {
  configured: boolean;
  authenticated: boolean;
  csrfToken?: string;
}

export interface LanHelpStatus {
  lan_ips: string[];
  allowed_hosts: string[];
  ca: {
    exists: boolean;
    path: string;
    subject: string | null;
    thumbprint: string | null;
    not_after: string | null;
    download_url: string | null;
  };
  content_panels: Array<{ key: string; name: string }>;
}

export interface SettingsResponse {
  playback_volume: number;
}

export type GiphyContentRating = 'g' | 'pg' | 'pg-13' | 'r';

export interface GiphyIntegrationSettings {
  giphy_api_key_configured: boolean;
  enabled: boolean;
  static_display_seconds: number;
  minimum_display_seconds: number;
  rating: GiphyContentRating;
  customer_id: string | null;
}

export interface MediaSearchAnalyticsUrls {
  onload: string;
  onclick: string;
  onsent: string;
}

export type MediaSearchProvider = 'giphy' | 'imported';

export interface MediaSearchResult {
  provider: MediaSearchProvider;
  externalId: string;
  title: string;
  previewUrl: string;
  playUrl: string;
  width: number;
  height: number;
  isAnimated: boolean;
  tags?: string[];
  analytics?: MediaSearchAnalyticsUrls;
  cached?: boolean;
}

export interface MediaSearchResponse {
  results: MediaSearchResult[];
  pagination: { offset: number; count: number; totalCount: number };
}

export interface MediaSearchPlayResponse {
  status: string;
  playback: 'browser_source';
  connected_clients?: number;
  provider: MediaSearchProvider;
  external_id: string;
  is_animated: boolean;
  cached?: boolean;
}

export interface TwitchRewardConfigDto {
  id: number;
  kind: 'command' | 'wildcard';
  currency: 'channel_points' | 'bits';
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
  sync_state: 'pending' | 'synced' | 'error' | 'unmanaged' | 'missing';
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChannelPointsRewardMutation {
  action: 'save' | 'remove';
  enabled?: boolean;
  title?: string;
  cost?: number;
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
}

export interface BitsPowerUpMutation {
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

export interface ChatRewardRedemptionDto {
  id: number;
  redemption_id: string;
  reward_config_id: number | null;
  reward_id: string;
  reward_title: string;
  kind: 'command' | 'wildcard';
  command_id: number | null;
  command_text: string | null;
  media_title: string | null;
  viewer_id: string;
  viewer_login: string;
  viewer_name: string;
  cost: number;
  user_input: string | null;
  twitch_status: 'UNFULFILLED' | 'FULFILLED' | 'CANCELED';
  local_status:
    | 'queued'
    | 'playing'
    | 'waiting_for_command'
    | 'completed'
    | 'failed'
    | 'canceled'
    | 'stale';
  consumed_at: string | null;
  consumed_reason: string | null;
  fulfilled_at: string | null;
  canceled_at: string | null;
  redeemed_at: string;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatActivityDto {
  id: number;
  created_at: string;
  category: 'command' | 'reward' | 'queue';
  status: string;
  command_text: string | null;
  viewer_name: string | null;
  media_title: string | null;
  detail: string | null;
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

export interface ChatCommandIconsDto {
  command_id: number;
  version: string;
  urls: {
    28: string;
    56: string;
    112: string;
  };
  updated_at: string;
}

export interface ChatCommandDto {
  id: number;
  command: string;
  enabled: boolean;
  media_type: 'clip' | 'gif';
  clip_id: number | null;
  gif_provider: MediaSearchProvider | null;
  gif_external_id: string | null;
  media_title: string;
  clip_type: ClipType | null;
  channel_points_reward?: TwitchRewardConfigDto | null;
  bits_power_up?: TwitchRewardConfigDto | null;
  icons?: ChatCommandIconsDto | null;
  created_at: string;
  updated_at: string;
}

export interface ChatCommandMutation {
  action: 'save' | 'remove';
  command?: string;
  enabled?: boolean;
  auto_generate?: boolean;
}

export interface ChatCommandMediaOption {
  media_type: 'clip' | 'gif';
  clip_id: number | null;
  gif_provider: MediaSearchProvider | null;
  gif_external_id: string | null;
  title: string;
  clip_type: ClipType | null;
  media_kind: 'video' | 'image' | null;
}

export interface ChatCommandListenerStatus {
  state: 'disconnected' | 'connecting' | 'listening' | 'missing_scopes' | 'error';
  last_error: string | null;
  connected_at: string | null;
}

export interface MediaSearchCacheMetadata {
  provider: MediaSearchProvider;
  external_id: string;
  title: string | null;
  provider_tags: string[];
  user_tags: string[];
  cached: boolean;
  chat_command?: ChatCommandDto | null;
}

export type ClipType = 'audio' | 'video';

export interface CategoryRef {
  id: number;
  name: string;
}

export interface ClipDto {
  id: number;
  title: string;
  clip_type: ClipType;
  category: { id: number | null; name: string | null };
  categories: CategoryRef[];
  tags: string;
  thumbnail_cropped_url: string;
  volume: number;
  audio_normalize: number;
  is_favorite: number;
  created_at: string;
  video_orientation?: VideoOrientation | null;
  default_layout_area_id?: number | null;
  stage_category_id?: number | null;
  mirror?: number;
  loop?: number;
  video_crop?: VideoCropRect | null;
  chat_command?: ChatCommandDto | null;
}

export type ClipsSection =
  | { type: 'favorites'; title: 'Favorites'; clips: ClipDto[] }
  | { type: 'category'; category: { id: number | null; name: string }; clips: ClipDto[] };

export interface ClipsResponse {
  sections: ClipsSection[];
  playback_volume: number;
}

export type VideoOrientation = 'landscape' | 'portrait';

export interface PlayClipResponse {
  status: string;
  playback: 'browser_source' | 'local';
  connected_clients?: number;
  warnings?: string[];
  clip_id?: number;
  clip_type?: ClipType;
  stage_category_key?: string;
  stage_category_name?: string;
}

export type AlertKind =
  | 'follow'
  | 'sub'
  | 'sub_prime'
  | 'resub'
  | 'gift_sub'
  | 'gift_bomb'
  | 'pay_it_forward'
  | 'gift_paid_upgrade'
  | 'prime_paid_upgrade'
  | 'cheer'
  | 'raid'
  | 'channel_points'
  | 'hype_train_start'
  | 'hype_train_level'
  | 'hype_train_end';

export interface AlertMediaTriggerBinding {
  media_source: 'clip' | 'gif';
  clip_id?: number;
  gif_provider?: MediaSearchProvider;
  gif_external_id?: string;
  title: string;
  thumbnail_url?: string;
  clip_type?: ClipType;
  is_animated?: boolean;
  updated_at: string;
}

export interface AlertTriggerRow {
  kind: AlertKind;
  label: string;
  icon: string;
  trigger: AlertMediaTriggerBinding | null;
}

export interface AlertTriggersResponse {
  triggers: AlertTriggerRow[];
}

export interface AlertTriggerTestResponse {
  status: string;
  kind: AlertKind;
  playback: {
    status: string;
    playback: 'browser_source';
    connected_clients: number;
    clip_id?: number;
    clip_type?: ClipType;
    provider?: MediaSearchProvider;
    external_id?: string;
    is_animated?: boolean;
  };
}

export interface StreamerBotWebhookEventListItem {
  id: number;
  received_at: string;
  event_type: string | null;
  alert_kind: string | null;
  alert_id: string | null;
  error: string | null;
}

export interface StreamerBotWebhookEventsResponse {
  items: StreamerBotWebhookEventListItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface StreamerBotWebhookEventDetail extends StreamerBotWebhookEventListItem {
  payload: unknown;
  alert: unknown;
}

export interface StreamerBotWebhookEventQuery {
  eventType?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface AdvssStatusResponse {
  path: string;
  connected_clients: number;
}

export interface AdvssSendResponse {
  status: 'ok';
  message: string;
  sent: number;
  connected_clients: number;
}

export interface MacroDto {
  id: number;
  name: string;
  event_message: string;
  sort_order: number;
  thumbnail_original_url?: string | null;
  thumbnail_cropped_url?: string | null;
  thumbnail_crop_meta?: string | null;
  created_at: string;
}

export type ControlWidgetType = 'macro' | 'clip' | 'markdown' | 'gif';

export interface ControlDashboardMacroRef {
  id: number;
  name: string;
  event_message: string;
  thumbnail_cropped_url: string | null;
}

export interface ControlDashboardClipRef {
  id: number;
  title: string;
  clip_type: ClipType;
  thumbnail_cropped_url: string;
}

export interface ControlDashboardGifRef {
  provider: MediaSearchProvider;
  external_id: string;
  title: string;
  preview_url: string;
  is_animated: boolean;
}

export interface ControlDashboardWidget {
  id: number;
  widget_type: ControlWidgetType;
  grid_x: number;
  grid_y: number;
  grid_w: number;
  grid_h: number;
  macro_id: number | null;
  clip_id: number | null;
  gif_provider: string | null;
  gif_external_id: string | null;
  markdown_body: string | null;
  macro?: ControlDashboardMacroRef | null;
  clip?: ControlDashboardClipRef | null;
  gif?: ControlDashboardGifRef | null;
}

export interface ControlDashboardResponse {
  id: number;
  name: string;
  columns: number;
  updated_at: string;
  widgets: ControlDashboardWidget[];
}

export interface ControlDashboardSummary {
  id: number;
  name: string;
  columns: number;
  updated_at: string;
  created_at: string;
}

export interface ControlDashboardListResponse {
  dashboards: ControlDashboardSummary[];
}

export interface ControlDashboardWidgetInput {
  widget_type: ControlWidgetType;
  grid_x: number;
  grid_y: number;
  grid_w: number;
  grid_h: number;
  macro_id?: number | null;
  clip_id?: number | null;
  gif_provider?: string | null;
  gif_external_id?: string | null;
  markdown_body?: string | null;
}

export interface StageCategoryDto {
  id: number;
  key: string;
  name: string;
  color: string;
  sort_order: number;
  is_default: number;
  fade_in_ms: number;
  fade_out_ms: number;
  landscape_area_id: number | null;
  portrait_area_id: number | null;
  area_count: number;
  clip_count: number;
  connected_clients: number;
  created_at?: string;
}

export interface StageCategoryPatch {
  name?: string;
  color?: string;
  fade_in_ms?: number;
  fade_out_ms?: number;
  landscape_area_id?: number | null;
  portrait_area_id?: number | null;
}

export interface LayoutAreaDto {
  id: number;
  stage_category_id: number;
  name: string;
  sort_order: number;
  anchor_vertical: 'top' | 'middle' | 'bottom';
  anchor_horizontal: 'left' | 'center' | 'right';
  margin_top: number;
  margin_right: number;
  margin_bottom: number;
  margin_left: number;
  max_width_percent: number;
  max_height_percent: number;
  is_fullscreen: number;
  created_at?: string;
}

export interface LayoutSettingsResponse {
  layout_area_id_landscape: number | null;
  layout_area_id_portrait: number | null;
  areas: { id: number; name: string }[];
}

export interface BrowserSourceStatusResponse {
  connected_clients: number;
  clients_by_mode: Record<string, number>;
  clients_by_stage_category?: Record<string, number>;
  overlay_paths: Record<string, string>;
  active_todo_list_id?: number | null;
}

export interface CueCustomSoundDto {
  url: string;
  original_name: string;
  mime_type: string;
  updated_at: string;
}

export interface CueSettingsResponse {
  volume: number;
  default_sound_url: string;
  active_sound_url: string;
  custom_sound: CueCustomSoundDto | null;
  cue_page_path: string;
}

export interface PrefetchResponse {
  process_id: string;
  duration_seconds: number;
  audio_url: string;
  video_url?: string;
  thumbnail_url: string;
  source_format: string;
  title?: string;
  media_kind?: ClipType;
  video_width?: number;
  video_height?: number;
  video_fps?: number;
  video_frame_count?: number;
  suggested_orientation?: VideoOrientation;
}

export interface ClipDetail {
  id: number;
  title: string;
  clip_type: ClipType;
  youtube_url: string;
  start_time: string;
  end_time: string;
  category: { id: number | null; name: string | null };
  categories: CategoryRef[];
  tags: string;
  thumbnail_crop_meta: string | null;
  thumbnail_original_url: string;
  thumbnail_cropped_url: string;
  volume: number;
  audio_normalize: number;
  is_favorite: number;
  created_at: string;
  video_width?: number | null;
  video_height?: number | null;
  video_orientation?: VideoOrientation | null;
  default_layout_area_id?: number | null;
  stage_category_id?: number | null;
  mirror?: number;
  loop?: number;
  video_crop?: VideoCropRect | null;
  chat_command?: ChatCommandDto | null;
}

export interface CategorySuggestion {
  id: number;
  name: string;
}

export interface CategorySummary {
  id: number;
  name: string;
  clip_count: number;
  thumbnail_original_url?: string | null;
  thumbnail_cropped_url?: string | null;
  thumbnail_crop_meta?: string | null;
}

export interface CategoryDetail {
  id: number;
  name: string;
  thumbnail_original_url?: string | null;
  thumbnail_cropped_url?: string | null;
  thumbnail_crop_meta?: string | null;
  clip_count?: number;
  message?: string;
}

export interface CategoryClipsResponse {
  category: CategoryRef;
  clips: ClipDto[];
  playback_volume: number;
}

export interface YoutubeSessionResponse {
  connected: boolean;
  cookies_file: string;
  updated_at: string | null;
  login_hint: string;
}

export interface TwitchIntegrationStatus {
  client_id_configured: boolean;
  connected: boolean;
  broadcaster_login: string | null;
  broadcaster_display_name: string | null;
  granted_scopes?: string[];
  required_scopes?: string[];
  missing_required_scopes?: string[];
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

export interface TwitchStreamPreset {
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
  content_panels: import('./contentPanels').TwitchPresetContentPanelMapping[];
  created_at: string;
  updated_at: string;
}

export type TwitchStreamPresetInput = Omit<
  TwitchStreamPreset,
  'id' | 'created_at' | 'updated_at'
>;

export const TWITCH_STREAM_LANGUAGES = [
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
] as const;

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

/** API GETs must never reuse cached JSON (e.g. old versioned thumbnail URLs). */
function withoutGetCache(init?: RequestInit): RequestInit | undefined {
  const method = (init?.method ?? 'GET').toUpperCase();
  return method === 'GET' ? { cache: 'no-store', ...init } : init;
}

function prepareRequestInit(input: RequestInfo, init?: RequestInit): RequestInit {
  const base = withoutGetCache(init) ?? {};
  const method = (base.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const headers = new Headers(base.headers);
  if (MUTATING_METHODS.has(method) && csrfToken && !headers.has('X-CSRF-Token')) {
    headers.set('X-CSRF-Token', csrfToken);
  }
  return {
    ...base,
    headers,
    credentials: base.credentials ?? 'same-origin',
  };
}

function isAuthEndpoint(input: RequestInfo): boolean {
  const url = typeof input === 'string' ? input : input.url;
  try {
    const path = new URL(url, window.location.origin).pathname;
    return path.startsWith('/api/auth/');
  } catch {
    return url.includes('/api/auth/');
  }
}

async function apiFetch(input: RequestInfo, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, prepareRequestInit(input, init));
  if (res.status === 401 && !isAuthEndpoint(input)) {
    window.dispatchEvent(new Event('smb:unauthorized'));
  }
  return res;
}

export class ApiError extends Error {
  status: number;
  code: string | null;

  constructor(message: string, status: number, code: string | null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function readError(res: Response): Promise<ApiError> {
  let detail = '';
  let code: string | null = null;
  try {
    const body = (await res.json()) as { message?: string; error?: string };
    detail = body.message ?? '';
    code = body.error ?? null;
  } catch {
    /* noop */
  }
  return new ApiError(
    detail || `Request failed (${res.status} ${res.statusText})`,
    res.status,
    code,
  );
}

async function request<T>(input: RequestInfo, init?: RequestInit): Promise<T> {
  const res = await apiFetch(input, init);
  if (!res.ok) {
    throw await readError(res);
  }
  return (await res.json()) as T;
}

async function requestBlob(input: RequestInfo, init?: RequestInit): Promise<Blob> {
  const res = await apiFetch(input, init);
  if (!res.ok) {
    throw await readError(res);
  }
  return await res.blob();
}

export const api = {
  health: () => request<HealthResponse>('/api/health'),
  getAuthSession: () => request<AuthSessionResponse>('/api/auth/session'),
  getLanHelpStatus: () => request<LanHelpStatus>('/api/lan/status'),
  setupAuth: (password: string) =>
    request<AuthSessionResponse>('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }),
  loginAuth: (password: string) =>
    request<AuthSessionResponse>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }),
  logoutAuth: () =>
    request<{ authenticated: false }>('/api/auth/logout', { method: 'POST' }),
  changeAuthPassword: (currentPassword: string, newPassword: string) =>
    request<AuthSessionResponse>('/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    }),
  getClips: (search?: string) =>
    request<ClipsResponse>(
      '/api/clips' + (search ? `?search=${encodeURIComponent(search)}` : ''),
    ),
  getCategorySuggestions: (q: string) =>
    request<{ categories: CategorySuggestion[] }>(
      `/api/clips/suggestions/categories?q=${encodeURIComponent(q)}`,
    ),
  getTagSuggestions: (q: string) =>
    request<{ tags: string[] }>(
      `/api/clips/suggestions/tags?q=${encodeURIComponent(q)}`,
    ),
  fetchThumbnailFromUrl: (image_url: string) =>
    requestBlob('/api/thumbnails/fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url }),
    }),
  getYoutubeSession: () => request<YoutubeSessionResponse>('/api/youtube/session'),
  getSettings: () => request<SettingsResponse>('/api/settings'),
  getGiphyIntegration: () => request<GiphyIntegrationSettings>('/api/integrations/giphy'),
  updateGiphyIntegration: (body: {
    api_key?: string;
    enabled?: boolean;
    static_display_seconds?: number;
    minimum_display_seconds?: number;
    rating?: GiphyContentRating;
    remove_api_key?: boolean;
  }) =>
    request<GiphyIntegrationSettings>('/api/integrations/giphy', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  searchMedia: (params: { q?: string; offset?: number; limit?: number; local?: boolean }) => {
    const search = new URLSearchParams();
    if (params.q) search.set('q', params.q);
    if (params.offset != null) search.set('offset', String(params.offset));
    if (params.limit != null) search.set('limit', String(params.limit));
    if (params.local) search.set('local', '1');
    const query = search.toString();
    return request<MediaSearchResponse>(`/api/media-search${query ? `?${query}` : ''}`);
  },
  playMediaSearch: (body: {
    provider: MediaSearchProvider;
    external_id: string;
    layout_area_id?: number;
  }) =>
    request<MediaSearchPlayResponse>('/api/media-search/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  cacheMediaSearch: (body: { provider: 'giphy'; external_id: string }) =>
    request<{ ok: true; cached: boolean; result: MediaSearchResult }>('/api/media-search/cache', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  importMediaGif: (form: FormData) =>
    request<{
      ok: true;
      cached: boolean;
      result: MediaSearchResult;
      chat_command?: ChatCommandDto | null;
    }>('/api/media-search/import', {
      method: 'POST',
      body: form,
    }),
  getMediaSearchCache: (provider: MediaSearchProvider, externalId: string) =>
    request<MediaSearchCacheMetadata>(
      `/api/media-search/cache/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}`,
    ),
  updateMediaSearchCacheTags: (provider: MediaSearchProvider, externalId: string, tags: string[]) =>
    request<{
      ok: true;
      provider: MediaSearchProvider;
      external_id: string;
      provider_tags: string[];
      user_tags: string[];
    }>(`/api/media-search/cache/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}/tags`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tags }),
    }),
  updateMediaSearchCacheMetadata: (
    provider: MediaSearchProvider,
    externalId: string,
    body: {
      title: string;
      tags: string[];
      chat_command?: ChatCommandMutation;
      channel_points_reward?: ChannelPointsRewardMutation;
      bits_power_up?: BitsPowerUpMutation;
    },
  ) =>
    request<{
      ok: true;
      provider: MediaSearchProvider;
      external_id: string;
      title: string;
      provider_tags: string[];
      user_tags: string[];
      chat_command?: ChatCommandDto | null;
    }>(`/api/media-search/cache/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}/metadata`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteMediaSearchCache: (provider: MediaSearchProvider, externalId: string) =>
    request<{ ok: true; provider: MediaSearchProvider; external_id: string }>(
      `/api/media-search/cache/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}`,
      { method: 'DELETE' },
    ),
  sendMediaSearchAnalytics: (url: string) =>
    request<{ ok: true }>('/api/media-search/analytics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    }),
  setVolume: (playback_volume: number) =>
    request<SettingsResponse>('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playback_volume }),
    }),
  stop: (body?: { confirm_paid_stop?: boolean }) =>
    request<{
      status: string;
      playback?: string;
      canceled_paid_items?: number;
      warnings?: string[];
    }>('/api/clips/stop', {
      method: 'POST',
      ...(body
        ? {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {}),
    }),
  prefetchYoutube: (youtube_url: string) =>
    request<PrefetchResponse>('/api/clips/prefetch/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ youtube_url }),
    }),
  prefetchYoutubeVideo: (youtube_url: string) =>
    request<PrefetchResponse>('/api/clips/prefetch/video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ youtube_url }),
    }),
  prefetchMp3Url: (audio_url: string) =>
    request<PrefetchResponse>('/api/clips/prefetch/mp3-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio_url }),
    }),
  prefetchMp3File: (audio: File) => {
    const form = new FormData();
    form.append('audio', audio);
    return request<PrefetchResponse>('/api/clips/prefetch/mp3-file', {
      method: 'POST',
      body: form,
    });
  },
  prefetchVideoFile: (video: File) => {
    const form = new FormData();
    form.append('video', video);
    return request<PrefetchResponse>('/api/clips/prefetch/video-file', {
      method: 'POST',
      body: form,
    });
  },
  stageClipAudio: (id: number) =>
    request<PrefetchResponse>(`/api/clips/${id}/stage-audio`, { method: 'POST' }),
  stageClipVideo: (id: number) =>
    request<PrefetchResponse>(`/api/clips/${id}/stage-video`, { method: 'POST' }),
  getStagingPreviewUrl: (body: {
    process_id: string;
    start_time: string;
    end_time: string;
    audio_normalize?: boolean;
  }) => {
    const params = new URLSearchParams({
      start_time: body.start_time,
      end_time: body.end_time,
      audio_normalize: body.audio_normalize === false ? '0' : '1',
    });
    return `/api/staging/${encodeURIComponent(body.process_id)}/preview?${params.toString()}`;
  },
  getClip: (id: number) => request<ClipDetail>(`/api/clips/${id}`),
  createClip: (form: FormData) =>
    request<{ id: number; message: string; chat_command?: ChatCommandDto | null }>(
      '/api/clips',
      {
        method: 'POST',
        body: form,
      },
    ),
  updateClip: (id: number, form: FormData) =>
    request<{ id: number; message: string; chat_command?: ChatCommandDto | null }>(
      `/api/clips/${id}`,
      {
        method: 'PUT',
        body: form,
      },
    ),
  playClip: (id: number, body?: { layout_area_id?: number }) =>
    request<PlayClipResponse>(`/api/clips/${id}/play`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    }),
  getStageCategories: () =>
    request<{ categories: StageCategoryDto[] }>('/api/stage-categories'),
  getStageCategoryByKey: (key: string) =>
    request<StageCategoryDto>(`/api/stage-categories/by-key/${encodeURIComponent(key)}`),
  createStageCategory: (body: { name: string; copy_from_id?: number | null }) =>
    request<StageCategoryDto>('/api/stage-categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateStageCategory: (id: number, body: StageCategoryPatch) =>
    request<StageCategoryDto>(`/api/stage-categories/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteStageCategory: (id: number) =>
    request<{ status: string; id: number }>(`/api/stage-categories/${id}`, {
      method: 'DELETE',
    }),
  getLayoutAreas: (stageCategoryId?: number) =>
    request<{ areas: LayoutAreaDto[] }>(
      '/api/layout-areas' +
        (stageCategoryId != null ? `?stage_category_id=${stageCategoryId}` : ''),
    ),
  getLayoutSettings: () => request<LayoutSettingsResponse>('/api/layout-areas/settings'),
  updateLayoutSettings: (body: {
    layout_area_id_landscape?: number | null;
    layout_area_id_portrait?: number | null;
  }) =>
    request<LayoutSettingsResponse>('/api/layout-areas/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  createLayoutArea: (body: Omit<LayoutAreaDto, 'id' | 'created_at'>) =>
    request<LayoutAreaDto>('/api/layout-areas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateLayoutArea: (id: number, body: Omit<LayoutAreaDto, 'id' | 'created_at'>) =>
    request<LayoutAreaDto>(`/api/layout-areas/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteLayoutArea: (id: number) =>
    request<{ status: string; id: number }>(`/api/layout-areas/${id}`, {
      method: 'DELETE',
    }),
  restoreLayoutAreaDefaults: (stageCategoryId?: number) =>
    request<{ areas: LayoutAreaDto[] }>('/api/layout-areas/restore-defaults', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        stageCategoryId != null ? { stage_category_id: stageCategoryId } : {},
      ),
    }),
  getBrowserSourceStatus: () =>
    request<BrowserSourceStatusResponse>('/api/browser-source/status'),
  getCueSettings: () => request<CueSettingsResponse>('/api/cue'),
  updateCueSettings: (body: { volume: number }) =>
    request<CueSettingsResponse>('/api/cue/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  uploadCueSound: (sound: File) => {
    const form = new FormData();
    form.append('sound', sound);
    return request<CueSettingsResponse>('/api/cue/sound', {
      method: 'POST',
      body: form,
    });
  },
  deleteCueSound: () =>
    request<CueSettingsResponse>('/api/cue/sound', { method: 'DELETE' }),
  testCueSound: () =>
    request<{ status: string; connected_cue_clients: number }>('/api/cue/test', {
      method: 'POST',
    }),
  getClipAudioDownloadUrl: (id: number) => `/api/clips/${id}/audio?download=1`,
  getClipVideoDownloadUrl: (id: number) => `/api/clips/${id}/video?download=1`,
  getCategories: () =>
    request<{ categories: CategorySummary[] }>('/api/categories'),
  getCategory: (id: number) => request<CategoryDetail>(`/api/categories/${id}`),
  getCategoryClips: (id: number, search?: string) =>
    request<CategoryClipsResponse>(
      `/api/categories/${id}/clips` +
        (search ? `?search=${encodeURIComponent(search)}` : ''),
    ),
  renameCategory: (id: number, name: string) =>
    request<CategoryDetail & { message: string }>(`/api/categories/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }),
  updateCategory: (id: number, body: FormData) =>
    request<CategoryDetail & { message: string }>(`/api/categories/${id}`, {
      method: 'PUT',
      body,
    }),
  updateClipMetadata: (
    id: number,
    body: {
      title: string;
      categories: string[];
      tags: string;
      default_layout_area_id?: number | null;
      stage_category_id?: number;
      loop?: boolean;
      chat_command?: ChatCommandMutation;
      channel_points_reward?: ChannelPointsRewardMutation;
      bits_power_up?: BitsPowerUpMutation;
    },
  ) =>
    request<{ id: number; message: string; chat_command?: ChatCommandDto | null }>(
      `/api/clips/${id}/metadata`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    ),
  setFavorite: (id: number, is_favorite: boolean) =>
    request<{ id: number; is_favorite: number }>(`/api/clips/${id}/favorite`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_favorite }),
    }),
  updateClipVolume: (id: number, volume: number) =>
    request<{ id: number; volume: number }>(`/api/clips/${id}/volume`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ volume }),
    }),
  deleteClip: (id: number) =>
    request<{ status: 'deleted'; id: number }>(`/api/clips/${id}`, {
      method: 'DELETE',
    }),
  getTodoLists: () =>
    request<import('./todoOverlay').TodoListsIndexResponse>('/api/todo-lists'),
  getTodoList: (id: number) =>
    request<import('./todoOverlay').TodoListDetailDto>(`/api/todo-lists/${id}`),
  createTodoList: (body: import('./todoOverlay').TodoListInput) =>
    request<import('./todoOverlay').TodoListDetailDto>('/api/todo-lists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateTodoList: (id: number, body: import('./todoOverlay').TodoListInput) =>
    request<import('./todoOverlay').TodoListDetailDto>(`/api/todo-lists/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteTodoList: (id: number) =>
    request<{ status: string; id: number }>(`/api/todo-lists/${id}`, {
      method: 'DELETE',
    }),
  showTodoList: (id: number) =>
    request<{ status: string; active_todo_list_id: number }>(
      `/api/todo-lists/${id}/show`,
      { method: 'POST' },
    ),
  hideTodoList: () =>
    request<{ status: string; active_todo_list_id: number | null }>(
      '/api/todo-lists/hide',
      { method: 'POST' },
    ),
  createTodoGroup: (
    listId: number,
    body: { title: string; sort_order?: number; column_id?: number },
  ) =>
    request<import('./todoOverlay').TodoGroupDto>(`/api/todo-lists/${listId}/groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  createTodoColumn: (listId: number, body?: { sort_order?: number }) =>
    request<import('./todoOverlay').TodoColumnDto>(`/api/todo-lists/${listId}/columns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    }),
  updateTodoColumn: (
    listId: number,
    columnId: number,
    body: { sort_order?: number; visible?: boolean },
  ) =>
    request<import('./todoOverlay').TodoColumnDto>(
      `/api/todo-lists/${listId}/columns/${columnId}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    ),
  deleteTodoColumn: (listId: number, columnId: number) =>
    request<{ status: string; id: number }>(
      `/api/todo-lists/${listId}/columns/${columnId}`,
      { method: 'DELETE' },
    ),
  updateTodoGroup: (
    listId: number,
    groupId: number,
    body: { title?: string; sort_order?: number; column_id?: number; visible?: boolean },
  ) =>
    request<import('./todoOverlay').TodoGroupDto>(
      `/api/todo-lists/${listId}/groups/${groupId}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    ),
  deleteTodoGroup: (listId: number, groupId: number) =>
    request<{ status: string; id: number }>(
      `/api/todo-lists/${listId}/groups/${groupId}`,
      { method: 'DELETE' },
    ),
  createTodoItem: (
    listId: number,
    groupId: number,
    body: { title: string; sort_order?: number; completed?: boolean },
  ) =>
    request<import('./todoOverlay').TodoItemDto>(
      `/api/todo-lists/${listId}/groups/${groupId}/items`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    ),
  updateTodoItem: (
    listId: number,
    itemId: number,
    body: { title?: string; sort_order?: number; completed?: boolean; group_id?: number },
  ) =>
    request<import('./todoOverlay').TodoItemDto>(
      `/api/todo-lists/${listId}/items/${itemId}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    ),
  deleteTodoItem: (listId: number, itemId: number) =>
    request<{ status: string; id: number }>(
      `/api/todo-lists/${listId}/items/${itemId}`,
      { method: 'DELETE' },
    ),
  uploadTodoBackground: (id: number, file: File) => {
    const form = new FormData();
    form.append('background', file);
    return request<import('./todoOverlay').TodoListDetailDto>(
      `/api/todo-lists/${id}/background`,
      { method: 'POST', body: form },
    );
  },
  deleteTodoBackground: (id: number) =>
    request<import('./todoOverlay').TodoListDetailDto>(`/api/todo-lists/${id}/background`, {
      method: 'DELETE',
    }),
  uploadTodoGroupThumbnail: (listId: number, groupId: number, file: File) => {
    const form = new FormData();
    form.append('thumbnail', file);
    return request<import('./todoOverlay').TodoGroupDto>(
      `/api/todo-lists/${listId}/groups/${groupId}/thumbnail`,
      { method: 'POST', body: form },
    );
  },
  deleteTodoGroupThumbnail: (listId: number, groupId: number) =>
    request<import('./todoOverlay').TodoGroupDto>(
      `/api/todo-lists/${listId}/groups/${groupId}/thumbnail`,
      { method: 'DELETE' },
    ),
  uploadTodoItemThumbnail: (listId: number, itemId: number, file: File) => {
    const form = new FormData();
    form.append('thumbnail', file);
    return request<import('./todoOverlay').TodoItemDto>(
      `/api/todo-lists/${listId}/items/${itemId}/thumbnail`,
      { method: 'POST', body: form },
    );
  },
  deleteTodoItemThumbnail: (listId: number, itemId: number) =>
    request<import('./todoOverlay').TodoItemDto>(
      `/api/todo-lists/${listId}/items/${itemId}/thumbnail`,
      { method: 'DELETE' },
    ),
  getChatCommands: (search?: string) =>
    request<{ commands: ChatCommandDto[] }>(
      '/api/chat-commands' + (search ? `?search=${encodeURIComponent(search)}` : ''),
    ),
  createChatCommand: (body: {
    media: {
      type: 'clip';
      clip_id: number;
    } | {
      type: 'gif';
      gif_provider: MediaSearchProvider;
      gif_external_id: string;
    };
    command?: string;
    enabled?: boolean;
    auto_generate?: boolean;
    channel_points_reward?: ChannelPointsRewardMutation;
    bits_power_up?: BitsPowerUpMutation;
  }) =>
    request<{ command: ChatCommandDto }>('/api/chat-commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateChatCommand: (
    id: number,
    body: {
      command?: string;
      enabled?: boolean;
      channel_points_reward?: ChannelPointsRewardMutation;
      bits_power_up?: BitsPowerUpMutation;
    },
  ) =>
    request<{ command: ChatCommandDto }>(`/api/chat-commands/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteChatCommand: (id: number) =>
    request<{ status: 'deleted'; id: number }>(`/api/chat-commands/${id}`, {
      method: 'DELETE',
    }),
  getChatCommandIcons: (id: number) =>
    request<{ icons: ChatCommandIconsDto | null }>(
      `/api/chat-commands/${id}/icons`,
    ),
  saveChatCommandIcons: (id: number, form: FormData) =>
    request<{ icons: ChatCommandIconsDto; command?: ChatCommandDto | null }>(
      `/api/chat-commands/${id}/icons`,
      { method: 'PUT', body: form },
    ),
  getChatCommandMediaOptions: (kind: 'clip' | 'gif', search?: string) => {
    const params = new URLSearchParams({ kind });
    if (search?.trim()) params.set('q', search.trim());
    return request<{ options: ChatCommandMediaOption[] }>(
      `/api/chat-commands/media-options?${params.toString()}`,
    );
  },
  getChatCommandsStatus: () =>
    request<{ twitch: TwitchIntegrationStatus; listener: ChatCommandListenerStatus }>(
      '/api/chat-commands/status',
    ),
  getRewardSettings: () =>
    request<RewardsSettingsResponse>('/api/chat-commands/rewards/settings'),
  updateRewardSettings: (body: {
    wildcard_reward?: ChannelPointsRewardMutation;
    paid_loop_clip_duration_seconds?: number;
  }) =>
    request<RewardsSettingsResponse>('/api/chat-commands/rewards/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  resyncRewards: () =>
    request<RewardsSettingsResponse>('/api/chat-commands/rewards/resync', {
      method: 'POST',
    }),
  getPendingRedemptions: () =>
    request<{ redemptions: ChatRewardRedemptionDto[] }>(
      '/api/chat-commands/redemptions/pending',
    ),
  reconcileRedemptions: () =>
    request<{ added: number; redemptions: ChatRewardRedemptionDto[] }>(
      '/api/chat-commands/redemptions/reconcile',
      { method: 'POST' },
    ),
  cancelRedemption: (id: number) =>
    request<{ redemption: ChatRewardRedemptionDto }>(
      `/api/chat-commands/redemptions/${id}/cancel`,
      { method: 'POST' },
    ),
  getChatActivity: (limit = 30) =>
    request<{ activity: ChatActivityDto[] }>(
      `/api/chat-commands/activity?limit=${limit}`,
    ),
  getTwitchStatus: () =>
    request<TwitchIntegrationStatus>('/api/integrations/twitch/status'),
  updateTwitchConfig: (body: {
    client_id?: string;
    client_secret?: string;
    remove_client_secret?: boolean;
  }) =>
    request<TwitchIntegrationStatus>('/api/integrations/twitch/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  getTwitchAuthUrl: (returnTo?: string) => {
    const query = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : '';
    return request<{ url: string }>(`/api/integrations/twitch/auth-url${query}`);
  },
  startTwitchDeviceAuth: () =>
    request<{
      user_code: string;
      verification_uri: string;
      expires_in: number;
      interval: number;
    }>('/api/integrations/twitch/device/start', { method: 'POST' }),
  pollTwitchDeviceAuth: () =>
    request<
      | { status: 'pending' }
      | { status: 'slow_down'; interval: number }
      | { status: 'error'; message: string }
      | ({ status: 'connected' } & TwitchIntegrationStatus)
    >('/api/integrations/twitch/device/poll', { method: 'POST' }),
  twitchLogout: () =>
    request<{ ok: true }>('/api/integrations/twitch/logout', { method: 'POST' }),
  searchTwitchCategories: (q: string) =>
    request<{ categories: TwitchCategoryResult[] }>(
      `/api/integrations/twitch/categories/search?q=${encodeURIComponent(q)}`,
    ),
  searchTwitchTags: (q: string, gameId?: string) => {
    const params = new URLSearchParams({ q });
    if (gameId) params.set('game_id', gameId);
    return request<{ tags: string[] }>(`/api/integrations/twitch/tags/search?${params.toString()}`);
  },
  getTwitchContentLabels: () =>
    request<{ labels: TwitchContentClassificationLabel[] }>(
      '/api/integrations/twitch/content-labels',
    ),
  getTwitchLockedContentLabels: (gameId: string) =>
    request<{ locked: string[] }>(
      `/api/integrations/twitch/content-labels/locked?game_id=${encodeURIComponent(gameId)}`,
    ),
  getContentItems: () =>
    request<{ items: import('./contentPanels').ContentItemDto[] }>('/api/content-items'),
  getContentItem: (id: number) =>
    request<import('./contentPanels').ContentItemDto>(`/api/content-items/${id}`),
  createContentItem: (body: import('./contentPanels').ContentItemInput) =>
    request<import('./contentPanels').ContentItemDto>('/api/content-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateContentItem: (id: number, body: import('./contentPanels').ContentItemInput) =>
    request<import('./contentPanels').ContentItemDto>(`/api/content-items/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteContentItem: (id: number) =>
    request<{ status: string; id: number }>(`/api/content-items/${id}`, {
      method: 'DELETE',
    }),
  duplicateContentItem: (id: number) =>
    request<import('./contentPanels').ContentItemDto>(`/api/content-items/${id}/duplicate`, {
      method: 'POST',
    }),
  uploadContentBackground: (id: number, file: File) => {
    const form = new FormData();
    form.append('background', file);
    return request<import('./contentPanels').ContentItemDto>(
      `/api/content-items/${id}/background`,
      { method: 'POST', body: form },
    );
  },
  deleteContentBackground: (id: number) =>
    request<import('./contentPanels').ContentItemDto>(`/api/content-items/${id}/background`, {
      method: 'DELETE',
    }),
  getContentPanels: () =>
    request<{ panels: import('./contentPanels').ContentPanelDto[] }>('/api/content-panels'),
  createContentPanel: (body: import('./contentPanels').ContentPanelInput) =>
    request<import('./contentPanels').ContentPanelDto>('/api/content-panels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateContentPanel: (id: number, body: import('./contentPanels').ContentPanelInput) =>
    request<import('./contentPanels').ContentPanelDto>(`/api/content-panels/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteContentPanel: (id: number) =>
    request<{ status: string; id: number }>(`/api/content-panels/${id}`, {
      method: 'DELETE',
    }),
  showContentOnPanel: (id: number, contentId: number | null) =>
    request<import('./contentPanels').ContentPanelDto>(`/api/content-panels/${id}/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content_id: contentId }),
    }),
  resetContentPanelDefault: (id: number) =>
    request<import('./contentPanels').ContentPanelDto>(
      `/api/content-panels/${id}/reset-default`,
      { method: 'POST' },
    ),
  getContentPanelSnapshot: (key: string) =>
    request<import('./contentPanels').ContentPanelSnapshot>(
      `/api/content-panels/by-key/${encodeURIComponent(key)}`,
    ),
  getContentFonts: () =>
    request<{ fonts: import('./contentPanels').ContentFontDto[] }>('/api/content-fonts'),
  ensureContentFont: (family: string) =>
    request<import('./contentPanels').ContentFontDto>('/api/content-fonts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ family }),
    }),
  getTwitchPresets: () =>
    request<{ presets: TwitchStreamPreset[] }>('/api/integrations/twitch/presets'),
  createTwitchPreset: (body: TwitchStreamPresetInput) =>
    request<TwitchStreamPreset>('/api/integrations/twitch/presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateTwitchPreset: (id: number, body: TwitchStreamPresetInput) =>
    request<TwitchStreamPreset>(`/api/integrations/twitch/presets/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteTwitchPreset: (id: number) =>
    request<{ status: string; id: number }>(`/api/integrations/twitch/presets/${id}`, {
      method: 'DELETE',
    }),
  duplicateTwitchPreset: (id: number) =>
    request<TwitchStreamPreset>(`/api/integrations/twitch/presets/${id}/duplicate`, {
      method: 'POST',
    }),
  applyTwitchPreset: (id: number) =>
    request<{ ok: true; preset: TwitchStreamPreset }>(
      `/api/integrations/twitch/presets/${id}/apply`,
      { method: 'POST' },
    ),
  getAlertTriggers: () => request<AlertTriggersResponse>('/api/alerts/triggers'),
  setAlertTrigger: (
    kind: AlertKind,
    body:
      | { media_source: 'clip'; clip_id: number }
      | { media_source: 'gif'; gif_provider: MediaSearchProvider; gif_external_id: string },
  ) =>
    request<AlertTriggerRow>(`/api/alerts/triggers/${encodeURIComponent(kind)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteAlertTrigger: (kind: AlertKind) =>
    request<{ status: string; kind: AlertKind }>(
      `/api/alerts/triggers/${encodeURIComponent(kind)}`,
      { method: 'DELETE' },
    ),
  testAlertTrigger: (kind: AlertKind) =>
    request<{ status: string; kind: AlertKind; playback: unknown }>(
      `/api/alerts/triggers/${encodeURIComponent(kind)}/test`,
      { method: 'POST' },
    ),
  getStreamerBotWebhookEvents: (query: StreamerBotWebhookEventQuery = {}) => {
    const params = new URLSearchParams();
    if (query.eventType) params.set('eventType', query.eventType);
    if (query.from) params.set('from', query.from);
    if (query.to) params.set('to', query.to);
    if (query.limit != null) params.set('limit', String(query.limit));
    if (query.offset != null) params.set('offset', String(query.offset));
    const qs = params.toString();
    return request<StreamerBotWebhookEventsResponse>(
      `/api/webhooks/streamerbot/events${qs ? `?${qs}` : ''}`,
    );
  },
  getStreamerBotWebhookEvent: (id: number) =>
    request<StreamerBotWebhookEventDetail>(`/api/webhooks/streamerbot/events/${id}`),
  getStreamerBotWebhookEventTypes: () =>
    request<{ eventTypes: string[] }>('/api/webhooks/streamerbot/event-types'),
  getAdvssStatus: () => request<AdvssStatusResponse>('/api/advss/status'),
  sendAdvssMessage: (message: string) =>
    request<AdvssSendResponse>('/api/advss/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    }),
  getMacros: () => request<{ macros: MacroDto[] }>('/api/macros'),
  getMacro: (id: number) => request<MacroDto>(`/api/macros/${id}`),
  createMacro: (body: FormData) =>
    request<MacroDto>('/api/macros', {
      method: 'POST',
      body,
    }),
  updateMacro: (id: number, body: FormData) =>
    request<MacroDto>(`/api/macros/${id}`, {
      method: 'PUT',
      body,
    }),
  deleteMacro: (id: number) =>
    request<{ status: string; id: number }>(`/api/macros/${id}`, {
      method: 'DELETE',
    }),
  getControlDashboards: () =>
    request<ControlDashboardListResponse>('/api/control-dashboard'),
  createControlDashboard: (body?: { name?: string }) =>
    request<ControlDashboardSummary>('/api/control-dashboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    }),
  getControlDashboard: (id: number) =>
    request<ControlDashboardResponse>(`/api/control-dashboard/${id}`),
  duplicateControlDashboard: (id: number, body?: { name?: string }) =>
    request<ControlDashboardSummary>(`/api/control-dashboard/${id}/duplicate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    }),
  updateControlDashboard: (id: number, body: { name?: string; columns?: number }) =>
    request<ControlDashboardSummary>(`/api/control-dashboard/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteControlDashboard: (id: number) =>
    request<{ status: string; id: number }>(`/api/control-dashboard/${id}`, {
      method: 'DELETE',
    }),
  saveControlDashboard: (id: number, widgets: ControlDashboardWidgetInput[]) =>
    request<ControlDashboardResponse>(`/api/control-dashboard/${id}/widgets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ widgets }),
    }),
};
