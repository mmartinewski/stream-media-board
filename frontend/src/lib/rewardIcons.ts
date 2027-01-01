import type { ChatCommandDto } from './api';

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
