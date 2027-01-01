import { HttpError } from '../middleware/errorHandler.js';

export const CHAT_COMMAND_MAX_BODY_LENGTH = 40;
export const CHAT_COMMAND_PATTERN = /^![a-z0-9_]{1,40}$/;

const INVALID_COMMAND_MESSAGE =
  'Command must start with ! and use 1-40 lowercase letters, numbers, or underscores.';

export function normalizeChatCommand(raw: string): string {
  let value = raw.trim().toLowerCase();
  if (!value) {
    throw new HttpError(400, 'Chat command is required.', 'invalid_chat_command');
  }
  if (!value.startsWith('!')) {
    value = `!${value}`;
  }
  if (!CHAT_COMMAND_PATTERN.test(value)) {
    throw new HttpError(400, INVALID_COMMAND_MESSAGE, 'invalid_chat_command');
  }
  return value;
}

export function slugifyChatCommandPart(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function suggestClipChatCommand(clipId: number): string {
  return `!cl${clipId}`;
}

export function suggestGifChatCommand(title: string, externalId?: string | null): string {
  let slug = slugifyChatCommandPart(title);
  if (!slug && externalId) {
    slug = slugifyChatCommandPart(externalId);
  }
  if (!slug) {
    slug = 'gif';
  }
  let body = `gif_${slug}`.slice(0, CHAT_COMMAND_MAX_BODY_LENGTH);
  body = body.replace(/_+$/g, '');
  if (!/^[a-z0-9_]{1,40}$/.test(body)) {
    body = 'gif_gif';
  }
  return `!${body}`;
}
