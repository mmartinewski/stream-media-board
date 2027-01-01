import WebSocket from 'ws';
import type { Database as BetterDatabase } from 'better-sqlite3';
import { logger } from '../lib/logger.js';
import {
  createTwitchEventSubSubscription,
  deleteTwitchEventSubSubscription,
  listTwitchEventSubSubscriptions,
  type TwitchEventSubSubscription,
} from './twitchHelix.js';

const DEFAULT_EVENTS_URL = 'wss://eventsub.wss.twitch.tv/ws';
const KEEPALIVE_TIMEOUT_MS = 35_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

export interface TwitchEventSubSubscriptionSpec {
  type: string;
  version: string;
  condition: Record<string, string>;
}

export type TwitchEventSubState =
  | 'connecting'
  | 'listening'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

export interface TwitchEventSubConnectionOptions {
  db: BetterDatabase;
  subscriptions: TwitchEventSubSubscriptionSpec[];
  onNotification: (subscriptionType: string, event: Record<string, unknown>) => void;
  onStateChange?: (state: TwitchEventSubState, error?: string | null) => void;
}

interface EventSubEnvelope {
  metadata?: {
    message_type?: string;
    subscription_type?: string;
  };
  payload?: {
    session?: {
      id?: string;
      reconnect_url?: string;
      keepalive_timeout_seconds?: number;
    };
    event?: Record<string, unknown>;
    subscription?: {
      id?: string;
      type?: string;
      status?: string;
    };
  };
}

function sameCondition(
  a: Record<string, string> | undefined,
  b: Record<string, string>,
): boolean {
  if (!a) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  return (
    aKeys.length === bKeys.length &&
    bKeys.every((key) => a[key] === b[key])
  );
}

/**
 * Minimal Twitch EventSub WebSocket connection. It is outbound-only (no new
 * public listener) and reuses the encrypted broadcaster token through Helix.
 */
export class TwitchEventSubConnection {
  private readonly db: BetterDatabase;
  private readonly subscriptions: TwitchEventSubSubscriptionSpec[];
  private readonly onNotification: TwitchEventSubConnectionOptions['onNotification'];
  private readonly onStateChange: TwitchEventSubConnectionOptions['onStateChange'];
  private ws: WebSocket | null = null;
  private stopped = true;
  private keepaliveTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private forceReconnectUrl: string | null = null;

  constructor(options: TwitchEventSubConnectionOptions) {
    this.db = options.db;
    this.subscriptions = options.subscriptions;
    this.onNotification = options.onNotification;
    this.onStateChange = options.onStateChange;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect(DEFAULT_EVENTS_URL);
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        ws.removeAllListeners();
        ws.close();
      } catch {
        /* noop */
      }
    }
    this.onStateChange?.('disconnected', null);
  }

  private clearTimers(): void {
    if (this.keepaliveTimer) {
      clearTimeout(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private connect(url: string): void {
    if (this.stopped) return;
    this.clearTimers();
    this.onStateChange?.(
      this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting',
      null,
    );

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      this.handleDisconnect(err instanceof Error ? err.message : String(err));
      return;
    }
    this.ws = ws;

    ws.on('message', (data) => {
      this.resetKeepalive();
      try {
        const envelope = JSON.parse(data.toString()) as EventSubEnvelope;
        void this.handleEnvelope(envelope);
      } catch (err) {
        logger.warn('twitch eventsub: invalid message', err);
      }
    });
    ws.on('error', (err) => {
      logger.warn('twitch eventsub: websocket error', err.message);
    });
    ws.on('close', () => {
      if (this.ws === ws) this.ws = null;
      this.handleDisconnect(null);
    });
    this.resetKeepalive();
  }

  private resetKeepalive(): void {
    if (this.keepaliveTimer) clearTimeout(this.keepaliveTimer);
    if (this.stopped) return;
    this.keepaliveTimer = setTimeout(() => {
      logger.warn('twitch eventsub: keepalive timeout, reconnecting');
      this.forceClose();
    }, KEEPALIVE_TIMEOUT_MS);
  }

  private forceClose(): void {
    const ws = this.ws;
    this.ws = null;
    if (!ws) {
      this.handleDisconnect('keepalive timeout');
      return;
    }
    try {
      ws.removeAllListeners();
      ws.close();
    } catch {
      /* noop */
    }
    this.handleDisconnect('keepalive timeout');
  }

  private handleDisconnect(error: string | null): void {
    this.clearTimers();
    if (this.stopped) return;
    if (error) {
      this.onStateChange?.('error', error);
      logger.warn(`twitch eventsub: ${error}`);
    }
    const delay = Math.min(
      MAX_RECONNECT_DELAY_MS,
      1000 * Math.pow(2, Math.min(this.reconnectAttempts, 5)),
    );
    this.reconnectAttempts += 1;
    const url = this.forceReconnectUrl ?? DEFAULT_EVENTS_URL;
    this.forceReconnectUrl = null;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect(url);
    }, delay);
  }

  private async handleEnvelope(envelope: EventSubEnvelope): Promise<void> {
    const messageType = envelope.metadata?.message_type;
    if (messageType === 'session_welcome') {
      const sessionId = envelope.payload?.session?.id;
      if (!sessionId) {
        this.forceClose();
        return;
      }
      try {
        await this.ensureSubscriptions(sessionId);
        this.reconnectAttempts = 0;
        this.onStateChange?.('listening', null);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.warn('twitch eventsub: subscription failed', message);
        this.onStateChange?.('error', message);
        this.forceClose();
      }
      return;
    }
    if (messageType === 'session_keepalive') {
      return;
    }
    if (messageType === 'session_reconnect') {
      const url = envelope.payload?.session?.reconnect_url;
      if (url) {
        this.forceReconnectUrl = url;
      }
      this.forceClose();
      return;
    }
    if (messageType === 'notification') {
      const type = envelope.metadata?.subscription_type;
      const event = envelope.payload?.event;
      if (type && event) {
        this.onNotification(type, event);
      }
      return;
    }
    if (messageType === 'revocation') {
      const status = envelope.payload?.subscription?.status ?? 'revoked';
      this.onStateChange?.('error', `Twitch revoked a subscription (${status}).`);
    }
  }

  private async ensureSubscriptions(sessionId: string): Promise<void> {
    for (const spec of this.subscriptions) {
      const existing = await listTwitchEventSubSubscriptions(this.db, spec.type);
      const matching = existing.filter(
        (subscription: TwitchEventSubSubscription) =>
          subscription.type === spec.type &&
          sameCondition(subscription.condition, spec.condition) &&
          subscription.status !== 'revoked',
      );
      if (matching.some((subscription) => subscription.transport?.session_id === sessionId)) {
        continue;
      }
      for (const old of matching) {
        try {
          await deleteTwitchEventSubSubscription(this.db, old.id);
        } catch (err) {
          logger.warn('twitch eventsub: failed to remove old subscription', err);
        }
      }
      await createTwitchEventSubSubscription(this.db, {
        type: spec.type,
        version: spec.version,
        condition: spec.condition,
        sessionId,
      });
    }
  }
}
