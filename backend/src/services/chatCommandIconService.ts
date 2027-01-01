import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import type { Database as BetterDatabase } from 'better-sqlite3';
import type { AppPaths } from '../config/paths.js';
import {
  COMMAND_ICON_SIZES,
  deleteChatCommandIconsRow,
  getChatCommandIconRow,
  getChatCommandIconsDto,
  listChatCommandIconRows,
  upsertChatCommandIcons,
  type ChatCommandIconRow,
  type ChatCommandIconsDto,
  type CommandIconSize,
} from '../db/repositories/chatCommandIcons.js';
import { getChatCommandDtoById } from '../db/repositories/chatCommands.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  assertStoredPathUnderDir,
  resolveStoredMediaPath,
  toStoredMediaPath,
} from './storedMediaPaths.js';

// Twitch's Custom Reward icon fields accept PNG files up to 25 KB.
const MAX_ICON_BYTES = 25 * 1024;

export interface CommandIconUpload {
  28: Buffer | undefined;
  56: Buffer | undefined;
  112: Buffer | undefined;
}

export function parseCommandIconSize(raw: unknown): CommandIconSize {
  const size = Number(raw);
  if (size === 28 || size === 56 || size === 112) return size;
  throw new HttpError(400, 'Invalid icon size.', 'invalid_icon_size');
}

function iconFilePath(paths: AppPaths, commandId: number, size: CommandIconSize): string {
  return join(paths.mediaCommandIcons, `command_${commandId}_${size}.png`);
}

async function validateIcon(
  buffer: Buffer | undefined,
  size: CommandIconSize,
): Promise<void> {
  if (!buffer || buffer.byteLength === 0) {
    throw new HttpError(400, `Icon ${size}x${size} is required.`, 'missing_command_icon');
  }
  if (buffer.byteLength > MAX_ICON_BYTES) {
    throw new HttpError(400, 'Icon image is too large (max 25 KB).', 'command_icon_too_large');
  }
  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(buffer).metadata();
  } catch {
    throw new HttpError(400, 'Icon must be a valid PNG image.', 'invalid_command_icon');
  }
  if (
    metadata.format !== 'png' ||
    metadata.width !== size ||
    metadata.height !== size
  ) {
    throw new HttpError(
      400,
      `Icon must be a ${size}x${size} PNG image.`,
      'invalid_command_icon_dimensions',
    );
  }
}

export async function saveCommandIcons(
  db: BetterDatabase,
  paths: AppPaths,
  commandId: number,
  files: CommandIconUpload,
): Promise<ChatCommandIconsDto> {
  if (!getChatCommandDtoById(db, commandId)) {
    throw new HttpError(404, 'Chat command not found.', 'chat_command_not_found');
  }
  for (const size of COMMAND_ICON_SIZES) {
    await validateIcon(files[size], size);
  }
  mkdirSync(paths.mediaCommandIcons, { recursive: true });
  const storedPaths: Record<CommandIconSize, string> = { 28: '', 56: '', 112: '' };
  for (const size of COMMAND_ICON_SIZES) {
    const absolute = iconFilePath(paths, commandId, size);
    writeFileSync(absolute, files[size]!);
    storedPaths[size] = toStoredMediaPath(paths, absolute);
  }
  const version = String(Date.now());
  return upsertChatCommandIcons(db, {
    commandId,
    file28: storedPaths[28],
    file56: storedPaths[56],
    file112: storedPaths[112],
    version,
  });
}

export function getCommandIconPath(
  db: BetterDatabase,
  paths: AppPaths,
  commandId: number,
  size: CommandIconSize,
): string {
  const row = getChatCommandIconRow(db, commandId);
  if (!row) {
    throw new HttpError(404, 'Command icons not found.', 'command_icon_not_found');
  }
  const stored =
    size === 28 ? row.file_28 : size === 56 ? row.file_56 : row.file_112;
  assertStoredPathUnderDir(paths, paths.mediaCommandIcons, stored);
  const absolute = resolveStoredMediaPath(paths, stored);
  if (!existsSync(absolute)) {
    throw new HttpError(404, 'Command icon file not found.', 'command_icon_not_found');
  }
  return absolute;
}

function removeStoredIconPaths(paths: AppPaths, row: ChatCommandIconRow): void {
  for (const stored of [row.file_28, row.file_56, row.file_112]) {
    try {
      const absolute = resolveStoredMediaPath(paths, stored);
      if (existsSync(absolute)) unlinkSync(absolute);
    } catch {
      /* cleanup is best-effort */
    }
  }
}

export function removeCommandIcons(
  paths: AppPaths,
  db: BetterDatabase,
  commandId: number,
): void {
  const row = getChatCommandIconRow(db, commandId);
  if (!row) return;
  removeStoredIconPaths(paths, row);
  deleteChatCommandIconsRow(db, commandId);
}

/**
 * Removes icon files that are no longer referenced by chat_command_icons, e.g.
 * after a command is deleted through a media form transaction.
 */
export function cleanupOrphanCommandIcons(
  paths: AppPaths,
  db: BetterDatabase,
): number {
  if (!existsSync(paths.mediaCommandIcons)) return 0;
  const referenced = new Set(
    listChatCommandIconRows(db)
      .flatMap((row) => [row.file_28, row.file_56, row.file_112])
      .map((stored) => resolve(resolveStoredMediaPath(paths, stored)).toLowerCase()),
  );
  let removed = 0;
  for (const name of readdirSync(paths.mediaCommandIcons)) {
    if (!name.toLowerCase().endsWith('.png')) continue;
    const absolute = resolve(join(paths.mediaCommandIcons, name));
    if (referenced.has(absolute.toLowerCase())) continue;
    try {
      unlinkSync(absolute);
      removed += 1;
    } catch {
      /* noop */
    }
  }
  return removed;
}

export function getIconsForCommand(
  db: BetterDatabase,
  commandId: number,
): ChatCommandIconsDto | null {
  return getChatCommandIconsDto(db, commandId);
}
