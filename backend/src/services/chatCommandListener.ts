import type { Database as BetterDatabase } from 'better-sqlite3';
import type { AppPaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import {
  getChatCommandDtoById,
  getEnabledChatCommandRowByCommand,
} from '../db/repositories/chatCommands.js';
import { logChatActivity } from '../db/repositories/chatActivity.js';
import { getTwitchAuthCredentials } from '../db/repositories/twitchSettings.js';
import { getTwitchIntegrationPublic } from '../db/repositories/twitchSettings.js';
import { logger } from '../lib/logger.js';

import {
  TwitchEventSubConnection,
  type TwitchEventSubState,
} from './twitchEventSubClient.js';
import {
  handleRewardRedemptionEvent,
  reconcilePendingRedemptions,
  syncAllRewardsWithTwitch,
} from './twitchRewardService.js';
import type { TwitchRewardRedemption } from './twitchHelix.js';
import {
  enqueueBitsPowerUpRedemption,
  enqueuePendingSpecificRedemptions,
  enqueueSpecificRedemption,
  playChatCommand,
  reconcileQueueRedemptionStatuses,
} from './playbackCoordinator.js';
import { syncAllPowerUpsWithTwitch } from './twitchPowerUpService.js';

export interface ChatMessageEventPayload {
  message_id?: string;
  chatter_user_id?: string;
  chatter_user_login?: string;
  chatter_user_name?: string;
  message?: { text?: string };
}

export type ChatCommandPlaybackPort = {
  playClip(clipId: number): void;
  playGif(provider: string, externalId: string): Promise<void>;
};

export type ChatCommandProcessStatus =
  | 'played'
  | 'queued'
  | 'blocked'
  | 'ignored'
  | 'failed';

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

  if (!playbackPort) {
    const outcome = await playChatCommand(paths, db, {
      commandId: row.id,
      viewerId: event.chatter_user_id ?? null,
      viewerLogin: event.chatter_user_login ?? null,
      viewerName: event.chatter_user_name ?? null,
    });
    const commandDto = getChatCommandDtoById(db, row.id);
    logChatActivity(db, {
      category: 'command',
      status: outcome.status,
      commandText: row.command,
      viewerName: event.chatter_user_name ?? event.chatter_user_login ?? null,
      mediaTitle: commandDto?.media_title ?? null,
      detail:
        outcome.status === 'blocked'
          ? outcome.reason
          : outcome.status === 'failed'
            ? outcome.error
            : null,
    });
    if (outcome.status === 'played') return 'played';
    if (outcome.status === 'queued') return 'queued';
    if (outcome.status === 'blocked') return 'blocked';
    logger.warn(`chat command ${row.command} failed: ${outcome.error}`);
    return 'failed';
  }

  const port = playbackPort;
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
      {
        type: 'channel.custom_power_up_redemption.add',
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
          if (result === 'played' || result === 'queued') {
            logger.info(`chat command processed (${result})`);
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
            if (!result) return;
            logger.info('channel points redemption recorded');
            if (result.kind === 'command' && result.local_status === 'queued') {
              enqueueSpecificRedemption(currentDb, result);
            }
          })
          .catch((err) => {
            logger.warn('channel points redemption handler failed', err);
          });
        return;
      }
      if (type === 'channel.custom_power_up_redemption.add') {
        void (async () => {
          try {
            const eventData = event as unknown as {
              id: string;
              user_id: string;
              user_login: string;
              user_name: string;
              redeemed_at: string;
              custom_power_up: { id: string; title: string; bits: number };
            };
            enqueueBitsPowerUpRedemption(currentDb, eventData);
          } catch (err) {
            logger.warn('bits power-up redemption handler failed', err);
          }
        })();
      }
    },
    onStateChange: (state, error) => {
      onConnectionState(state, error);
      if (state === 'listening') {
        void (async () => {
          try {
            await syncAllRewardsWithTwitch(db);
            await reconcilePendingRedemptions(db);
            enqueuePendingSpecificRedemptions(db);
            await reconcileQueueRedemptionStatuses(db);
          } catch (err) {
            logger.warn('twitch reward sync failed', err);
          }
          try {
            await syncAllPowerUpsWithTwitch(db);
          } catch (err) {
            logger.warn('twitch power-up sync failed', err);
          }
        })();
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
