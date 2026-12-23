import type { StageCategoryDto } from './api';

export const DEFAULT_OVERLAY_FADE_MS = 400;
export const MAX_OVERLAY_FADE_MS = 5000;

export interface PlaybackFade {
  inMs: number;
  outMs: number;
}

/** Returns null for absent/invalid values so the category value remains active. */
export function parseFadeOverride(raw: string | null): number | null {
  if (raw == null || !/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  if (!Number.isInteger(value) || value < 0 || value > MAX_OVERLAY_FADE_MS) return null;
  return value;
}

export function resolvePlaybackFade(input: {
  eventFadeInMs?: number;
  eventFadeOutMs?: number;
  category?: Pick<StageCategoryDto, 'fade_in_ms' | 'fade_out_ms'> | null;
  urlFadeInMs: number | null;
  urlFadeOutMs: number | null;
  legacyMode: boolean;
}): PlaybackFade {
  const fallbackIn = input.legacyMode
    ? DEFAULT_OVERLAY_FADE_MS
    : (input.eventFadeInMs ?? input.category?.fade_in_ms ?? DEFAULT_OVERLAY_FADE_MS);
  const fallbackOut = input.legacyMode
    ? DEFAULT_OVERLAY_FADE_MS
    : (input.eventFadeOutMs ?? input.category?.fade_out_ms ?? DEFAULT_OVERLAY_FADE_MS);
  return {
    inMs: input.urlFadeInMs ?? fallbackIn,
    outMs: input.urlFadeOutMs ?? fallbackOut,
  };
}
