import { statSync } from 'node:fs';
import type { AppPaths } from '../config/paths.js';
import { resolveStoredMediaPath } from './storedMediaPaths.js';

function storedThumbnailVersion(
  paths: AppPaths,
  stored: string | null | undefined,
): string | null {
  if (!stored) return null;
  try {
    const stat = statSync(resolveStoredMediaPath(paths, stored));
    return `${Math.trunc(stat.mtimeMs)}-${stat.size}`;
  } catch {
    return null;
  }
}

/**
 * Stable URLs for clip thumbnails with a content version. Editing a clip
 * replaces the files in place, so the query string is what forces a reload.
 */
export function clipThumbnailUrls(
  paths: AppPaths,
  row: Pick<
    { id: number; thumbnail_original_path: string; thumbnail_cropped_path: string },
    'id' | 'thumbnail_original_path' | 'thumbnail_cropped_path'
  >,
): { thumbnail_original_url: string; thumbnail_cropped_url: string } {
  const originalVersion = storedThumbnailVersion(paths, row.thumbnail_original_path);
  const croppedVersion = storedThumbnailVersion(paths, row.thumbnail_cropped_path);
  return {
    thumbnail_original_url: `/api/thumbnails/${row.id}/original${originalVersion ? `?v=${originalVersion}` : ''}`,
    thumbnail_cropped_url: `/api/thumbnails/${row.id}/cropped${croppedVersion ? `?v=${croppedVersion}` : ''}`,
  };
}
