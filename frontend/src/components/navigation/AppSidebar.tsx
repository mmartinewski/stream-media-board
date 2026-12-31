import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readSidebarCollapsed, writeSidebarCollapsed } from '../../lib/sidebarPreferences';
import BrandLink from './BrandLink';
import LanguageSwitcher from './LanguageSwitcher';
import LogoutButton from './LogoutButton';
import { CollapseSidebarIcon } from './navIcons';
import SidebarNav from './SidebarNav';

export default function AppSidebar() {
  const { t } = useTranslation('shell');
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      writeSidebarCollapsed(next);
      return next;
    });
  }, []);

  const toggleLabel = collapsed ? t('expandSidebar') : t('collapseSidebar');

  return (
    <aside
      aria-label={t('navigation')}
      className={
        'hidden h-full shrink-0 flex-col border-r border-surface/50 bg-bg-soft transition-[width] duration-200 motion-reduce:transition-none lg:flex ' +
        (collapsed ? 'w-16' : 'w-60')
      }
    >
      <div
        className={
          'flex h-[84px] shrink-0 items-center border-b border-surface/50 ' +
          (collapsed ? 'justify-center px-2' : 'px-4')
        }
      >
        <BrandLink variant={collapsed ? 'icon' : 'lockup'} />
      </div>

      <SidebarNav collapsed={collapsed} />

      <div
        className={
          'shrink-0 space-y-2 border-t border-surface/50 ' + (collapsed ? 'p-2' : 'p-3')
        }
      >
        <LanguageSwitcher collapsed={collapsed} />
        <LogoutButton collapsed={collapsed} />
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? toggleLabel : undefined}
          title={collapsed ? toggleLabel : undefined}
          className={
            'flex w-full items-center rounded-md text-sm font-medium text-text-muted transition-colors hover:bg-surface-soft hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ' +
            (collapsed ? 'h-9 justify-center' : 'gap-3 px-3 py-2')
          }
        >
          <CollapseSidebarIcon
            collapsed={collapsed}
            className="h-4 w-4 shrink-0 opacity-80"
          />
          {collapsed ? (
            <span className="sr-only">{toggleLabel}</span>
          ) : (
            <span>{toggleLabel}</span>
          )}
        </button>
      </div>
    </aside>
  );
}
