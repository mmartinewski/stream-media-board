import type { Database as BetterDatabase } from 'better-sqlite3';
import { getClipById } from '../db/repositories/clips.js';
import {
  deleteChatCommandRow,
  deleteChatCommandRowByMedia,
  getChatCommandDtoById,
  getChatCommandDtoByMedia,
  getChatCommandRowByCommand,
  getChatCommandRowByMedia,
  insertChatCommandRow,
  updateChatCommandRow,
  type ChatCommandDto,
  type ChatCommandMediaRef,
  type ChatCommandRow,
} from '../db/repositories/chatCommands.js';
import { getMediaSearchCacheEntry } from '../db/repositories/mediaSearchCache.js';
import { HttpError } from '../middleware/errorHandler.js';
import type { MediaSearchProviderId } from './mediaSearchTypes.js';
import {
  saveChannelPointsRewardForCommand,
  type ChannelPointsRewardInput,
} from './twitchRewardService.js';
import {
  savePowerUpForCommand,
  type BitsPowerUpInput,
} from './twitchPowerUpService.js';
import {
  normalizeChatCommand,
  suggestClipChatCommand,
  suggestGifChatCommand,
} from './chatCommandRules.js';

export interface ChatCommandInput {
  action: 'save' | 'remove';
  command?: string;
  enabled?: boolean;
  autoGenerate?: boolean;
}

function parseBooleanish(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return undefined;
}

/**
 * Parses the optional `chat_command` payload used by media mutations. The
 * payload may arrive as a JSON object or as a JSON string in multipart forms.
 */
export function parseChatCommandInput(raw: unknown): ChatCommandInput | undefined {
  if (raw === undefined || raw === null) return undefined;
  let value: unknown = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      throw new HttpError(400, 'Invalid chat command payload.', 'invalid_chat_command');
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Invalid chat command payload.', 'invalid_chat_command');
  }
  const body = value as Record<string, unknown>;
  const action = body.action === undefined ? 'save' : body.action;
  if (action !== 'save' && action !== 'remove') {
    throw new HttpError(400, 'Invalid chat command action.', 'invalid_chat_command');
  }
  if (action === 'remove') {
    return { action: 'remove' };
  }

  const input: ChatCommandInput = { action: 'save' };
  if (body.command !== undefined) {
    if (typeof body.command !== 'string') {
      throw new HttpError(400, 'Invalid chat command.', 'invalid_chat_command');
    }
    input.command = body.command.trim();
  }
  if (body.enabled !== undefined) {
    const enabled = parseBooleanish(body.enabled);
    if (enabled === undefined) {
      throw new HttpError(400, 'Invalid chat command enabled value.', 'invalid_chat_command');
    }
    input.enabled = enabled;
  }
  if (body.auto_generate !== undefined || body.autoGenerate !== undefined) {
    const autoGenerate = parseBooleanish(
      body.auto_generate !== undefined ? body.auto_generate : body.autoGenerate,
    );
    if (autoGenerate === undefined) {
      throw new HttpError(400, 'Invalid chat command suggestion flag.', 'invalid_chat_command');
    }
    input.autoGenerate = autoGenerate;
  }
  return input;
}

export function parseChatCommandField(
  body: Record<string, unknown>,
  key = 'chat_command',
): ChatCommandInput | undefined {
  return parseChatCommandInput(body[key]);
}

export function getChatCommandMediaTitle(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
): string {
  if (media.type === 'clip') {
    const clip = getClipById(db, media.id);
    if (!clip) {
      throw new HttpError(404, 'Clip not found.', 'clip_not_found');
    }
    return clip.title;
  }
  const row = getMediaSearchCacheEntry(db, media.provider, media.externalId);
  if (!row) {
    throw new HttpError(404, 'Cached GIF not found.', 'media_cache_not_found');
  }
  return row.title;
}

function suggestedCommandForMedia(media: ChatCommandMediaRef, title: string): string {
  if (media.type === 'clip') {
    return suggestClipChatCommand(media.id);
  }
  return suggestGifChatCommand(title, media.externalId);
}

