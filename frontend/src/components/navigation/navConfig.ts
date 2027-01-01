import type { ComponentType } from 'react';
import { GridViewIcon } from '../../contexts/DashboardViewContext';
import type nav from '../../i18n/locales/en/nav';
import {
  AlertsIcon,
  ChatCommandsIcon,
  ChecklistsIcon,
  ContentPanelsIcon,
  CueSoundIcon,
  GifsIcon,
  LanHelpIcon,
  LayoutAreasIcon,
  MacrosIcon,
  PanelIcon,
  TwitchIcon,
  WebhookEventsIcon,
} from './navIcons';

export type NavIcon = ComponentType<{ className?: string }>;

type NavGroupId = keyof (typeof nav)['groups'];
type NavItemId = keyof (typeof nav)['items'];

export interface NavItemDefinition {
  id: NavItemId;
  to: string;
  labelKey: `items.${NavItemId}`;
  icon: NavIcon;
  /** Route prefixes that keep this item active. */
  activeFor: readonly string[];
}

export interface NavGroupDefinition {
  id: NavGroupId;
  labelKey: `groups.${NavGroupId}`;
  items: readonly NavItemDefinition[];
}

export const NAV_GROUPS: readonly NavGroupDefinition[] = [
  {
    id: 'content',
    labelKey: 'groups.content',
    items: [
      {
        id: 'mediaBoard',
        to: '/',
        labelKey: 'items.mediaBoard',
        icon: GridViewIcon,
        activeFor: ['/', '/browse', '/clips'],
      },
      {
        id: 'gifs',
        to: '/gifs',
        labelKey: 'items.gifs',
        icon: GifsIcon,
        activeFor: ['/gifs'],
      },
      {
        id: 'checklists',
        to: '/checklists',
        labelKey: 'items.checklists',
        icon: ChecklistsIcon,
        activeFor: ['/checklists'],
      },
    ],
  },
  {
    id: 'live',
    labelKey: 'groups.live',
    items: [
      {
        id: 'panels',
        to: '/panel',
        labelKey: 'items.panels',
        icon: PanelIcon,
        activeFor: ['/panel'],
      },
      {
        id: 'chatCommands',
        to: '/chat-commands',
        labelKey: 'items.chatCommands',
        icon: ChatCommandsIcon,
        activeFor: ['/chat-commands'],
      },
      {
        id: 'obsMacros',
        to: '/macros',
        labelKey: 'items.obsMacros',
        icon: MacrosIcon,
        activeFor: ['/macros'],
      },
    ],
  },
  {
    id: 'overlays',
    labelKey: 'groups.overlays',
    items: [
      {
        id: 'contentPanels',
        to: '/content',
        labelKey: 'items.contentPanels',
        icon: ContentPanelsIcon,
        activeFor: ['/content'],
      },
      {
        id: 'layoutAreas',
        to: '/settings/layout-areas',
        labelKey: 'items.layoutAreas',
        icon: LayoutAreasIcon,
        activeFor: ['/settings/layout-areas'],
      },
      {
        id: 'alerts',
        to: '/settings/alert-triggers',
        labelKey: 'items.alerts',
        icon: AlertsIcon,
        activeFor: ['/settings/alert-triggers'],
      },
      {
        id: 'cueSound',
        to: '/settings/cue-sound',
        labelKey: 'items.cueSound',
        icon: CueSoundIcon,
        activeFor: ['/settings/cue-sound'],
      },
    ],
  },
  {
    id: 'integrations',
    labelKey: 'groups.integrations',
    items: [
      {
        id: 'twitchPresets',
        to: '/settings/twitch-presets',
        labelKey: 'items.twitchPresets',
        icon: TwitchIcon,
        activeFor: ['/settings/twitch-presets'],
      },
      {
        id: 'streamerbotEvents',
        to: '/settings/streamerbot-events',
        labelKey: 'items.streamerbotEvents',
        icon: WebhookEventsIcon,
        activeFor: ['/settings/streamerbot-events'],
      },
    ],
  },
  {
    id: 'system',
    labelKey: 'groups.system',
    items: [
      {
        id: 'lanHelp',
        to: '/settings/lan',
        labelKey: 'items.lanHelp',
        icon: LanHelpIcon,
        activeFor: ['/settings/lan'],
      },
    ],
  },
];

function matchesPrefix(pathname: string, prefix: string): boolean {
  if (prefix === '/') return pathname === '/';
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isNavItemActive(item: NavItemDefinition, pathname: string): boolean {
  return item.activeFor.some((prefix) => matchesPrefix(pathname, prefix));
}
