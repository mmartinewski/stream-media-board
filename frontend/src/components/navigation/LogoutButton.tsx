import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';
import { LogoutIcon } from './navIcons';

interface Props {
  collapsed?: boolean;
}

export default function LogoutButton({ collapsed = false }: Props) {
  const { logout } = useAuth();
  const { t } = useTranslation('auth');
  const [busy, setBusy] = useState(false);

  const handleLogout = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await logout();
    } finally {
      setBusy(false);
    }
  };

  const label = busy ? t('loggingOut') : t('logout');

  return (
    <button
      type="button"
      onClick={() => void handleLogout()}
      disabled={busy}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      className={
        'flex w-full items-center rounded-md text-sm font-medium text-text-muted transition-colors hover:bg-surface-soft hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-45 ' +
        (collapsed ? 'h-9 justify-center' : 'gap-3 px-3 py-2')
      }
    >
      <LogoutIcon className="h-4 w-4 shrink-0 opacity-80" />
      {collapsed ? <span className="sr-only">{label}</span> : <span>{label}</span>}
    </button>
  );
}
