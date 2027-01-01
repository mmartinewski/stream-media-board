import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { TwitchRewardConfigDto } from '../../lib/api';
import {
  defaultRewardTitle,
  MAX_REWARD_TITLE_LENGTH,
  type BitsPowerUpDraft,
} from '../../lib/chatCommands';

interface Props {
  defaultTitle: string;
  existing?: TwitchRewardConfigDto | null;
  draft: BitsPowerUpDraft;
  onChange: (draft: BitsPowerUpDraft) => void;
  commandAvailable: boolean;
  disabled?: boolean;
  error?: string | null;
  showHeading?: boolean;
}

export default function BitsPowerUpFields({
  defaultTitle,
  existing,
  draft,
  onChange,
  commandAvailable,
  disabled = false,
  error,
  showHeading = true,
}: Props) {
  const { t } = useTranslation('chatCommands');
  const titleId = useId();
  const bitsId = useId();
  const errorId = useId();
  const resolvedDefaultTitle = defaultRewardTitle(defaultTitle);

  useEffect(() => {
    if (!commandAvailable || existing || draft.titleTouched) return;
    if (!draft.title && resolvedDefaultTitle) {
      onChange({ ...draft, title: resolvedDefaultTitle });
      return;
    }
    if (
      draft.title &&
      draft.title !== resolvedDefaultTitle &&
      !draft.titleTouched &&
      resolvedDefaultTitle
    ) {
      onChange({ ...draft, title: resolvedDefaultTitle });
    }
  }, [commandAvailable, defaultTitle, draft, existing, onChange, resolvedDefaultTitle]);

  if (!commandAvailable) {
    return (
      <div className="rounded-lg border border-surface/60 bg-bg-soft/40 p-3">
        {showHeading ? (
          <p className="text-sm font-medium text-text">{t('powerUp.title')}</p>
        ) : null}
        <p className="mt-1 text-xs text-text-muted">
          {existing ? t('powerUp.removedWithCommand') : t('powerUp.requiresCommand')}
        </p>
      </div>
    );
  }

  const syncText = (() => {
    if (!existing) return null;
    if (existing.sync_state === 'synced') {
      return <span className="text-emerald-300">{t('powerUp.syncSynced')}</span>;
    }
    if (existing.sync_state === 'pending') {
      return <span className="text-text-muted">{t('powerUp.syncPending')}</span>;
    }
    if (existing.sync_state === 'unmanaged') {
      return (
        <span className="text-amber-200">
          {t('powerUp.syncUnmanaged')}
          {existing.last_error ? ` ${existing.last_error}` : ''}
        </span>
      );
    }
    if (existing.sync_state === 'missing') {
      return <span className="text-amber-200">{t('powerUp.syncMissing')}</span>;
    }
    return (
      <span className="text-red-300">
        {t('powerUp.syncError', { message: existing.last_error ?? 'Unknown error' })}
      </span>
    );
  })();

  return (
    <div className="space-y-3 rounded-lg border border-surface/60 bg-bg-soft/40 p-3">
      {showHeading ? (
        <p className="text-sm font-medium text-text">{t('powerUp.title')}</p>
      ) : null}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.enabled}
          disabled={disabled}
          onChange={(event) => {
            const enabled = event.target.checked;
            onChange({
              ...draft,
              enabled,
              title: draft.title || resolvedDefaultTitle,
            });
          }}
          className="h-4 w-4 rounded border-surface accent-accent"
        />
        <span className="font-medium text-text">{t('powerUp.enableLabel')}</span>
      </label>

      {existing || draft.enabled ? (
        <>
          <div>
            <label htmlFor={titleId} className="block text-sm font-medium text-text">
              {t('powerUp.titleLabel')}
            </label>
            <input
              id={titleId}
              type="text"
              value={draft.title}
              maxLength={MAX_REWARD_TITLE_LENGTH}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  ...draft,
                  title: event.target.value,
                  titleTouched: true,
                })
              }
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="mt-1 w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
            />
            <p className="mt-1 text-xs text-text-muted">{t('powerUp.titleHelp')}</p>
          </div>
          <div>
            <label htmlFor={bitsId} className="block text-sm font-medium text-text">
              {t('powerUp.bitsLabel')}
            </label>
            <input
              id={bitsId}
              type="number"
              min={10}
              max={10000}
              step={1}
              value={draft.bits}
              disabled={disabled}
              onChange={(event) => onChange({ ...draft, bits: event.target.value })}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="mt-1 w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
            />
            <p className="mt-1 text-xs text-text-muted">{t('powerUp.bitsHint')}</p>
          </div>
          {error ? (
            <p id={errorId} role="alert" className="text-xs text-red-300">
              {error}
            </p>
          ) : null}
          {syncText ? <p className="text-xs">{syncText}</p> : null}
          <p className="text-xs text-amber-200/80">{t('powerUp.noRefund')}</p>
        </>
      ) : null}
    </div>
  );
}
