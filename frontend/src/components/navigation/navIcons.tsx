interface IconProps {
  className?: string;
}

export function MenuIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function CloseIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

export function LanHelpIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10 2.5 16 4.5v4.8c0 3.6-2.4 6.4-6 8.2-3.6-1.8-6-4.6-6-8.2V4.5L10 2.5Z" />
      <path d="M7.5 9.5h5M10 7v5" />
    </svg>
  );
}

export function LogoutIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 4H5.5A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
      <path d="M12.5 6.5 16 10l-3.5 3.5M16 10H8" />
    </svg>
  );
}

export function CollapseSidebarIcon({ className, collapsed }: IconProps & { collapsed: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      {collapsed ? <path d="m8 5 5 5-5 5" /> : <path d="m12 5-5 5 5 5" />}
    </svg>
  );
}

export function ChecklistsIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <rect x="3" y="4" width="5" height="5" rx="1" />
      <path d="M4.5 6.5 5.8 7.8 7.5 5.5" />
      <path d="M10 6.5h7" />
      <rect x="3" y="11" width="5" height="5" rx="1" />
      <path d="M10 13.5h7" />
    </svg>
  );
}

export function GifsIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <rect x="3" y="5" width="14" height="10" rx="1.5" />
      <path d="M7 9h2M11 9h2M7 12h6" />
    </svg>
  );
}

export function CueSoundIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <path d="M4 8v4h2.5L10 15V5L6.5 8H4z" />
      <path d="M13 7.5a3.5 3.5 0 010 5" />
      <path d="M15.2 5.5a6.5 6.5 0 010 9" />
    </svg>
  );
}

export function MacrosIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <rect x="3" y="3" width="6" height="6" rx="1" />
      <rect x="11" y="3" width="6" height="6" rx="1" />
      <rect x="3" y="11" width="6" height="6" rx="1" />
      <rect x="11" y="11" width="6" height="6" rx="1" />
    </svg>
  );
}

export function PanelIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <rect x="2.5" y="3" width="6" height="6" rx="1" />
      <rect x="11.5" y="3" width="6" height="4" rx="1" />
      <rect x="11.5" y="9.5" width="6" height="7.5" rx="1" />
      <rect x="2.5" y="11.5" width="6" height="5.5" rx="1" />
    </svg>
  );
}

export function LayoutAreasIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <rect x="3" y="3" width="14" height="14" rx="1.5" />
      <path d="M3 10h14M10 3v14" />
    </svg>
  );
}

export function ContentPanelsIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <rect x="2.5" y="3.5" width="15" height="10.5" rx="1.5" />
      <path d="M7 17h6M10 14v3M6 7.5h8M6 10.5h5" />
    </svg>
  );
}

export function TwitchIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className={className} fill="currentColor">
      <path d="M4 3 2 6.5v9h3v3l3.5-3H13L18 11V3H4zm12 6.5-2.5 2.5h-3L8 15v-2.5H5.5V4.5H16v5z" />
      <path d="M12.5 6.5h1.5v4h-1.5zm-3 0H11v4H9.5z" />
    </svg>
  );
}

export function AlertsIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <path d="M10 3.5a4.5 4.5 0 0 1 4.5 4.5v2.8l1.2 2.4H4.3l1.2-2.4V8a4.5 4.5 0 0 1 4.5-4.5z" />
      <path d="M8.5 15.5a1.5 1.5 0 0 0 3 0" />
    </svg>
  );
}

export function WebhookEventsIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <path d="M4 6.5h8.5a3 3 0 1 1 0 6H9" />
      <path d="M16 13.5H7.5a3 3 0 1 1 0-6H11" />
      <path d="M7 4.5 4 6.5 7 8.5" />
      <path d="M13 15.5 16 13.5 13 11.5" />
    </svg>
  );
}

export function ChatCommandsIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h9A1.5 1.5 0 0 1 16 5.5v6A1.5 1.5 0 0 1 14.5 13H9l-3.5 3v-3H5.5A1.5 1.5 0 0 1 4 11.5v-6Z" />
      <path d="M8.2 7.2v3.6M8.2 12.3v.1M12.2 8.5c0-.7-.5-1.2-1.2-1.2s-1.2.5-1.2 1.1c0 1.5 2.4 1 2.4 2.5 0 .7-.5 1.1-1.2 1.1s-1.2-.4-1.2-1.1" />
    </svg>
  );
}
