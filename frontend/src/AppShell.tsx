import { useLayoutEffect, useRef, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation } from 'react-router-dom';
import MediaToolbar from './components/MediaToolbar';
import AppSidebar from './components/navigation/AppSidebar';
import MobileNav from './components/navigation/MobileNav';
import { BrowseViewProvider } from './contexts/BrowseViewContext';
import { DashboardViewProvider } from './contexts/DashboardViewContext';
import { APP_SHELL_CONTENT_CLASS } from './lib/appShellLayout';

function parseCategoryId(pathname: string): number | null {
  const match = pathname.match(/^\/browse\/categories\/(\d+)$/);
  return match ? Number(match[1]) : null;
}

export default function AppShell() {
  const { pathname } = useLocation();
  const { t } = useTranslation('common');
  const isDashboard = pathname === '/';
  const isCategoryGrid = pathname === '/browse';
  const isFavorites = pathname === '/browse/favorites';
  const isCategoryFocus = isFavorites || parseCategoryId(pathname) != null;
  const showMediaToolbar = isDashboard || isCategoryGrid || isCategoryFocus;

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const previousPathnameRef = useRef(pathname);

  useLayoutEffect(() => {
    if (previousPathnameRef.current === pathname) return;
    previousPathnameRef.current = pathname;
    scrollRef.current?.scrollTo({ top: 0, left: 0 });
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  const handleSkipToContent = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    mainRef.current?.focus();
  };

  return (
    <DashboardViewProvider>
      <BrowseViewProvider>
        <div className="flex h-dvh overflow-hidden bg-bg text-text">
          <a
            href="#main-content"
            onClick={handleSkipToContent}
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[110] focus:rounded-md focus:border focus:border-accent focus:bg-bg focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-text focus:shadow-lg"
          >
            {t('accessibility.skipToContent')}
          </a>

          <AppSidebar />

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <MobileNav />

            <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
              {showMediaToolbar ? (
                <div className="sticky top-0 z-40 bg-bg-soft">
                  <MediaToolbar />
                </div>
              ) : null}

              <main
                id="main-content"
                ref={mainRef}
                tabIndex={-1}
                className={
                  (showMediaToolbar ? 'py-2 ' : 'py-4 ') +
                  APP_SHELL_CONTENT_CLASS +
                  ' outline-none'
                }
              >
                <Outlet />
              </main>
            </div>
          </div>
        </div>
      </BrowseViewProvider>
    </DashboardViewProvider>
  );
}
