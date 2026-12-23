import { HttpError } from '../middleware/errorHandler.js';

export interface VideoCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MIN_VIDEO_CROP_FRACTION = 0.05;
const EDGE_TOLERANCE = 0.0005;

function roundCrop(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Validate a normalized crop rectangle (fractions of the displayed video frame). */
export function validateVideoCropRect(value: unknown): VideoCropRect | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  const x = Number(source.x);
  const y = Number(source.y);
  const width = Number(source.width);
  const height = Number(source.height);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return null;
  }
  if (x < -EDGE_TOLERANCE || y < -EDGE_TOLERANCE) return null;
  if (width < MIN_VIDEO_CROP_FRACTION - EDGE_TOLERANCE) return null;
  if (height < MIN_VIDEO_CROP_FRACTION - EDGE_TOLERANCE) return null;
  if (x + width > 1 + EDGE_TOLERANCE || y + height > 1 + EDGE_TOLERANCE) return null;

  const left = clamp(x, 0, 1);
  const top = clamp(y, 0, 1);
  const right = clamp(x + width, 0, 1);
  const bottom = clamp(y + height, 0, 1);
  const normalizedWidth = right - left;
  const normalizedHeight = bottom - top;
  if (
    normalizedWidth < MIN_VIDEO_CROP_FRACTION - EDGE_TOLERANCE ||
    normalizedHeight < MIN_VIDEO_CROP_FRACTION - EDGE_TOLERANCE
  ) {
    return null;
  }
  return {
    x: roundCrop(left),
    y: roundCrop(top),
    width: roundCrop(normalizedWidth),
    height: roundCrop(normalizedHeight),
  };
}

export function isFullFrameVideoCrop(crop: VideoCropRect): boolean {
  return (
    crop.x <= EDGE_TOLERANCE &&
    crop.y <= EDGE_TOLERANCE &&
    crop.width >= 1 - EDGE_TOLERANCE &&
    crop.height >= 1 - EDGE_TOLERANCE
  );
}

/**
 * Read a crop stored in the database. Invalid/legacy values degrade to "no
 * crop" so existing clips keep playing instead of failing playback.
 */
export function parseVideoCropMeta(raw: string | null | undefined): VideoCropRect | null {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const crop = validateVideoCropRect(JSON.parse(raw));
    if (!crop || isFullFrameVideoCrop(crop)) return null;
    return crop;
  } catch {
    return null;
  }
}

/**
 * Read the `video_crop_meta` form field.
 * - absent => { provided: false } (update keeps the current crop)
 * - empty => { provided: true, value: null } (explicitly removes the crop)
 * - JSON  => validated normalized crop (a full-frame rect becomes null)
 */
export function readVideoCropField(body: Record<string, unknown>): {
  provided: boolean;
  value: VideoCropRect | null;
} {
  if (!Object.prototype.hasOwnProperty.call(body, 'video_crop_meta')) {
    return { provided: false, value: null };
  }
  const raw = body.video_crop_meta;
  if (raw == null || (typeof raw === 'string' && raw.trim() === '')) {
    return { provided: true, value: null };
  }
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new HttpError(400, 'Invalid video crop.', 'invalid_video_crop');
    }
  }
  const crop = validateVideoCropRect(parsed);
  if (!crop) {
    throw new HttpError(400, 'Invalid video crop.', 'invalid_video_crop');
  }
  return { provided: true, value: isFullFrameVideoCrop(crop) ? null : crop };
}

export function serializeVideoCrop(crop: VideoCropRect | null): string | null {
  return crop ? JSON.stringify(crop) : null;
}
