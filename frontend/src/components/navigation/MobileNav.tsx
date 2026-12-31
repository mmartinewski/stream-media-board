import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import BrandLink from './BrandLink';
import LanguageSwitcher from './LanguageSwitcher';
import LogoutButton from './LogoutButton';
import { CloseIcon, MenuIcon } from './navIcons';
import SidebarNav from './SidebarNav';

const DRAWER_ID = 'mobile-navigation-drawer';
const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)';
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export default function MobileNav() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { t } = useTranslation('shell');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const previousPathnameRef = useRef(pathname);

  const restoreTriggerFocus = useCallback(() => {
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const closeWithFocus = useCallback(() => {
    setOpen(false);
    restoreTriggerFocus();
  }, [restoreTriggerFocus]);

  const handleNavigate = useCallback(
    (to: string) => {
      setOpen(false);
      if (to === pathname) {
        restoreTriggerFocus();
      }
    },
    [pathname, restoreTriggerFocus],
  );

  // Route changes close the drawer without restoring focus to the trigger;
  // AppShell moves focus to the main content instead.
  useEffect(() => {
    if (previousPathnameRef.current === pathname) return;
    previousPathnameRef.current = pathname;
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const handleChange = () => {
      if (mediaQuery.matches) setOpen(false);
    };
    handleChange();
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeWithFocus();
        return;
      }
      if (event.key !== 'Tab') return;

      const drawer = drawerRef.current;
      if (!drawer) return;

      const focusable = Array.from(
        drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((element) => element.tabIndex !== -1);

      if (focusable.length === 0) {
        event.preventDefault();
        drawer.focus();
        return;
      }

      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;

      if (!drawer.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, closeWithFocus]);

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-surface/50 bg-bg-soft px-3 sm:px-4 lg:hidden">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-controls={DRAWER_ID}
          aria-label={t('openNavigation')}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-surface text-text-muted transition-colors hover:border-accent hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
        >
          <MenuIcon className="h-[18px] w-[18px]" />
        </button>
        <BrandLink className="min-w-0" />
      </header>

      {open
        ? createPortal(
            <>
              <button
                type="button"
                aria-label={t('closeNavigation')}
                onClick={closeWithFocus}
                className="fixed inset-0 z-[60] cursor-default bg-black/60"
              />
              <aside
                ref={drawerRef}
                id={DRAWER_ID}
                role="dialog"
                aria-modal="true"
                aria-label={t('navigation')}
                tabIndex={-1}
                className="fixed inset-y-0 left-0 z-[61] flex w-72 max-w-[85vw] flex-col border-r border-surface bg-bg shadow-2xl outline-none"
              >
                <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-surface/50 px-4">
                  <BrandLink
                    className="min-w-0"
                    onNavigate={() => handleNavigate('/')}
                  />
                  <button
                    ref={closeButtonRef}
                    type="button"
                    onClick={closeWithFocus}
                    aria-label={t('closeNavigation')}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-soft hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  >
                    <CloseIcon className="h-5 w-5" />
                  </button>
                </div>

                <SidebarNav onNavigate={handleNavigate} />

                <div className="shrink-0 space-y-2 border-t border-surface/50 p-3">
                  <LanguageSwitcher />
                  <LogoutButton />
                </div>
              </aside>
            </>,
            document.body,
          )
        : null}
    </>
  );
}
