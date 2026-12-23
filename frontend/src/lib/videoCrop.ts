import type { CSSProperties } from 'react';

/** Normalized crop rectangle relative to the displayed video frame. */
export interface VideoCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const FULL_VIDEO_CROP: VideoCropRect = { x: 0, y: 0, width: 1, height: 1 };
export const MIN_VIDEO_CROP_FRACTION = 0.05;

const EDGE_TOLERANCE = 0.0005;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundCrop(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function isFullFrameVideoCrop(crop: VideoCropRect): boolean {
  return (
    crop.x <= EDGE_TOLERANCE &&
    crop.y <= EDGE_TOLERANCE &&
    crop.width >= 1 - EDGE_TOLERANCE &&
    crop.height >= 1 - EDGE_TOLERANCE
  );
}

/** Validate an untrusted crop value; returns null for invalid or full-frame crops. */
export function normalizeVideoCrop(value: unknown): VideoCropRect | null {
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
  const nextWidth = right - left;
  const nextHeight = bottom - top;
  if (
    nextWidth < MIN_VIDEO_CROP_FRACTION - EDGE_TOLERANCE ||
    nextHeight < MIN_VIDEO_CROP_FRACTION - EDGE_TOLERANCE
  ) {
    return null;
  }
  const crop: VideoCropRect = {
    x: roundCrop(left),
    y: roundCrop(top),
    width: roundCrop(nextWidth),
    height: roundCrop(nextHeight),
  };
  return isFullFrameVideoCrop(crop) ? null : crop;
}

export function cloneVideoCrop(crop: VideoCropRect): VideoCropRect {
  return { x: crop.x, y: crop.y, width: crop.width, height: crop.height };
}

export function effectiveVideoDimensions(
  width: number,
  height: number,
  crop: VideoCropRect,
): { width: number; height: number } {
  return {
    width: Math.max(1, width * crop.width),
    height: Math.max(1, height * crop.height),
  };
}

export type CropDragHandle =
  | 'move'
  | 'n'
  | 's'
  | 'e'
  | 'w'
  | 'ne'
  | 'nw'
  | 'se'
  | 'sw';

/** Apply a pointer delta (in normalized frame coordinates) to a crop rect. */
export function dragVideoCrop(
  start: VideoCropRect,
  handle: CropDragHandle,
  dx: number,
  dy: number,
): VideoCropRect {
  if (handle === 'move') {
    return {
      x: roundCrop(clamp(start.x + dx, 0, 1 - start.width)),
      y: roundCrop(clamp(start.y + dy, 0, 1 - start.height)),
      width: roundCrop(start.width),
      height: roundCrop(start.height),
    };
  }

  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;

  if (handle.includes('e')) {
    right = clamp(right + dx, left + MIN_VIDEO_CROP_FRACTION, 1);
  }
  if (handle.includes('w')) {
    left = clamp(left + dx, 0, right - MIN_VIDEO_CROP_FRACTION);
  }
  if (handle.includes('s')) {
    bottom = clamp(bottom + dy, top + MIN_VIDEO_CROP_FRACTION, 1);
  }
  if (handle.includes('n')) {
    top = clamp(top + dy, 0, bottom - MIN_VIDEO_CROP_FRACTION);
  }

  return {
    x: roundCrop(left),
    y: roundCrop(top),
    width: roundCrop(right - left),
    height: roundCrop(bottom - top),
  };
}

export interface FrameRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Rectangle occupied by an object-fit: contain video inside a container. */
export function computeContainedFrameRect(
  containerWidth: number,
  containerHeight: number,
  naturalWidth: number,
  naturalHeight: number,
): FrameRect {
  if (
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const scale = Math.min(containerWidth / naturalWidth, containerHeight / naturalHeight);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  return {
    left: (containerWidth - width) / 2,
    top: (containerHeight - height) / 2,
    width,
    height,
  };
}

export type CropFitMode = 'contain' | 'cover' | 'fill';

export interface CroppedVideoStyles {
  contentStyle: CSSProperties;
  videoStyle: CSSProperties;
}

/**
 * Lay out the selected crop rectangle inside a viewport.
 * - `contain`: cropped image fits inside (editor preview).
 * - `cover`: cropped image fills the viewport, clipping overflow (fullscreen/legacy overlay).
 * - `fill`: viewport already has the cropped aspect ratio (stage layout slot).
 */
export function computeCroppedVideoStyles(options: {
  naturalWidth: number;
  naturalHeight: number;
  crop: VideoCropRect;
  containerWidth: number;
  containerHeight: number;
  fit: CropFitMode;
}): CroppedVideoStyles {
  const { naturalWidth, naturalHeight, crop, containerWidth, containerHeight, fit } = options;
  const effective = effectiveVideoDimensions(naturalWidth, naturalHeight, crop);

  let boxWidth = containerWidth;
  let boxHeight = containerHeight;
  let left = 0;
  let top = 0;

  if (fit !== 'fill' && containerWidth > 0 && containerHeight > 0) {
    const widthScale = containerWidth / effective.width;
    const heightScale = containerHeight / effective.height;
    const scale =
      fit === 'cover' ? Math.max(widthScale, heightScale) : Math.min(widthScale, heightScale);
    boxWidth = effective.width * scale;
    boxHeight = effective.height * scale;
    left = (containerWidth - boxWidth) / 2;
    top = (containerHeight - boxHeight) / 2;
  }

  const videoWidth = boxWidth / crop.width;
  const videoHeight = boxHeight / crop.height;

  return {
    contentStyle: {
      position: 'absolute',
      left,
      top,
      width: boxWidth,
      height: boxHeight,
      overflow: 'hidden',
    },
    videoStyle: {
      position: 'absolute',
      left: -crop.x * videoWidth,
      top: -crop.y * videoHeight,
      width: videoWidth,
      height: videoHeight,
      maxWidth: 'none',
      maxHeight: 'none',
      objectFit: 'fill',
    },
  };
}
