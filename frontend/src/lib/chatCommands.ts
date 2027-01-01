import type {
  BitsPowerUpMutation,
  ChannelPointsRewardMutation,
  ChatCommandDto,
  ChatCommandMutation,
  ChatCommandListenerStatus,
  ChatCommandMediaOption,
  TwitchIntegrationStatus,
  TwitchRewardConfigDto,
} from './api';

export interface ChannelPointsRewardDraft {
  enabled: boolean;
  title: string;
  cost: string;
  titleTouched: boolean;
}

export interface BitsPowerUpDraft {
  enabled: boolean;
  title: string;
  bits: string;
  titleTouched: boolean;
}

export const MAX_REWARD_TITLE_LENGTH = 45;
export const DEFAULT_REWARD_COST = '100';
export const DEFAULT_POWER_UP_BITS = '100';

export function createBitsPowerUpDraft(
  powerUp: TwitchRewardConfigDto | null | undefined,
  mediaTitle: string,
): BitsPowerUpDraft {
  if (powerUp) {
    return {
      enabled: powerUp.enabled,
      title: powerUp.title,
      bits: String(powerUp.bits ?? powerUp.cost),
      titleTouched: true,
    };
  }
  return {
    enabled: false,
    title: defaultRewardTitle(mediaTitle),
    bits: DEFAULT_POWER_UP_BITS,
    titleTouched: false,
  };
}

export function buildBitsPowerUpMutation(
  draft: BitsPowerUpDraft,
  existing: TwitchRewardConfigDto | null | undefined,
  commandAvailable: boolean,
): BitsPowerUpMutation | undefined {
  if (!commandAvailable) {
    return existing ? { action: 'remove' } : undefined;
  }
  if (!draft.enabled) {
    if (!existing) return undefined;
    return {
      action: 'save',
      enabled: false,
      title: draft.title.trim(),
      bits: Number(draft.bits),
    };
  }
  return {
    action: 'save',
    enabled: true,
    title: draft.title.trim(),
    bits: Number(draft.bits),
  };
}

export interface ChatCommandDraft {
  create: boolean;
  remove: boolean;
  command: string;
  enabled: boolean;
  commandTouched: boolean;
}

export interface ChatCommandsStatus {
  twitch: TwitchIntegrationStatus;
  listener: ChatCommandListenerStatus;
}

export type { ChatCommandMediaOption };

export function defaultRewardTitle(mediaTitle: string): string {
  return mediaTitle.trim().slice(0, MAX_REWARD_TITLE_LENGTH);
}

export function createChannelPointsRewardDraft(
  reward: TwitchRewardConfigDto | null | undefined,
  mediaTitle: string,
): ChannelPointsRewardDraft {
  if (reward) {
    return {
      enabled: reward.enabled,
      title: reward.title,
      cost: String(reward.cost),
      titleTouched: true,
    };
  }
  return {
    enabled: false,
    title: defaultRewardTitle(mediaTitle),
    cost: DEFAULT_REWARD_COST,
    titleTouched: false,
  };
}

export function buildChannelPointsRewardMutation(
  draft: ChannelPointsRewardDraft,
  existing: TwitchRewardConfigDto | null | undefined,
  commandAvailable: boolean,
): ChannelPointsRewardMutation | undefined {
  if (!commandAvailable) {
    return existing ? { action: 'remove' } : undefined;
  }
  if (!draft.enabled) {
    if (!existing) return undefined;
    return {
      action: 'save',
      enabled: false,
      title: draft.title.trim(),
      cost: Number(draft.cost),
    };
  }
  return {
    action: 'save',
    enabled: true,
    title: draft.title.trim(),
    cost: Number(draft.cost),
  };
}

export function createEmptyChatCommandDraft(): ChatCommandDraft {
  return {
    create: false,
    remove: false,
    command: '',
    enabled: true,
    commandTouched: false,
  };
}

