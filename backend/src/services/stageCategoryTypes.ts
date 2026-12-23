export const DEFAULT_STAGE_CATEGORY_KEY = 'default';
export const MAX_STAGE_FADE_MS = 5000;
export const DEFAULT_STAGE_FADE_MS = 400;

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
  created_at?: string;
}

export interface StageCategoryListDto extends StageCategoryDto {
  area_count: number;
  clip_count: number;
  connected_clients: number;
}

export interface StageCategoryInput {
  name: string;
  copy_from_id?: number | null;
}

export interface StageCategoryPatch {
  name?: string;
  color?: string;
  fade_in_ms?: number;
  fade_out_ms?: number;
  landscape_area_id?: number | null;
  portrait_area_id?: number | null;
}
