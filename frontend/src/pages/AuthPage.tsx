import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { buttonClassName } from '../components/ui/buttonStyles';
import { useAuth } from '../contexts/AuthContext';
import { APP_DISPLAY_NAME } from '../lib/appName';

const MIN_PASSWORD_LENGTH = 8;

interface Props {
  mode: 'login' | 'setup';
}

interface LocationState {
  from?: string;
}

export default function AuthPage({ mode }: Props) {
  const { loading, configured, authenticated, error: sessionError, refresh, setup, login } = useAuth();
  const { t } = useTranslation('auth');
  const navigate = useNavigate();
  const location = useLocation();
  const passwordId = useId();
  const confirmId = useId();
  const errorId = useId();
  const passwordRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const state = (location.state ?? null) as LocationState | null;
  const from = state?.from && state.from.startsWith('/') ? state.from : '/';

  useEffect(() => {
    if (loading) return;
    if (authenticated) {
      navigate(from, { replace: true });
      return;
    }
    if (mode === 'setup' && configured) {
      navigate('/login', { replace: true });
      return;
    }
    if (mode === 'login' && !configured) {
      navigate('/setup', { replace: true });
    }
  }, [loading, authenticated, configured, mode, navigate, from]);

  useEffect(() => {
    if (!loading && !sessionError) {
      passwordRef.current?.focus();
    }
  }, [loading, sessionError, mode]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg px-4 text-text">
        <p role="status" className="text-sm text-text-muted">
          {t('loading')}
        </p>
      </div>
    );
  }

  if (sessionError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg px-4 text-text">
        <div className="w-full max-w-sm rounded-xl border border-surface/60 bg-bg-soft p-6 shadow-2xl">
          <h1 className="text-lg font-semibold">{t('sessionErrorTitle')}</h1>
          <p role="alert" className="mt-2 text-sm text-red-300">
            {sessionError}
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

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!password) return;
    if (mode === 'setup') {
      if (password.length < MIN_PASSWORD_LENGTH) {
        setFormError(t('errors.passwordTooShort'));
        return;
      }
      if (password !== confirmPassword) {
        setFormError(t('errors.passwordMismatch'));
        return;
      }
    }
    setSaving(true);
    try {
      if (mode === 'setup') {
        await setup(password);
      } else {
        await login(password);
      }
      navigate(from, { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setSaving(false);
    }
  };

  const errorMessage = formError;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-4 py-8 text-text">
      <main className="w-full max-w-sm">
        <div className="rounded-xl border border-surface/60 bg-bg-soft p-6 shadow-2xl">
          <img
            src="/brand/smb-lockup.png"
            alt=""
            draggable={false}
            className="mx-auto h-16 w-auto max-w-full select-none object-contain"
          />
          <h1 className="mt-4 text-center text-lg font-semibold">
            {mode === 'setup' ? t('setup.title') : t('login.title')}
          </h1>
          <p className="mt-1 text-center text-sm text-text-muted">
            {mode === 'setup' ? t('setup.description') : t('login.description')}
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
            <div>
              <label htmlFor={passwordId} className="mb-1 block text-sm font-medium">
                {t('passwordLabel')}
              </label>
              <input
                ref={passwordRef}
                id={passwordId}
                name="password"
                type="password"
                autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                required
                minLength={mode === 'setup' ? MIN_PASSWORD_LENGTH : undefined}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={saving}
                aria-describedby={mode === 'setup' ? `${passwordId}-hint` : undefined}
                className="w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-60"
              />
              {mode === 'setup' ? (
                <p id={`${passwordId}-hint`} className="mt-1 text-xs text-text-muted">
                  {t('setup.passwordHint')}
                </p>
              ) : null}
            </div>

            {mode === 'setup' ? (
              <div>
                <label htmlFor={confirmId} className="mb-1 block text-sm font-medium">
                  {t('setup.confirmLabel')}
                </label>
                <input
                  id={confirmId}
                  name="confirm_password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  disabled={saving}
                  className="w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            ) : null}

            {errorMessage ? (
              <p id={errorId} role="alert" className="text-sm text-red-300">
                {errorMessage}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={saving || !password || (mode === 'setup' && !confirmPassword)}
              aria-busy={saving}
              className={buttonClassName({ variant: 'primary', className: 'w-full' })}
            >
              {saving
                ? mode === 'setup'
                  ? t('setup.submitting')
                  : t('login.submitting')
                : mode === 'setup'
                  ? t('setup.submit')
                  : t('login.submit')}
            </button>
          </form>
        </div>
        <p className="mt-4 text-center text-xs text-text-muted">{APP_DISPLAY_NAME}</p>
      </main>
    </div>
  );
}
