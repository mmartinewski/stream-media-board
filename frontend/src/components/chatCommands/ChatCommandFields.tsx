import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChatCommandDto } from '../../lib/api';
import {
  createChatCommandDraft,
  suggestCommandForMedia,
  type ChatCommandDraft,
} from '../../lib/chatCommands';
import ConfirmDialog from '../ui/ConfirmDialog';
import { buttonClassName } from '../ui/buttonStyles';

interface Props {
  mediaType: 'clip' | 'gif';
  clipId?: number | null;
  gifExternalId?: string | null;
  title: string;
  existing?: ChatCommandDto | null;
  draft: ChatCommandDraft;
  onChange: (draft: ChatCommandDraft) => void;
  disabled?: boolean;
  error?: string | null;
  forceCreate?: boolean;
  allowRemove?: boolean;
}

export default function ChatCommandFields({
  mediaType,
  clipId,
  gifExternalId,
  title,
  existing,
  draft,
  onChange,
  disabled = false,
  error,
  forceCreate = false,
  allowRemove = true,
}: Props) {
  const { t } = useTranslation('chatCommands');
  const inputId = useId();
  const errorId = useId();
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const suggestion = suggestCommandForMedia({
    mediaType,
    clipId,
    title,
    gifExternalId,
  });
  const showFields = (Boolean(existing) || forceCreate || draft.create) && !draft.remove;
  const clipWillGenerateAfterSave =
    mediaType === 'clip' && !existing && !(clipId != null && clipId > 0);

  useEffect(() => {
    if (!showFields || existing || draft.commandTouched || !suggestion) return;
    if (draft.command === suggestion) return;
    onChange({ ...draft, command: suggestion });
  }, [draft, existing, onChange, showFields, suggestion]);

  const handleToggleCreate = (checked: boolean) => {
    if (checked) {
      onChange({
        ...draft,
        create: true,
        remove: false,
        command: draft.command || suggestion,
        enabled: draft.command ? draft.enabled : true,
        commandTouched: draft.command ? draft.commandTouched : false,
      });
    } else {
      onChange({ ...draft, create: false, remove: false });
    }
  };

  const handleUndoRemove = () => {
    onChange(createChatCommandDraft(existing));
  };

  if (draft.remove) {
    return (
      <div className="rounded-lg border border-red-500/30 bg-red-950/20 p-3">
        <p className="text-sm text-red-100">
          {t('fields.removePending')}
          {existing ? (
            <>
              {' '}
              <span className="font-mono">{existing.command}</span>
            </>
          ) : null}
        </p>
        <button
          type="button"
          onClick={handleUndoRemove}
          disabled={disabled}
          className={buttonClassName({ variant: 'secondary', size: 'sm', className: 'mt-2' })}
        >
          {t('fields.undoRemove')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!existing && !forceCreate ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.create}
            disabled={disabled}
            onChange={(event) => handleToggleCreate(event.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-surface accent-accent"
          />
          <span className="font-medium text-text">{t('fields.createLabel')}</span>
        </label>
      ) : null}

      {showFields ? (
        <>
          <div>
            <label htmlFor={inputId} className="block text-sm font-medium text-text">
              {t('fields.commandLabel')}
            </label>
            <input
              id={inputId}
              type="text"
              value={draft.command}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  ...draft,
                  command: event.target.value,
                  commandTouched: true,
                })
              }
              onBlur={(event) => {
                const normalized = event.target.value.trim().toLowerCase();
                if (!normalized) return;
                const next = normalized.startsWith('!') ? normalized : `!${normalized}`;
                if (next !== draft.command) {
                  onChange({ ...draft, command: next, commandTouched: true });
                }
              }}
              placeholder={t('fields.commandPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="mt-1 w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 font-mono text-sm text-text outline-none focus:border-accent disabled:opacity-50"
            />
            <p className="mt-1 text-xs text-text-muted">
              {clipWillGenerateAfterSave
                ? t('fields.commandHelpClipCreate')
                : t('fields.commandHelp')}
            </p>
            {!existing &&
            suggestion &&
            draft.command &&
            draft.command !== suggestion ? (
              <p className="mt-1 text-xs text-text-muted">
                {t('fields.suggestionHint', { command: suggestion })}
              </p>
            ) : null}
            {error ? (
              <p id={errorId} role="alert" className="mt-1 text-xs text-red-300">
                {error}
              </p>
            ) : null}
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.enabled}
              disabled={disabled}
              onChange={(event) => onChange({ ...draft, enabled: event.target.checked })}
              className="h-4 w-4 rounded border-surface accent-accent"
            />
            <span className="font-medium text-text">{t('fields.enabledLabel')}</span>
          </label>
          <p className="-mt-1 text-xs text-text-muted">{t('fields.enabledHelp')}</p>

          {allowRemove && existing ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setShowRemoveConfirm(true)}
              className={buttonClassName({ variant: 'danger', size: 'sm' })}
            >
              {t('fields.removeCommand')}
            </button>
          ) : null}
        </>
      ) : null}

      {showRemoveConfirm && existing ? (
        <ConfirmDialog
          title={t('removeConfirm.title', { command: existing.command })}
          description={t('removeConfirm.description', { command: existing.command })}
          confirmLabel={t('removeConfirm.confirm')}
          cancelLabel={t('removeConfirm.cancel')}
          onCancel={() => setShowRemoveConfirm(false)}
          onConfirm={() => {
            setShowRemoveConfirm(false);
            onChange({ ...draft, remove: true, create: false });
          }}
        />
      ) : null}
    </div>
  );
}
