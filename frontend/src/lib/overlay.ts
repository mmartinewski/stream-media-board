import type { BrowserSourceMode } from './videoOrientation';

/** Browser overlay page path (OBS / Streamlabs Browser Source). */
export const BROWSER_OVERLAY_PATH = '/overlay/browser';

export interface BrowserOverlayUrlOptions {
  categoryKey?: string;
  fadeInMs?: number;
  fadeOutMs?: number;
}

export function getBrowserOverlayUrl(
  mode: BrowserSourceMode = 'universal',
  origin = window.location.origin,
  options?: BrowserOverlayUrlOptions,
): string {
  const base = `${origin.replace(/\/$/, '')}${BROWSER_OVERLAY_PATH}`;
  const params = new URLSearchParams({ mode });
  if (mode === 'stage' && options?.categoryKey) {
    params.set('category', options.categoryKey);
  }
  if (mode === 'stage' && options?.fadeInMs !== undefined) {
    params.set('fade_in_ms', String(options.fadeInMs));
  }
  if (mode === 'stage' && options?.fadeOutMs !== undefined) {
    params.set('fade_out_ms', String(options.fadeOutMs));
  }
  return `${base}?${params.toString()}`;
}

export function getBrowserSourceEventsUrl(
  mode: BrowserSourceMode,
  categoryKey?: string,
): string {
  const params = new URLSearchParams({ mode });
  if (mode === 'stage' && categoryKey) params.set('category', categoryKey);
  return `/api/browser-source/events?${params.toString()}`;
}
