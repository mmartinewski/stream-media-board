import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { TwitchRewardConfigDto } from '../../lib/api';
import {
  defaultRewardTitle,
  MAX_REWARD_COOLDOWN_MINUTES,
  MAX_REWARD_DESCRIPTION_LENGTH,
  MAX_REWARD_STREAM_LIMIT,
  MAX_REWARD_TITLE_LENGTH,
  REWARD_BACKGROUND_COLOR_PRESETS,
  type ChannelPointsRewardDraft,
} from '../../lib/chatCommands';
import { buttonClassName } from '../ui/buttonStyles';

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
  const descriptionId = useId();
  const costId = useId();
  const backgroundColorId = useId();
  const cooldownId = useId();
  const maxPerStreamId = useId();
  const maxPerUserPerStreamId = useId();
  const errorId = useId();
  const resolvedDefaultTitle = defaultRewardTitle(defaultTitle);
  const colorPickerValue = /^#[0-9a-fA-F]{6}$/.test(draft.backgroundColor.trim())
    ? draft.backgroundColor.trim().toLowerCase()
    : '#9147ff';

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
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={descriptionId} className="block text-sm font-medium text-text">
                {t('reward.descriptionLabel')}
              </label>
              <span className="text-xs text-text-muted">
                {t('reward.descriptionCounter', {
                  length: String(draft.description.length),
                })}
              </span>
            </div>
            <textarea
              id={descriptionId}
              value={draft.description}
              rows={2}
              maxLength={MAX_REWARD_DESCRIPTION_LENGTH}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...draft, description: event.target.value })
              }
              className="mt-1 w-full resize-y rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
            />
            <p className="mt-1 text-xs text-text-muted">{t('reward.descriptionHelp')}</p>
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
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.isUserInputRequired}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...draft, isUserInputRequired: event.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-surface accent-accent"
            />
            <span>
              <span className="font-medium text-text">{t('reward.userInputLabel')}</span>
              <span className="mt-0.5 block text-xs text-text-muted">
                {t('reward.userInputHelp')}
              </span>
            </span>
          </label>
          <div>
            <label htmlFor={backgroundColorId} className="block text-sm font-medium text-text">
              {t('reward.backgroundColorLabel')}
            </label>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <input
                type="color"
                value={colorPickerValue}
                disabled={disabled}
                aria-label={t('reward.backgroundColorPickerLabel')}
                onChange={(event) =>
                  onChange({
                    ...draft,
                    backgroundColor: event.target.value.toUpperCase(),
                  })
                }
                className="h-9 w-12 cursor-pointer rounded border border-surface/70 bg-bg p-1 disabled:opacity-50"
              />
              <input
                id={backgroundColorId}
                type="text"
                value={draft.backgroundColor}
                maxLength={7}
                placeholder={t('reward.backgroundColorPlaceholder')}
                disabled={disabled}
                onChange={(event) =>
                  onChange({ ...draft, backgroundColor: event.target.value })
                }
                className="min-w-0 flex-1 rounded-lg border border-surface/70 bg-bg px-3 py-2 font-mono text-sm text-text outline-none focus:border-accent disabled:opacity-50"
              />
              {draft.backgroundColor ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange({ ...draft, backgroundColor: '' })}
                  className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                >
                  {t('reward.backgroundColorClear')}
                </button>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-text-muted">{t('reward.backgroundColorHelp')}</p>
            <p className="mt-2 text-xs font-medium text-text-muted">
              {t('reward.backgroundColorPresetsLabel')}
            </p>
            <div
              role="group"
              aria-label={t('reward.backgroundColorPresetsLabel')}
              className="mt-1 flex flex-wrap gap-1.5"
            >
              {REWARD_BACKGROUND_COLOR_PRESETS.map((color) => {
                const selected =
                  draft.backgroundColor.trim().toUpperCase() === color;
                return (
                  <button
                    key={color}
                    type="button"
                    disabled={disabled}
                    aria-label={t('reward.backgroundColorPresetLabel', { color })}
                    aria-pressed={selected}
                    title={color}
                    onClick={() => onChange({ ...draft, backgroundColor: color })}
                    className={
                      'h-7 w-7 rounded-md border border-white/10 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-45 ' +
                      (selected
                        ? 'scale-110 ring-2 ring-accent ring-offset-2 ring-offset-bg-soft'
                        : 'hover:scale-105')
                    }
                    style={{ backgroundColor: color }}
                  />
                );
              })}
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.shouldRedemptionsSkipRequestQueue}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  ...draft,
                  shouldRedemptionsSkipRequestQueue: event.target.checked,
                })
              }
              className="mt-0.5 h-4 w-4 rounded border-surface accent-accent"
            />
            <span>
              <span className="font-medium text-text">{t('reward.skipQueueLabel')}</span>
              <span className="mt-0.5 block text-xs text-text-muted">
                {t('reward.skipQueueHelp')}
              </span>
            </span>
          </label>
          <fieldset className="rounded-lg border border-surface/60 bg-bg-soft/40 p-3">
            <legend className="px-1 text-sm font-medium text-text">
              {t('reward.limitsTitle')}
            </legend>
            <div className="space-y-3">
              <div>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.isGlobalCooldownEnabled}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({
                        ...draft,
                        isGlobalCooldownEnabled: event.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-surface accent-accent"
                  />
                  <span>
                    <span className="font-medium text-text">{t('reward.cooldownLabel')}</span>
                    <span className="mt-0.5 block text-xs text-text-muted">
                      {t('reward.cooldownHelp')}
                    </span>
                  </span>
                </label>
                <input
                  id={cooldownId}
                  type="number"
                  min={1}
                  max={MAX_REWARD_COOLDOWN_MINUTES}
                  step={1}
                  value={draft.globalCooldownMinutes}
                  disabled={disabled || !draft.isGlobalCooldownEnabled}
                  aria-label={t('reward.cooldownInputLabel')}
                  onChange={(event) =>
                    onChange({
                      ...draft,
                      globalCooldownMinutes: event.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
                />
              </div>
              <div>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.isMaxPerStreamEnabled}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({
                        ...draft,
                        isMaxPerStreamEnabled: event.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-surface accent-accent"
                  />
                  <span>
                    <span className="font-medium text-text">{t('reward.maxPerStreamLabel')}</span>
                    <span className="mt-0.5 block text-xs text-text-muted">
                      {t('reward.maxPerStreamHelp')}
                    </span>
                  </span>
                </label>
                <input
                  id={maxPerStreamId}
                  type="number"
                  min={1}
                  max={MAX_REWARD_STREAM_LIMIT}
                  step={1}
                  value={draft.maxPerStream}
                  disabled={disabled || !draft.isMaxPerStreamEnabled}
                  aria-label={t('reward.maxPerStreamInputLabel')}
                  onChange={(event) =>
                    onChange({ ...draft, maxPerStream: event.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
                />
              </div>
              <div>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.isMaxPerUserPerStreamEnabled}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({
                        ...draft,
                        isMaxPerUserPerStreamEnabled: event.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-surface accent-accent"
                  />
                  <span>
                    <span className="font-medium text-text">{t('reward.maxPerUserLabel')}</span>
                    <span className="mt-0.5 block text-xs text-text-muted">
                      {t('reward.maxPerUserHelp')}
                    </span>
                  </span>
                </label>
                <input
                  id={maxPerUserPerStreamId}
                  type="number"
                  min={1}
                  max={MAX_REWARD_STREAM_LIMIT}
                  step={1}
                  value={draft.maxPerUserPerStream}
                  disabled={disabled || !draft.isMaxPerUserPerStreamEnabled}
                  aria-label={t('reward.maxPerUserInputLabel')}
                  onChange={(event) =>
                    onChange({ ...draft, maxPerUserPerStream: event.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
                />
              </div>
            </div>
          </fieldset>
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