function resolveNextCommand(
  media: ChatCommandMediaRef,
  title: string,
  input: ChatCommandInput,
  existing: ChatCommandRow | undefined,
): string {
  const rawCommand = input.command;
  const autoGenerate = input.autoGenerate === true;
  if (rawCommand !== undefined && rawCommand !== '') {
    return normalizeChatCommand(rawCommand);
  }
  if (rawCommand === '' && !autoGenerate) {
    if (existing) {
      throw new HttpError(400, 'Chat command is required.', 'invalid_chat_command');
    }
    throw new HttpError(400, 'Chat command is required.', 'invalid_chat_command');
  }
  if (existing) {
    // Existing commands keep their name unless a new one was explicitly typed.
    return existing.command;
  }
  if (rawCommand === undefined && !autoGenerate) {
    throw new HttpError(400, 'Chat command is required.', 'invalid_chat_command');
  }
  return suggestedCommandForMedia(media, title);
}

function assertCommandAvailable(
  db: BetterDatabase,
  command: string,
  excludeId?: number,
): void {
  const conflict = getChatCommandRowByCommand(db, command);
  if (conflict && conflict.id !== excludeId) {
    throw new HttpError(
      409,
      `Command ${command} is already used by another media.`,
      'chat_command_conflict',
    );
  }
}

/**
 * Validates a media-bound command before heavier work (FFmpeg/file writes).
 * This catches format and uniqueness errors early; callers still write inside
 * a transaction so the command and media metadata commit atomically.
 */
export function prevalidatePowerUpForMedia(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
  chatInput: ChatCommandInput | undefined,
  powerUpInput: BitsPowerUpInput | undefined,
): void {
  if (!powerUpInput || powerUpInput.action !== 'save') return;
  if (chatInput?.action === 'remove') {
    throw new HttpError(
      400,
      'A Bits Power-up requires a chat command.',
      'power_up_requires_command',
    );
  }
  const command =
    chatInput?.action === 'save'
      ? true
      : Boolean(getChatCommandDtoByMedia(db, media));
  if (!command) {
    throw new HttpError(
      400,
      'Create a chat command before enabling a Bits Power-up.',
      'power_up_requires_command',
    );
  }
}

export function prevalidateChatCommandForMedia(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
  input: ChatCommandInput | undefined,
  titleOverride?: string,
): void {
  if (!input || input.action === 'remove') return;
  const existing = getChatCommandRowByMedia(db, media);
  const title = titleOverride ?? getChatCommandMediaTitle(db, media);
  const command = resolveNextCommand(media, title, input, existing);
  assertCommandAvailable(db, command, existing?.id);
}

export function prevalidateChannelPointsRewardForMedia(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
  chatInput: ChatCommandInput | undefined,
  rewardInput: ChannelPointsRewardInput | undefined,
): void {
  if (!rewardInput || rewardInput.action !== 'save') return;
  if (chatInput?.action === 'remove') {
    throw new HttpError(
      400,
      'A Channel Points reward requires a chat command.',
      'reward_requires_command',
    );
  }
  const command =
    chatInput?.action === 'save'
      ? true
      : Boolean(getChatCommandDtoByMedia(db, media));
  if (!command) {
    throw new HttpError(
      400,
      'Create a chat command before enabling a Channel Points reward.',
      'reward_requires_command',
    );
  }
}

/**
 * Saves/removes a command inside the caller's transaction. Media mutations
 * and command writes must always commit or roll back together.
 */
export function saveChatCommandForMedia(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
  input: ChatCommandInput,
): ChatCommandDto | null | undefined {
  if (input.action === 'remove') {
    deleteChatCommandRowByMedia(db, media);
    return null;
  }
  const title = getChatCommandMediaTitle(db, media);
  const existing = getChatCommandRowByMedia(db, media);
  const command = resolveNextCommand(media, title, input, existing);
  assertCommandAvailable(db, command, existing?.id);
  const enabled =
    input.enabled !== undefined
      ? input.enabled
      : existing
        ? existing.enabled === 1
        : true;

  if (existing) {
    updateChatCommandRow(db, existing.id, { command, enabled });
    return getChatCommandDtoById(db, existing.id);
  }
  const inserted = insertChatCommandRow(db, media, command, enabled);
  return getChatCommandDtoById(db, inserted.id);
}

