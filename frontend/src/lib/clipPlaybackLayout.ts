import type {
  ClipDto,
  LayoutAreaDto,
  LayoutSettingsResponse,
  StageCategoryDto,
} from './api';

export function resolveClipStageCategory(
  clip: Pick<ClipDto, 'stage_category_id'>,
  categories: StageCategoryDto[],
): StageCategoryDto | null {
  if (categories.length === 0) return null;
  const matched = categories.find((category) => category.id === clip.stage_category_id);
  return matched ?? categories.find((category) => category.is_default === 1) ?? categories[0] ?? null;
}

export function layoutAreasForStageCategory(
  areas: LayoutAreaDto[],
  category: StageCategoryDto | null,
): LayoutAreaDto[] {
  if (!category) return [];
  return areas.filter((area) => area.stage_category_id === category.id);
}

/**
 * Predict which area the backend will use for the main Play action.
 * Keeps the same priority: clip default -> orientation mapping -> category fallback.
 */
export function resolvePlayLayoutAreaId(
  clip: ClipDto,
  categoryOrSettings: StageCategoryDto | LayoutSettingsResponse | null,
  areas: LayoutAreaDto[],
): number | undefined {
  if (areas.length === 0) return undefined;
  if (
    clip.default_layout_area_id != null &&
    areas.some((area) => area.id === clip.default_layout_area_id)
  ) {
    return clip.default_layout_area_id;
  }
  if (!categoryOrSettings) return areas[0]?.id;
  const orient = clip.video_orientation ?? 'landscape';
  const fromMapping =
    'layout_area_id_landscape' in categoryOrSettings
      ? orient === 'portrait'
        ? categoryOrSettings.layout_area_id_portrait
        : categoryOrSettings.layout_area_id_landscape
      : orient === 'portrait'
        ? categoryOrSettings.portrait_area_id
        : categoryOrSettings.landscape_area_id;
  if (fromMapping != null && areas.some((area) => area.id === fromMapping)) {
    return fromMapping;
  }
  return areas.find((area) => area.is_fullscreen === 1)?.id ?? areas[0]?.id;
}
