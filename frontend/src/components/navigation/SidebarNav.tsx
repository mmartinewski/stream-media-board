import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { isNavItemActive, NAV_GROUPS } from './navConfig';

interface Props {
  collapsed?: boolean;
  onNavigate?: (to: string) => void;
}

export default function SidebarNav({ collapsed = false, onNavigate }: Props) {
  const { t } = useTranslation('nav');
  const { t: tShell } = useTranslation('shell');
  const { pathname } = useLocation();
  const idPrefix = useId();

  return (
    <nav
      aria-label={tShell('mainNavigation')}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3"
    >
      {NAV_GROUPS.map((group, groupIndex) => {
        const headingId = `${idPrefix}-${group.id}`;
        return (
          <section
            key={group.id}
            aria-labelledby={headingId}
            className={
              groupIndex > 0 ? 'mt-3 border-t border-surface/50 pt-3' : undefined
            }
          >
            <h2
              id={headingId}
              className={
                collapsed
                  ? 'sr-only'
                  : 'px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted/80'
              }
            >
              {t(group.labelKey)}
            </h2>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const active = isNavItemActive(item, pathname);
                const Icon = item.icon;
                const label = t(item.labelKey);
                return (
                  <li key={item.id}>
                    <Link
                      to={item.to}
                      onClick={() => onNavigate?.(item.to)}
                      aria-current={active ? 'page' : undefined}
                      title={collapsed ? label : undefined}
                      className={
                        'flex items-center rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ' +
                        (collapsed ? 'justify-center px-0 py-2.5 ' : 'gap-3 px-3 py-2.5 ') +
                        (active
                          ? 'bg-accent/15 text-text'
                          : 'text-text-muted hover:bg-surface-soft hover:text-text')
                      }
                    >
                      <Icon
                        className={
                          'h-4 w-4 shrink-0 ' + (active ? 'opacity-100' : 'opacity-75')
                        }
                      />
                      <span className={collapsed ? 'sr-only' : 'truncate'}>{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}
