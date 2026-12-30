import { HttpError } from '../middleware/errorHandler.js';

export type ContentLayerEffect = 'none' | 'drop' | 'typewriter' | 'slam';
export type HorizontalAnchor = 'left' | 'center' | 'right';
export type VerticalAnchor = 'top' | 'middle' | 'bottom';
export type TextAlign = 'left' | 'center' | 'right';
export type ContentPanelOrigin = 'default' | 'manual' | 'preset';

export interface ContentTextLayer {
  id: string;
  text: string;
  effect: ContentLayerEffect;
  font_family: string;
  font_size: number;
  x_percent: number;
  y_percent: number;
  anchor_horizontal: HorizontalAnchor;
  anchor_vertical: VerticalAnchor;
  text_align: TextAlign;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  shadow: boolean;
  shadow_color: string;
  shadow_opacity: number;
  shadow_offset_x: number;
  shadow_offset_y: number;
  shadow_blur: number;
  loop_seconds: number;
  stagger_seconds: number;
}

export interface ContentFontRef {
  family: string;
  slug: string;
}

export interface ContentItemDto {
  id: number;
  name: string;
  background_url: string | null;
  background_version: string | null;
  layers: ContentTextLayer[];
  created_at: string;
  updated_at: string;
}

export interface ContentItemInput {
  name: string;
  layers: ContentTextLayer[];
}

export interface ContentPanelDto {
  id: number;
  name: string;
  key: string;
  default_content_id: number | null;
  default_content_name: string | null;
  current_content_id: number | null;
  current_content_name: string | null;
  current_origin: ContentPanelOrigin | null;
  current_preset_id: number | null;
  sort_order: number;
  connected_clients: number;
  url_path: string;
  created_at: string;
  updated_at: string;
}

export interface ContentPanelOverlayContent {
  id: number;
  name: string;
  background_url: string | null;
  layers: ContentTextLayer[];
  fonts: ContentFontRef[];
}

export interface ContentPanelSnapshot {
  type: 'content_panel';
  revision: string;
  panel: { id: number; key: string; name: string };
  content: ContentPanelOverlayContent | null;
}

export interface ContentPanelInput {
  name: string;
  default_content_id: number | null;
  sort_order: number;
}

export interface TwitchPresetContentPanelMapping {
  panel_id: number;
  content_id: number;
}

const EFFECTS: readonly ContentLayerEffect[] = ['none', 'drop', 'typewriter', 'slam'];
const H_ANCHORS: readonly HorizontalAnchor[] = ['left', 'center', 'right'];
const V_ANCHORS: readonly VerticalAnchor[] = ['top', 'middle', 'bottom'];
const TEXT_ALIGNS: readonly TextAlign[] = ['left', 'center', 'right'];

export const CONTENT_FONT_FALLBACK = "system-ui, sans-serif";

export function parseContentName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new HttpError(400, 'Name is required.', 'content_name_required');
  }
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) throw new HttpError(400, 'Name is required.', 'content_name_required');
  if (name.length > 100) {
    throw new HttpError(400, 'Name can be at most 100 characters.', 'content_name_too_long');
  }
  return name;
}

export function parsePanelKeyFromName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'panel';
}

export function parseContentPanelInput(body: unknown): ContentPanelInput {
  const raw = (body ?? {}) as Record<string, unknown>;
  const name = parseContentName(raw.name);
  let defaultContentId: number | null = null;
  if (raw.default_content_id !== null && raw.default_content_id !== undefined && raw.default_content_id !== '') {
    defaultContentId = Number(raw.default_content_id);
    if (!Number.isInteger(defaultContentId) || defaultContentId < 1) {
      throw new HttpError(400, 'Invalid default content.', 'content_panel_default_invalid');
    }
  }
  return {
    name,
    default_content_id: defaultContentId,
    sort_order: Number.isFinite(Number(raw.sort_order)) ? Number(raw.sort_order) : 0,
  };
}

