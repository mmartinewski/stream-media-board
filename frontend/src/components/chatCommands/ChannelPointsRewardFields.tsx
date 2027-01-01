import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { TwitchRewardConfigDto } from '../../lib/api';
import {
  defaultRewardTitle,
  MAX_REWARD_TITLE_LENGTH,
  type ChannelPointsRewardDraft,
} from '../../lib/chatCommands';

interface Props {
  defaultTitle: string;
  existing?: TwitchRewardConfigDto | null;
  draft: ChannelPointsRewardDraft;
  onChange: (draft: ChannelPointsRewardDraft) => void;
  commandAvailable: boolean;
  disabled?: boolean;
  error?: string | null;
  heading?: string;
}

export default function ChannelPointsRewardFields({
  defaultTitle,
  existing,
  draft,
  onChange,
  commandAvailable,
  disabled = false,
  error,
  heading,
}: Props) {
  const { t } = useTranslation('chatCommands');
  const titleId = useId();
  const costId = useId();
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
        <p className="text-sm font-medium text-text">
          {heading ?? t('reward.title')}
        </p>
        <p className="mt-1 text-xs text-text-muted">
          {existing ? t('reward.removedWithCommand') : t('reward.requiresCommand')}
        </p>
      </div>
    );
  }

  const syncText = (() => {
    if (!existing) return null;
    if (existing.sync_state === 'synced') {
      return <span className="text-emerald-300">{t('reward.syncSynced')}</span>;
    }
    if (existing.sync_state === 'pending') {
      return <span className="text-text-muted">{t('reward.syncPending')}</span>;
    }
    if (existing.sync_state === 'unmanaged') {
      return (
        <span className="text-amber-200">
          {t('reward.syncUnmanaged')}
          {existing.last_error ? ` ${existing.last_error}` : ''}
        </span>
      );
    }
    if (existing.sync_state === 'missing') {
      return <span className="text-amber-200">{t('reward.syncMissing')}</span>;
    }
    return (
      <span className="text-red-300">
        {t('reward.syncError', { message: existing.last_error ?? 'Unknown error' })}
      </span>
    );
  })();

  return (
    <div className="space-y-3 rounded-lg border border-surface/60 bg-bg-soft/40 p-3">
      <p className="text-sm font-medium text-text">{heading ?? t('reward.title')}</p>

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
        <span className="font-medium text-text">{t('reward.enableLabel')}</span>
      </label>

      {existing || draft.enabled ? (
        <>
          <div>
            <label htmlFor={titleId} className="block text-sm font-medium text-text">
              {t('reward.titleLabel')}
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
            <p className="mt-1 text-xs text-text-muted">{t('reward.titleHelp')}</p>
          </div>
          <div>
            <label htmlFor={costId} className="block text-sm font-medium text-text">
              {t('reward.costLabel')}
            </label>
            <input
              id={costId}
              type="number"
              min={1}
              max={1_000_000_000}
              step={1}
              value={draft.cost}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...draft, cost: event.target.value })
              }
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="mt-1 w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
            />
            <p className="mt-1 text-xs text-text-muted">{t('reward.costHint')}</p>
          </div>
          {error ? (
            <p id={errorId} role="alert" className="text-xs text-red-300">
              {error}
            </p>
          ) : null}
          {syncText ? <p className="text-xs">{syncText}</p> : null}
        </>
      ) : null}
    </div>
  );
}
