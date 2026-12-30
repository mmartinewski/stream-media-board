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

export interface ContentFontDto {
  family: string;
  slug: string;
  css_url: string;
}

export interface ContentFontResource {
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

export interface ContentPanelInput {
  name: string;
  default_content_id: number | null;
  sort_order?: number;
}

export interface ContentPanelSnapshot {
  type: 'content_panel';
  revision: string;
  panel: { id: number; key: string; name: string };
  content: {
    id: number;
    name: string;
    background_url: string | null;
    layers: ContentTextLayer[];
    fonts: Array<{ family: string; slug: string }>;
  } | null;
}

export interface TwitchPresetContentPanelMapping {
  panel_id: number;
  content_id: number;
}

export const CONTENT_CANVAS_WIDTH = 1920;
export const CONTENT_CANVAS_HEIGHT = 1080;
/** Equal 96 px safe margin on every side: 5% horizontal, 8.8889% vertical. */
export const CONTENT_SAFE_MARGIN_PX = 96;
export const CONTENT_SAFE_MARGIN_X_PERCENT = (CONTENT_SAFE_MARGIN_PX / CONTENT_CANVAS_WIDTH) * 100;
export const CONTENT_SAFE_MARGIN_Y_PERCENT = (CONTENT_SAFE_MARGIN_PX / CONTENT_CANVAS_HEIGHT) * 100;

export const GOOGLE_FONT_SUGGESTIONS = [
  'Anton',
  'Oswald',
  'Bebas Neue',
  'Inter',
  'Roboto',
  'Montserrat',
  'Poppins',
  'Rajdhani',
  'Orbitron',
  'Cinzel',
  'Bungee',
  'Black Ops One',
  'Righteous',
  'Impact',
] as const;

export function contentFontStack(family: string): string {
  return `'${family.replace(/'/g, '')}', system-ui, sans-serif`;
}

export function getContentPanelOverlayUrl(key: string, origin = window.location.origin): string {
  return `${origin.replace(/\/$/, '')}/overlay/panel/${encodeURIComponent(key)}`;
}

export function createEmptyLayer(index: number, totalWidth = 0): ContentTextLayer {
  return {
    id: `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    text: 'TEXT',
    effect: 'none',
    font_family: 'Anton',
    font_size: 120,
    x_percent: 50,
    y_percent: 50 + index * 12,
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

export function defaultStaggerForEffect(effect: ContentLayerEffect): number {
  return effect === 'typewriter' ? 0.135 : 0.045;
}
