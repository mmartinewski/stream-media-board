import type { Database as BetterDatabase } from 'better-sqlite3';
import type { AppPaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import { getEnabledChatCommandRowByCommand } from '../db/repositories/chatCommands.js';
import { getTwitchAuthCredentials } from '../db/repositories/twitchSettings.js';
import { getTwitchIntegrationPublic } from '../db/repositories/twitchSettings.js';
import { logger } from '../lib/logger.js';
import { playClipById } from './clipPlayback.js';
import { playMediaSearchById } from './mediaSearchPlayback.js';
import {
  TwitchEventSubConnection,
  type TwitchEventSubState,
} from './twitchEventSubClient.js';
import {
  handleRewardRedemptionEvent,
  syncAllRewardsWithTwitch,
} from './twitchRewardService.js';
import type { TwitchRewardRedemption } from './twitchHelix.js';

export interface ChatMessageEventPayload {
  message_id?: string;
  chatter_user_login?: string;
  chatter_user_name?: string;
  message?: { text?: string };
}

export type ChatCommandPlaybackPort = {
  playClip(clipId: number): void;
  playGif(provider: string, externalId: string): Promise<void>;
};

export type ChatCommandProcessStatus = 'played' | 'ignored' | 'failed';

export type ChatCommandListenerState =
  | 'disconnected'
  | 'connecting'
  | 'listening'
  | 'missing_scopes'
  | 'error';

export interface ChatCommandListenerStatus {
  state: ChatCommandListenerState;
  last_error: string | null;
  connected_at: string | null;
}

const CHAT_COMMAND_REGEX = /^![a-z0-9_]{1,40}$/;
const DEDUPE_TTL_MS = 5 * 60 * 1000;
const DEDUPE_MAX_ENTRIES = 500;
const seenMessageIds = new Map<string, number>();

let connection: TwitchEventSubConnection | null = null;
let listenerPaths: AppPaths | null = null;
let listenerState: ChatCommandListenerState = 'disconnected';
let listenerError: string | null = null;
let connectedAt: string | null = null;

export function resetChatCommandDedupe(): void {
  seenMessageIds.clear();
}

export function extractChatCommand(messageText: string | undefined): string | null {
  if (!messageText) return null;
  const firstToken = messageText.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (!CHAT_COMMAND_REGEX.test(firstToken)) return null;
  return firstToken;
}

function rememberMessage(messageId: string | undefined): boolean {
  if (!messageId) return true;
  const now = Date.now();
  for (const [id, timestamp] of seenMessageIds) {
    if (now - timestamp > DEDUPE_TTL_MS) {
      seenMessageIds.delete(id);
    } else {
      break;
    }
  }
  if (seenMessageIds.has(messageId)) return false;
  seenMessageIds.set(messageId, now);
  while (seenMessageIds.size > DEDUPE_MAX_ENTRIES) {
    const oldest = seenMessageIds.keys().next().value as string | undefined;
    if (!oldest) break;
    seenMessageIds.delete(oldest);
  }
  return true;
}

function defaultPlaybackPort(paths: AppPaths, db: BetterDatabase): ChatCommandPlaybackPort {
  return {
    playClip(clipId) {
      playClipById(paths, db, clipId);
    },
    async playGif(provider, externalId) {
      await playMediaSearchById(paths, db, provider, externalId);
    },
  };
}

export async function processChatCommandMessage(
  paths: AppPaths,
  db: BetterDatabase,
  event: ChatMessageEventPayload,
  playbackPort?: ChatCommandPlaybackPort,
): Promise<ChatCommandProcessStatus> {
  const command = extractChatCommand(event.message?.text);
  if (!command) return 'ignored';
  const row = getEnabledChatCommandRowByCommand(db, command);
  if (!row) return 'ignored';
  if (!rememberMessage(event.message_id)) return 'ignored';

  const port = playbackPort ?? defaultPlaybackPort(paths, db);
  try {
    if (row.clip_id != null) {
      port.playClip(row.clip_id);
    } else if (row.gif_provider && row.gif_external_id) {
      await port.playGif(row.gif_provider, row.gif_external_id);
    } else {
      return 'ignored';
    }
    return 'played';
  } catch (err) {
    logger.warn(
      `chat command ${row.command} failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return 'failed';
  }
}

function setState(state: ChatCommandListenerState, error?: string | null): void {
  listenerState = state;
  if (error !== undefined) listenerError = error;
  if (state === 'listening') {
    connectedAt = new Date().toISOString();
    listenerError = null;
  } else if (state === 'disconnected' || state === 'missing_scopes') {
    connectedAt = null;
  }
}

function onConnectionState(state: TwitchEventSubState, error?: string | null): void {
  if (state === 'listening') {
    setState('listening', null);
  } else if (state === 'error') {
    setState('error', error ?? 'Twitch EventSub error.');
  } else if (state === 'connecting' || state === 'reconnecting') {
    setState('connecting', null);
  } else {
    setState('disconnected', null);
  }
}

function stopActiveConnection(): void {
  if (connection) {
    connection.stop();
    connection = null;
  }
}

/**
 * Re-evaluates Twitch connection/scopes and (re)starts or stops the outbound
 * EventSub chat connection. Called on startup, auth changes and logout.
 */
export function refreshChatCommandListener(paths: AppPaths): ChatCommandListenerStatus {
  listenerPaths = paths;
  stopActiveConnection();
  const db = getDb(paths.databaseFile);
  const twitch = getTwitchIntegrationPublic(db);
  if (!twitch.connected) {
    setState('disconnected', null);
    return getChatCommandListenerStatus();
  }
  if (twitch.missing_required_scopes.length > 0) {
    setState('missing_scopes', 'Twitch permissions are missing. Reconnect the account.');
    return getChatCommandListenerStatus();
  }
  const broadcasterId = getTwitchAuthCredentials(db).broadcasterId;
  if (!broadcasterId) {
    setState('disconnected', null);
    return getChatCommandListenerStatus();
  }

  setState('connecting', null);
  connection = new TwitchEventSubConnection({
    db,
    subscriptions: [
      {
        type: 'channel.chat.message',
        version: '1',
        condition: {
          broadcaster_user_id: broadcasterId,
          user_id: broadcasterId,
        },
      },
      {
        type: 'channel.channel_points_custom_reward_redemption.add',
        version: '1',
        condition: { broadcaster_user_id: broadcasterId },
      },
    ],
    onNotification: (type, event) => {
      if (listenerPaths !== paths) return;
      const currentDb = getDb(paths.databaseFile);
      if (type === 'channel.chat.message') {
        void processChatCommandMessage(
          paths,
          currentDb,
          event as ChatMessageEventPayload,
        ).then((result) => {
          if (result === 'played') {
            logger.info('chat command processed');
          }
        });
        return;
      }
      if (type === 'channel.channel_points_custom_reward_redemption.add') {
        void handleRewardRedemptionEvent(
          currentDb,
          event as unknown as TwitchRewardRedemption & {
            reward?: { id: string; title: string; cost: number };
          },
        )
          .then((result) => {
            if (result) {
              logger.info('channel points redemption recorded');
            }
          })
          .catch((err) => {
            logger.warn('channel points redemption handler failed', err);
          });
      }
    },
    onStateChange: (state, error) => {
      onConnectionState(state, error);
      if (state === 'listening') {
        void syncAllRewardsWithTwitch(db).catch((err) => {
          logger.warn('twitch reward sync failed', err);
        });
      }
    },
  });
  connection.start();
  return getChatCommandListenerStatus();
}

export function startChatCommandListener(paths: AppPaths): void {
  refreshChatCommandListener(paths);
}

export function stopChatCommandListener(): void {
  listenerPaths = null;
  stopActiveConnection();
  setState('disconnected', null);
}

export function notifyTwitchConnectionChanged(paths: AppPaths): void {
  if (!listenerPaths) return;
  refreshChatCommandListener(paths);
}

export function getChatCommandListenerStatus(): ChatCommandListenerStatus {
  return {
    state: listenerState,
    last_error: listenerError,
    connected_at: connectedAt,
  };
}
