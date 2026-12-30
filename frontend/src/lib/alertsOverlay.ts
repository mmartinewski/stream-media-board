export type AlertKind =
  | 'follow'
  | 'sub'
  | 'sub_prime'
  | 'resub'
  | 'gift_sub'
  | 'gift_bomb'
  | 'pay_it_forward'
  | 'gift_paid_upgrade'
  | 'prime_paid_upgrade'
  | 'cheer'
  | 'raid'
  | 'channel_points'
  | 'hype_train_start'
  | 'hype_train_level'
  | 'hype_train_end'
  | 'unknown';

export interface AlertShowEvent {
  type: 'alert_show';
  id: string;
  kind: AlertKind;
  title: string;
  subtitle?: string;
  durationSec: number;
  eventType: string;
  variables: Record<string, string | number | boolean>;
}

export interface AlertHideEvent {
  type: 'alert_hide';
  id: string;
}

export type AlertsSseEvent = AlertShowEvent | AlertHideEvent;

export interface AlertDisplayState {
  id: string;
  kind: AlertKind;
  title: string;
  subtitle?: string;
  durationSec: number;
  eventType: string;
  variables: Record<string, string | number | boolean>;
}

export const ALERTS_OVERLAY_PATH = '/overlay/alerts';

export function getAlertsOverlayUrl(origin = window.location.origin): string {
  return `${origin.replace(/\/$/, '')}${ALERTS_OVERLAY_PATH}`;
}

export function getAlertsEventsUrl(): string {
  return '/api/alerts/events';
}

export const ALERT_KIND_LABELS: Record<AlertKind, string> = {
  follow: 'New follower',
  sub: 'New subscription',
  sub_prime: 'Prime subscription',
  resub: 'Subscription renewal',
  gift_sub: 'Gifted subscription',
  gift_bomb: 'Gift bomb',
  pay_it_forward: 'Gift paid forward',
  gift_paid_upgrade: 'Gifted sub upgraded',
  prime_paid_upgrade: 'Prime → paid',
  cheer: 'Bits',
  raid: 'Incoming raid',
  channel_points: 'Channel points',
  hype_train_start: 'Hype Train',
  hype_train_level: 'Hype Train',
  hype_train_end: 'Hype Train',
  unknown: 'Event',
};

export const ALERT_KIND_ICONS: Record<AlertKind, string> = {
  follow: '❤️',
  sub: '🎉',
  sub_prime: '⭐',
  resub: '💜',
  gift_sub: '🎁',
  gift_bomb: '🎁',
  pay_it_forward: '💜',
  gift_paid_upgrade: '💜',
  prime_paid_upgrade: '⭐',
  cheer: '💎',
  raid: '🚀',
  channel_points: '🎯',
  hype_train_start: '🚂',
  hype_train_level: '🔥',
  hype_train_end: '🎉',
  unknown: '✨',
};

/** Breve explicação de cada tipo de alerta (UI de gatilhos). */
export const ALERT_KIND_DESCRIPTIONS: Record<AlertKind, string> = {
  follow: 'Someone follows the channel for the first time.',
  sub: 'New paid subscription (Tier 1, 2, or 3).',
  sub_prime: 'New subscription using a Prime Gaming benefit.',
  resub: 'A viewer renews a subscription that was already active.',
  gift_sub: 'Someone gifts a subscription to another viewer.',
  gift_bomb: 'Someone gifts multiple subscriptions at once.',
  pay_it_forward: 'A gift recipient pays it forward by gifting someone else on the channel.',
  gift_paid_upgrade: 'A viewer upgrades a subscription they received as a gift.',
  prime_paid_upgrade: 'A viewer converts a Prime subscription into a paid subscription.',
  cheer: 'A viewer sends bits, with or without a chat message.',
  raid: 'Another channel redirects viewers to your stream.',
  channel_points: 'A viewer redeems a channel points reward.',
  hype_train_start: 'A Hype Train starts on the stream.',
  hype_train_level: 'The Hype Train levels up.',
  hype_train_end: 'The Hype Train ends.',
  unknown: 'Event not recognized by the app.',
};