/**
 * Applies the chat command and optional Channel Points reward mutations for a
 * media item inside the caller's transaction. A reward can only exist while
 * its command exists.
 */
export function saveChatAndRewardForMedia(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
  chatInput: ChatCommandInput | undefined,
  rewardInput: ChannelPointsRewardInput | undefined,
  powerUpInput?: BitsPowerUpInput,
): ChatCommandDto | null {
  if (rewardInput?.action === 'save' && chatInput?.action === 'remove') {
    throw new HttpError(
      400,
      'A Channel Points reward requires a chat command.',
      'reward_requires_command',
    );
  }
  if (powerUpInput?.action === 'save' && chatInput?.action === 'remove') {
    throw new HttpError(
      400,
      'A Bits Power-up requires a chat command.',
      'power_up_requires_command',
    );
  }
  if (chatInput) {
    saveChatCommandForMedia(db, media, chatInput);
  }
  const command = getChatCommandDtoByMedia(db, media) ?? null;
  if (rewardInput) {
    if (!command) {
      if (rewardInput.action === 'save') {
        throw new HttpError(
          400,
          'Create a chat command before enabling a Channel Points reward.',
          'reward_requires_command',
        );
      }
      return null;
    }
    saveChannelPointsRewardForCommand(db, command.id, rewardInput);
  }
  if (powerUpInput) {
    if (!command) {
      if (powerUpInput.action === 'save') {
        throw new HttpError(
          400,
          'Create a chat command before enabling a Bits Power-up.',
          'power_up_requires_command',
        );
      }
      return null;
    }
    savePowerUpForCommand(db, command.id, powerUpInput);
  }
  return getChatCommandDtoByMedia(db, media) ?? null;
}

export function createChatCommandForMedia(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
  input: ChatCommandInput,
): ChatCommandDto {
  if (input.action === 'remove') {
    throw new HttpError(400, 'A new command must be saved.', 'invalid_chat_command');
  }
  const existing = getChatCommandRowByMedia(db, media);
  if (existing) {
    throw new HttpError(
      409,
      'This media already has a chat command.',
      'chat_command_media_has_command',
    );
  }
  const saved = saveChatCommandForMedia(db, media, input);
  if (!saved) {
    throw new HttpError(400, 'Chat command is required.', 'invalid_chat_command');
  }
  return saved;
}

export function updateChatCommandById(
  db: BetterDatabase,
  id: number,
  input: { command?: unknown; enabled?: unknown },
): ChatCommandDto {
  const existing = getChatCommandDtoById(db, id);
  if (!existing) {
    throw new HttpError(404, 'Chat command not found.', 'chat_command_not_found');
  }
  const body: { command?: string; enabled?: boolean } = {};
  if (input.command !== undefined) {
    if (typeof input.command !== 'string') {
      throw new HttpError(400, 'Invalid chat command.', 'invalid_chat_command');
    }
    body.command = normalizeChatCommand(input.command);
    assertCommandAvailable(db, body.command, id);
  }
  if (input.enabled !== undefined) {
    const enabled = parseBooleanish(input.enabled);
    if (enabled === undefined) {
      throw new HttpError(400, 'Invalid chat command enabled value.', 'invalid_chat_command');
    }
    body.enabled = enabled;
  }
  if (body.command === undefined && body.enabled === undefined) {
    return existing;
  }
  updateChatCommandRow(db, id, body);
  return getChatCommandDtoById(db, id)!;
}

export function deleteChatCommandById(db: BetterDatabase, id: number): void {
  const existing = getChatCommandDtoById(db, id);
  if (!existing) {
    throw new HttpError(404, 'Chat command not found.', 'chat_command_not_found');
  }
  deleteChatCommandRow(db, id);
}

export function removeChatCommandForMedia(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
): void {
  deleteChatCommandRowByMedia(db, media);
}

export function clipMediaRef(clipId: number): ChatCommandMediaRef {
  return { type: 'clip', id: clipId };
}

export function gifMediaRef(
  provider: MediaSearchProviderId,
  externalId: string,
): ChatCommandMediaRef {
  return { type: 'gif', provider, externalId };
}