export function parseContentLayer(raw: unknown, index: number): ContentTextLayer {
  if (!raw || typeof raw !== 'object') {
    throw new HttpError(400, `Layer ${index + 1} is invalid.`, 'content_layer_invalid');
  }
  const layer = raw as Record<string, unknown>;
  const id = typeof layer.id === 'string' && layer.id.trim() ? layer.id.trim().slice(0, 80) : `layer-${index + 1}`;
  if (typeof layer.text !== 'string') {
    throw new HttpError(400, `Layer ${index + 1} needs text.`, 'content_layer_text_required');
  }
  const text = layer.text.replace(/\r?\n/g, ' ').slice(0, 200);
  if (!text.trim()) {
    throw new HttpError(400, `Layer ${index + 1} needs text.`, 'content_layer_text_required');
  }
  const effect = EFFECTS.includes(layer.effect as ContentLayerEffect)
    ? (layer.effect as ContentLayerEffect)
    : 'none';
  const fontFamily = typeof layer.font_family === 'string' ? layer.font_family.trim() : '';
  if (!fontFamily) {
    throw new HttpError(400, `Layer ${index + 1} needs a font.`, 'content_layer_font_required');
  }
  const finite = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  const color =
    typeof layer.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(layer.color) ? layer.color : '#ffffff';
  const shadowColor =
    typeof layer.shadow_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(layer.shadow_color)
      ? layer.shadow_color
      : '#000000';
  return {
    id,
    text,
    effect,
    font_family: fontFamily.slice(0, 80),
    font_size: Math.round(clamp(finite(layer.font_size, 96), 8, 400)),
    x_percent: clamp(finite(layer.x_percent, 50), 0, 100),
    y_percent: clamp(finite(layer.y_percent, 50), 0, 100),
    anchor_horizontal: H_ANCHORS.includes(layer.anchor_horizontal as HorizontalAnchor)
      ? (layer.anchor_horizontal as HorizontalAnchor)
      : 'left',
    anchor_vertical: V_ANCHORS.includes(layer.anchor_vertical as VerticalAnchor)
      ? (layer.anchor_vertical as VerticalAnchor)
      : 'top',
    text_align: TEXT_ALIGNS.includes(layer.text_align as TextAlign)
      ? (layer.text_align as TextAlign)
      : 'left',
    color,
    bold: layer.bold === true,
    italic: layer.italic === true,
    underline: layer.underline === true,
    strikethrough: layer.strikethrough === true,
    shadow: layer.shadow !== false,
    shadow_color: shadowColor,
    shadow_opacity: Math.round(clamp(finite(layer.shadow_opacity, 75), 0, 100)),
    shadow_offset_x: Math.round(clamp(finite(layer.shadow_offset_x, 0), -100, 100)),
    shadow_offset_y: Math.round(clamp(finite(layer.shadow_offset_y, 4), -100, 100)),
    shadow_blur: Math.round(clamp(finite(layer.shadow_blur, 12), 0, 100)),
    loop_seconds: Math.round(clamp(finite(layer.loop_seconds, 5), 0.5, 60) * 100) / 100,
    stagger_seconds: Math.round(clamp(finite(layer.stagger_seconds, effect === 'typewriter' ? 0.135 : 0.045), 0, 2) * 1000) / 1000,
  };
}

export function parseContentLayers(raw: unknown): ContentTextLayer[] {
  if (!Array.isArray(raw)) {
    throw new HttpError(400, 'Layers must be a list.', 'content_layers_invalid');
  }
  if (raw.length > 20) {
    throw new HttpError(400, 'A content item can have at most 20 text layers.', 'content_layers_limit');
  }
  const layers = raw.map((layer, index) => parseContentLayer(layer, index));
  const ids = new Set<string>();
  for (const layer of layers) {
    if (ids.has(layer.id)) {
      throw new HttpError(400, 'Layer IDs must be unique.', 'content_layer_duplicate_id');
    }
    ids.add(layer.id);
  }
  return layers;
}

export function parseContentItemInput(body: unknown): ContentItemInput {
  const raw = (body ?? {}) as Record<string, unknown>;
  return {
    name: parseContentName(raw.name),
    layers: parseContentLayers(raw.layers ?? []),
  };
}

export function parsePresetPanelMappings(raw: unknown): TwitchPresetContentPanelMapping[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new HttpError(400, 'Content panels must be a list.', 'twitch_preset_content_panels_invalid');
  }
  const result: TwitchPresetContentPanelMapping[] = [];
  const seen = new Set<number>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const panelId = Number(entry.panel_id);
    const contentId = Number(entry.content_id);
    if (!Number.isInteger(panelId) || panelId < 1 || !Number.isInteger(contentId) || contentId < 1) {
      throw new HttpError(400, 'Invalid content panel mapping.', 'twitch_preset_content_panel_invalid');
    }
    if (seen.has(panelId)) {
      throw new HttpError(400, 'A content panel can appear only once per preset.', 'twitch_preset_content_panel_duplicate');
    }
    seen.add(panelId);
    result.push({ panel_id: panelId, content_id: contentId });
  }
  return result;
}

export function parseContentFontFamily(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new HttpError(400, 'Font family is required.', 'font_family_required');
  }
  const family = raw.trim().replace(/\s+/g, ' ');
  if (!family) throw new HttpError(400, 'Font family is required.', 'font_family_required');
  if (family.length > 80) {
    throw new HttpError(400, 'Font family is too long.', 'font_family_too_long');
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9 '\-]*$/.test(family)) {
    throw new HttpError(400, 'Invalid Google Fonts family name.', 'font_family_invalid');
  }
  return family;
}

export function fontSlug(family: string): string {
  return family
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function fontCssFamily(family: string): string {
  return `'${family.replace(/'/g, '')}', ${CONTENT_FONT_FALLBACK}`;
}

export function fallbackLayerDefaults(): ContentTextLayer {
  return {
    id: `layer-${Date.now().toString(36)}`,
    text: 'TEXT',
    effect: 'none',
    font_family: 'Anton',
    font_size: 120,
    x_percent: 50,
    y_percent: 50,
    anchor_horizontal: 'center',
    anchor_vertical: 'middle',
    text_align: 'center',
    color: '#ffffff',
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    shadow: true,
    shadow_color: '#000000',
    shadow_opacity: 75,
    shadow_offset_x: 0,
    shadow_offset_y: 4,
    shadow_blur: 12,
    loop_seconds: 5,
    stagger_seconds: 0.045,
  };
}