export function createChatCommandDraft(
  existing: ChatCommandDto | null | undefined,
): ChatCommandDraft {
  if (!existing) return createEmptyChatCommandDraft();
  return {
    create: true,
    remove: false,
    command: existing.command,
    enabled: existing.enabled,
    commandTouched: true,
  };
}

function slugifyPart(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function suggestGifCommand(title: string, externalId?: string | null): string {
  let slug = slugifyPart(title);
  if (!slug && externalId) slug = slugifyPart(externalId);
  if (!slug) return '';
  let body = `gif_${slug}`.slice(0, 40).replace(/_+$/g, '');
  if (!/^[a-z0-9_]{1,40}$/.test(body)) body = 'gif_gif';
  return `!${body}`;
}

export function suggestClipCommand(clipId?: number | null): string {
  return clipId != null && Number.isInteger(clipId) && clipId > 0 ? `!cl${clipId}` : '';
}

export function suggestCommandForMedia(input: {
  mediaType: 'clip' | 'gif';
  clipId?: number | null;
  title?: string;
  gifExternalId?: string | null;
}): string {
  if (input.mediaType === 'clip') return suggestClipCommand(input.clipId);
  return suggestGifCommand(input.title ?? '', input.gifExternalId);
}

export function buildChatCommandMutation(
  draft: ChatCommandDraft,
  existing: ChatCommandDto | null | undefined,
): ChatCommandMutation | undefined {
  if (draft.remove) return { action: 'remove' };
  if (!draft.create && !existing) return undefined;
  if (!draft.create && existing) return undefined;
  const command = draft.command.trim();
  if (command) {
    return { action: 'save', command, enabled: draft.enabled };
  }
  if (!draft.commandTouched && !existing) {
    return { action: 'save', enabled: draft.enabled, auto_generate: true };
  }
  // An emptied existing/edited field is sent so the server returns the
  // standard validation error inline instead of silently doing nothing.
  return { action: 'save', command: '', enabled: draft.enabled };
}

export function buildChatCommandsMarkdown(
  commands: readonly ChatCommandDto[],
  heading: string,
  locale: string,
): string {
  const enabled = commands
    .filter((command) => command.enabled)
    .sort((a, b) => a.command.localeCompare(b.command, locale, { sensitivity: 'base' }));
  const lines = enabled.map((command) => {
    const title = command.media_title.replace(/\s+/g, ' ').trim();
    return `- ${command.command} - ${title}`;
  });
  return `## ${heading}${lines.length > 0 ? `\n\n${lines.join('\n')}` : ''}`;
}

export function mediaOptionSubtitle(
  option: ChatCommandMediaOption,
): 'audioClip' | 'videoClip' | 'gif' | null {
  if (option.media_type === 'gif') return 'gif';
  if (option.clip_type === 'video') return 'videoClip';
  if (option.clip_type === 'audio') return 'audioClip';
  return null;
}

export function isChatCommandErrorMessage(error: unknown): boolean {
  if (!(error instanceof Error) || !('code' in error)) return false;
  const code = (error as { code?: unknown }).code;
  return (
    typeof code === 'string' &&
    (code.startsWith('chat_command') || code === 'invalid_chat_command')
  );
}

export function isPowerUpErrorMessage(error: unknown): boolean {
  if (!(error instanceof Error) || !('code' in error)) return false;
  const code = (error as { code?: unknown }).code;
  return (
    typeof code === 'string' &&
    (code.startsWith('power_up_') ||
      code === 'invalid_power_up' ||
      code === 'twitch_power_ups_scope_missing' ||
      code === 'twitch_not_connected')
  );
}

export function isRewardErrorMessage(error: unknown): boolean {
  if (!(error instanceof Error) || !('code' in error)) return false;
  const code = (error as { code?: unknown }).code;
  return (
    typeof code === 'string' &&
    (code.startsWith('reward_') ||
      code === 'invalid_reward' ||
      code === 'twitch_redemptions_scope_missing' ||
      code === 'twitch_not_connected')
  );
}
