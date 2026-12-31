import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { buttonClassName } from './ui/buttonStyles';

export default function RequireAuth({ children }: { children: ReactNode }) {
  const { loading, configured, authenticated, error, refresh } = useAuth();
  const { t } = useTranslation('auth');
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg px-4 text-text">
        <p role="status" className="text-sm text-text-muted">
          {t('loading')}
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg px-4 text-text">
        <div className="w-full max-w-sm rounded-xl border border-surface/60 bg-bg-soft p-6 shadow-2xl">
          <h1 className="text-lg font-semibold">{t('sessionErrorTitle')}</h1>
          <p role="alert" className="mt-2 text-sm text-red-300">
            {error}
          </p>
          <button
            type="button"
            onClick={() => void refresh()}
            className={buttonClassName({ variant: 'primary', className: 'mt-4 w-full' })}
          >
            {t('retry')}
          </button>
        </div>
      </div>
    );
  }

  if (!configured) {
    return <Navigate to="/setup" replace state={{ from: location.pathname + location.search }} />;
  }

  if (!authenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  return <>{children}</>;
}
