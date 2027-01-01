import type { ChatCommandDto } from './api';

/** Generated reward icons are always PNG (supports transparent rounded corners). */
export const REWARD_ICON_MIME_TYPE = 'image/png';

/** Twitch accepts up to 25 KB per reward icon; keep a safe client-side margin. */
export const TWITCH_REWARD_ICON_MAX_BYTES = 25 * 1024;
export const REWARD_ICON_TARGET_MAX_BYTES = 20 * 1024;
export const REWARD_ICON_QUANTIZATION_BITS = [7, 6, 5, 4, 3, 2] as const;

/** Quantize RGB channels to fewer bits while preserving alpha (rounded corners). */
export function quantizeRgbaForPng(
  data: Uint8ClampedArray,
  bits: number,
): Uint8ClampedArray<ArrayBuffer> {
  const output = new Uint8ClampedArray(new ArrayBuffer(data.length));
  output.set(data);
  const step = 1 << (8 - bits);
  for (let index = 0; index < output.length; index += 4) {
    if (output[index + 3] === 0) continue;
    for (let channel = 0; channel < 3; channel += 1) {
      const value = output[index + channel]!;
      output[index + channel] = Math.min(255, Math.round(value / step) * step);
    }
  }
  return output;
}

/** Twitch-style corner radius: 8px at 112px, scaled proportionally for 56/28. */
export const REWARD_ICON_CORNER_RADIUS_112 = 8;

export function rewardIconCornerRadius(size: number): number {
  return Math.max(1, Math.round((size * REWARD_ICON_CORNER_RADIUS_112) / 112));
}

type CommandMediaRef = Pick<
  ChatCommandDto,
  'media_type' | 'clip_id' | 'gif_provider' | 'gif_external_id'
>;

/**
 * Starting image for the reward icon generator when the command has no linked
 * icons yet: the clip thumbnail (or cached GIF preview) already shown in SMB.
 */
export function defaultRewardIconSourceUrl(command: CommandMediaRef): string | null {
  if (command.media_type === 'clip') {
    if (command.clip_id == null) return null;
    return `/api/thumbnails/${command.clip_id}/cropped`;
  }
  if (command.gif_provider && command.gif_external_id) {
    return `/api/media-search/cache/${encodeURIComponent(command.gif_provider)}/${encodeURIComponent(command.gif_external_id)}/preview`;
  }
  return null;
}

export function isBlobUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && url.startsWith('blob:');
}
