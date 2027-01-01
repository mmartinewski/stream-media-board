import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { ChatCommandDto, ChatCommandMediaOption } from '../lib/api';
import { api, ApiError } from '../lib/api';
import {
  buildChatCommandMutation,
  buildChatCommandsMarkdown,
  createChatCommandDraft,
  createEmptyChatCommandDraft,
  mediaOptionSubtitle,
  suggestCommandForMedia,
  type ChatCommandDraft,
  type ChatCommandsStatus,
} from '../lib/chatCommands';
import { copyTextToClipboard } from '../lib/clipboard';
import PageHeader from '../components/ui/PageHeader';
import { PAGE_CONTENT_CLASS } from '../components/ui/pageLayout';
import SearchField, { SearchIcon } from '../components/ui/SearchField';
import EmptyState from '../components/ui/EmptyState';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import ShortFormDialog from '../components/ui/ShortFormDialog';
import { buttonClassName } from '../components/ui/buttonStyles';
import { useTopCenterToast } from '../components/TopCenterToast';
import ChatCommandFields from '../components/chatCommands/ChatCommandFields';
import TwitchDeviceAuthPanel from '../components/twitch/TwitchDeviceAuthPanel';
import { useTwitchDeviceAuth } from '../hooks/useTwitchDeviceAuth';
import { ChatCommandsIcon } from '../components/navigation/navIcons';

function commandMediaSubtitle(
  command: ChatCommandDto,
  t: TFunction<'chatCommands'>,
): string {
  if (command.media_type === 'gif') return t('list.gif');
  return command.clip_type === 'video' ? t('list.videoClip') : t('list.audioClip');
}

function optionSubtitle(
  option: ChatCommandMediaOption,
  t: TFunction<'chatCommands'>,
): string {
  const key = mediaOptionSubtitle(option);
  if (key === 'videoClip') return t('list.videoClip');
  if (key === 'audioClip') return t('list.audioClip');
  if (key === 'gif') return t('list.gif');
  return '';
}

export default function ChatCommandsPage() {
  const { t, i18n } = useTranslation('chatCommands');
  const { showToast, toastPortal } = useTopCenterToast();
  const [commands, setCommands] = useState<ChatCommandDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const commandSeq = useRef(0);

  const [status, setStatus] = useState<ChatCommandsStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const statusSeq = useRef(0);

  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ChatCommandDto | null>(null);
  const [removing, setRemoving] = useState(false);

  const [editTarget, setEditTarget] = useState<ChatCommandDto | null>(null);
  const [editDraft, setEditDraft] = useState<ChatCommandDraft>(createEmptyChatCommandDraft);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [markdownOpen, setMarkdownOpen] = useState(false);
  const [markdownText, setMarkdownText] = useState('');
  const [markdownLoading, setMarkdownLoading] = useState(false);
  const markdownHasCommands = markdownText.split('\n').some((line) => line.startsWith('- '));

  const [newOpen, setNewOpen] = useState(false);
  const [newKind, setNewKind] = useState<'clip' | 'gif'>('clip');
  const [newSearch, setNewSearch] = useState('');
  const [options, setOptions] = useState<ChatCommandMediaOption[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [selectedMedia, setSelectedMedia] = useState<ChatCommandMediaOption | null>(null);
  const [newDraft, setNewDraft] = useState<ChatCommandDraft>(createEmptyChatCommandDraft);
  const [newError, setNewError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const optionSeq = useRef(0);

  const loadCommands = useCallback(async (nextQuery: string) => {
    const seq = ++commandSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.getChatCommands(nextQuery.trim() || undefined);
      if (seq !== commandSeq.current) return;
      setCommands(res.commands);
    } catch (err) {
      if (seq !== commandSeq.current) return;
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === commandSeq.current) setLoading(false);
    }
  }, []);

  const loadStatus = useCallback(async (silent = false) => {
    const seq = ++statusSeq.current;
    if (!silent) {
      setStatusLoading(true);
      setStatusError(null);
    }
    try {
      const res = await api.getChatCommandsStatus();
      if (seq !== statusSeq.current) return;
      setStatus(res);
      setStatusError(null);
    } catch (err) {
      if (seq !== statusSeq.current) return;
      setStatusError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === statusSeq.current && !silent) setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    void loadCommands(query);
  }, [query, loadCommands]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (status?.listener.state !== 'connecting') return;
    const timer = window.setInterval(() => void loadStatus(true), 2000);
    return () => window.clearInterval(timer);
  }, [status?.listener.state, loadStatus]);

  const reloadAfterTwitchConnect = useCallback(async () => {
    showToast(t('status.connectedToast'), 'success');
    await Promise.all([loadStatus(), loadCommands(query)]);
  }, [loadCommands, loadStatus, query, showToast, t]);

  const {
    deviceAuth,
    connecting: twitchConnecting,
    start: startTwitchConnect,
    cancel: cancelTwitchConnect,
  } = useTwitchDeviceAuth({
    onConnected: reloadAfterTwitchConnect,
    onError: (message) => showToast(message, 'error'),
  });

  const handleToggle = async (command: ChatCommandDto) => {
    if (togglingId != null) return;
    setTogglingId(command.id);
    try {
      const res = await api.updateChatCommand(command.id, { enabled: !command.enabled });
      setCommands((current) =>
        current.map((item) => (item.id === command.id ? res.command : item)),
      );
      showToast(
        res.command.enabled
          ? t('feedback.enabled', { command: res.command.command })
          : t('feedback.disabled', { command: res.command.command }),
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleRemove = async () => {
    if (!removeTarget || removing) return;
    setRemoving(true);
    try {
      await api.deleteChatCommand(removeTarget.id);
      setCommands((current) => current.filter((item) => item.id !== removeTarget.id));
      showToast(t('feedback.removed'), 'success');
      setRemoveTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setRemoving(false);
    }
  };

  const openEdit = (command: ChatCommandDto) => {
    setEditTarget(command);
    setEditDraft(createChatCommandDraft(command));
    setEditError(null);
  };

  const handleEditSave = async () => {
    if (!editTarget || editSaving) return;
    const mutation = buildChatCommandMutation(editDraft, editTarget);
    if (!mutation || mutation.action !== 'save') return;
    if (!mutation.command || !mutation.command.trim()) {
      setEditError(t('fields.commandRequired'));
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      const res = await api.updateChatCommand(editTarget.id, {
        command: mutation.command,
        enabled: mutation.enabled,
      });
      setCommands((current) =>
        current.map((item) => (item.id === editTarget.id ? res.command : item)),
      );
      setEditTarget(null);
      showToast(t('feedback.updated'), 'success');
    } catch (err) {
      setEditError(err instanceof Error ? err.message : String(err));
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setEditSaving(false);
    }
  };

  const handleOpenMarkdown = async () => {
    if (markdownLoading) return;
    setMarkdownLoading(true);
    try {
      const res = await api.getChatCommands();
      setMarkdownText(
        buildChatCommandsMarkdown(
          res.commands,
          t('markdown.heading'),
          i18n.resolvedLanguage || i18n.language,
        ),
      );
      setMarkdownOpen(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setMarkdownLoading(false);
    }
  };

  const handleCopyMarkdown = async () => {
    const copied = await copyTextToClipboard(markdownText);
    showToast(copied ? t('markdown.copied') : t('markdown.copyError'), copied ? 'success' : 'error');
  };

  const openNewDialog = () => {
    setNewOpen(true);
    setNewKind('clip');
    setNewSearch('');
    setOptions([]);
    setOptionsError(null);
    setSelectedMedia(null);
    setNewDraft(createEmptyChatCommandDraft());
    setNewError(null);
  };

  useEffect(() => {
    if (!newOpen || selectedMedia) return;
    const seq = ++optionSeq.current;
    setOptionsLoading(true);
    setOptionsError(null);
    const timer = window.setTimeout(() => {
      void api
        .getChatCommandMediaOptions(newKind, newSearch.trim() || undefined)
        .then((res) => {
          if (seq !== optionSeq.current) return;
          setOptions(res.options);
        })
        .catch((err: unknown) => {
          if (seq !== optionSeq.current) return;
          setOptionsError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (seq === optionSeq.current) setOptionsLoading(false);
        });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [newOpen, selectedMedia, newKind, newSearch]);

  const selectMedia = (option: ChatCommandMediaOption) => {
    setSelectedMedia(option);
    setNewError(null);
    setNewDraft({
      create: true,
      remove: false,
      command: suggestCommandForMedia({
        mediaType: option.media_type,
        clipId: option.clip_id,
        title: option.title,
        gifExternalId: option.gif_external_id,
      }),
      enabled: true,
      commandTouched: false,
    });
  };

  const handleCreate = async () => {
    if (!selectedMedia || creating) return;
    const mutation = buildChatCommandMutation(newDraft, null);
    if (!mutation || mutation.action !== 'save') {
      setNewError(t('fields.commandRequired'));
      return;
    }
    if (!mutation.command && !mutation.auto_generate) {
      setNewError(t('fields.commandRequired'));
      return;
    }
    setCreating(true);
    setNewError(null);
    try {
      const media =
        selectedMedia.media_type === 'clip'
          ? ({ type: 'clip', clip_id: selectedMedia.clip_id! } as const)
          : ({
              type: 'gif',
              gif_provider: selectedMedia.gif_provider!,
              gif_external_id: selectedMedia.gif_external_id!,
            } as const);
      await api.createChatCommand({
        media,
        ...(mutation.command ? { command: mutation.command } : {}),
        enabled: mutation.enabled,
        ...(mutation.auto_generate ? { auto_generate: true } : {}),
      });
      setNewOpen(false);
      showToast(t('feedback.created'), 'success');
      await loadCommands(query);
    } catch (err) {
      setNewError(err instanceof Error ? err.message : String(err));
      if (err instanceof ApiError) {
        showToast(err.message, 'error');
      }
    } finally {
      setCreating(false);
    }
  };

  const showConnectButton =
    status != null &&
    status.twitch.client_id_configured &&
    (!status.twitch.connected ||
      (status.twitch.missing_required_scopes?.length ?? 0) > 0 ||
      status.listener.state === 'missing_scopes' ||
      status.listener.state === 'disconnected' ||
      status.listener.state === 'error');

  return (
    <>
      {toastPortal}
      <div className="pb-10">
        <PageHeader
          title={t('page.title')}
          description={t('page.description')}
          actions={
            <>
              <button
                type="button"
                onClick={() => void handleOpenMarkdown()}
                disabled={markdownLoading || loading}
                className={buttonClassName({ variant: 'secondary', size: 'sm' })}
              >
                {markdownLoading ? t('markdown.loading') : t('page.copyMarkdown')}
              </button>
              <button
                type="button"
                onClick={openNewDialog}
                className={buttonClassName({ variant: 'primary', size: 'sm' })}
              >
                {t('page.newCommand')}
              </button>
            </>
          }
        />

        <div className={PAGE_CONTENT_CLASS}>
          <section className="mb-5 rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
            <h2 className="text-sm font-semibold text-text">{t('status.title')}</h2>
            {statusLoading ? (
              <p role="status" className="mt-2 text-sm text-text-muted">
                {t('status.loading')}
              </p>
            ) : statusError ? (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <p className="text-sm text-red-300">
                  {t('status.loadError', { message: statusError })}
                </p>
                <button
                  type="button"
                  onClick={() => void loadStatus()}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('status.retry')}
                </button>
              </div>
            ) : status ? (
              <div className="mt-2 space-y-3">
                {!status.twitch.client_id_configured ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm text-text-muted">{t('status.notConfigured')}</p>
                    <Link
                      to="/settings/twitch-presets"
                      className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                    >
                      {t('status.openTwitchPresets')}
                    </Link>
                  </div>
                ) : !status.twitch.connected ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm text-text-muted">{t('status.disconnected')}</p>
                    {showConnectButton ? (
                      <button
                        type="button"
                        onClick={() => void startTwitchConnect()}
                        disabled={twitchConnecting}
                        className={buttonClassName({ variant: 'primary', size: 'sm' })}
                      >
                        {twitchConnecting ? t('status.connecting') : t('status.connect')}
                      </button>
                    ) : null}
                  </div>
                ) : (status.twitch.missing_required_scopes?.length ?? 0) > 0 ||
                  status.listener.state === 'missing_scopes' ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm text-amber-200">{t('status.missingScopes')}</p>
                    <button
                      type="button"
                      onClick={() => void startTwitchConnect()}
                      disabled={twitchConnecting}
                      className={buttonClassName({ variant: 'primary', size: 'sm' })}
                    >
                      {twitchConnecting ? t('status.connecting') : t('status.reconnect')}
                    </button>
                  </div>
                ) : status.listener.state === 'listening' ? (
                  <p className="text-sm text-emerald-200">
                    {t('status.listening', {
                      login: status.twitch.broadcaster_login ?? '',
                    })}
                  </p>
                ) : status.listener.state === 'connecting' ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm text-text-muted">{t('status.connectingState')}</p>
                    {status.listener.last_error ? (
                      <p className="text-xs text-red-300">
                        {t('status.lastError', { message: status.listener.last_error })}
                      </p>
                    ) : null}
                  </div>
                ) : status.listener.state === 'error' ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm text-red-300">
                      {t('status.errorState', {
                        message: status.listener.last_error ?? 'Unknown error',
                      })}
                    </p>
                    {showConnectButton ? (
                      <button
                        type="button"
                        onClick={() => void startTwitchConnect()}
                        disabled={twitchConnecting}
                        className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                      >
                        {twitchConnecting ? t('status.connecting') : t('status.reconnect')}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm text-text-muted">{t('status.listenerStopped')}</p>
                    {showConnectButton ? (
                      <button
                        type="button"
                        onClick={() => void startTwitchConnect()}
                        disabled={twitchConnecting}
                        className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                      >
                        {twitchConnecting ? t('status.connecting') : t('status.reconnect')}
                      </button>
                    ) : null}
                  </div>
                )}
                {status.listener.state === 'listening' && status.listener.last_error ? (
                  <p className="text-xs text-amber-200">
                    {t('status.lastError', { message: status.listener.last_error })}
                  </p>
                ) : null}
              </div>
            ) : null}
            {deviceAuth ? (
              <div className="mt-4">
                <TwitchDeviceAuthPanel
                  userCode={deviceAuth.user_code}
                  verificationUri={deviceAuth.verification_uri}
                  title={t('status.deviceTitle')}
                  openLabel={t('status.deviceOpen')}
                  codeLabel={t('status.deviceCode')}
                  authorizeLabel={t('status.deviceAuthorize')}
                  openButtonLabel={t('status.deviceOpenButton')}
                  cancelLabel={t('status.deviceCancel')}
                  onCancel={cancelTwitchConnect}
                />
              </div>
            ) : null}
          </section>

          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder={t('page.searchPlaceholder')}
              ariaLabel={t('page.searchLabel')}
              clearLabel={t('page.clearSearch')}
              className="w-full sm:max-w-sm"
            />
            <p className="text-sm text-text-muted sm:ml-auto" aria-live="polite">
              {t('page.count', { count: commands.length })}
            </p>
          </div>

          {loading ? (
            <div
              role="status"
              className="rounded-xl border border-surface/60 bg-bg-soft/60 p-8 text-center text-sm text-text-muted"
            >
              {t('page.loading')}
            </div>
          ) : loadError ? (
            <EmptyState
              icon={<ChatCommandsIcon className="h-5 w-5" />}
              title={t('page.loadErrorTitle')}
              description={t('page.loadErrorDescription', { message: loadError })}
              action={
                <button
                  type="button"
                  onClick={() => void loadCommands(query)}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('page.retry')}
                </button>
              }
            />
          ) : commands.length === 0 && !query.trim() ? (
            <EmptyState
              icon={<ChatCommandsIcon className="h-5 w-5" />}
              title={t('page.emptyTitle')}
              description={t('page.emptyDescription')}
              action={
                <button
                  type="button"
                  onClick={openNewDialog}
                  className={buttonClassName({ variant: 'primary', size: 'sm' })}
                >
                  {t('page.newCommand')}
                </button>
              }
            />
          ) : commands.length === 0 ? (
            <EmptyState
              icon={<SearchIcon className="h-5 w-5" />}
              title={t('page.noResultsTitle')}
              description={t('page.noResultsDescription')}
              action={
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('page.clearSearch')}
                </button>
              }
            />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {commands.map((command) => (
                <li key={command.id}>
                  <article className="flex h-full flex-col rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-all font-mono text-base font-semibold text-text">
                          {command.command}
                        </p>
                        <p className="mt-1 truncate text-sm text-text-muted" title={command.media_title}>
                          {command.media_title}
                        </p>
                        <p className="mt-0.5 text-xs text-text-muted/80">
                          {commandMediaSubtitle(command, t)}
                        </p>
                      </div>
                      <label className="flex shrink-0 items-center gap-2 text-xs text-text-muted">
                        <input
                          type="checkbox"
                          checked={command.enabled}
                          disabled={togglingId === command.id}
                          onChange={() => void handleToggle(command)}
                          aria-label={t('list.enabledLabel', { command: command.command })}
                          className="h-4 w-4 rounded border-surface accent-accent"
                        />
                        {togglingId === command.id ? t('list.saving') : null}
                      </label>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(command)}
                        aria-label={t('list.editLabel', { command: command.command })}
                        className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                      >
                        {t('list.edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoveTarget(command)}
                        aria-label={t('list.removeLabel', { command: command.command })}
                        className={buttonClassName({ variant: 'danger', size: 'sm' })}
                      >
                        {t('list.remove')}
                      </button>
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {editTarget ? (
        <ShortFormDialog
          title={t('editDialog.title')}
          description={t('editDialog.description', { title: editTarget.media_title })}
          submitLabel={t('editDialog.submit')}
          busyLabel={t('editDialog.busy')}
          cancelLabel={t('editDialog.cancel')}
          busy={editSaving}
          onCancel={() => {
            if (!editSaving) setEditTarget(null);
          }}
          onSubmit={() => void handleEditSave()}
        >
          <ChatCommandFields
            mediaType={editTarget.media_type}
            clipId={editTarget.clip_id}
            gifExternalId={editTarget.gif_external_id}
            title={editTarget.media_title}
            existing={editTarget}
            draft={editDraft}
            onChange={(next) => {
              setEditDraft(next);
              if (editError) setEditError(null);
            }}
            disabled={editSaving}
            error={editError}
            forceCreate
            allowRemove={false}
          />
        </ShortFormDialog>
      ) : null}

      {removeTarget ? (
        <ConfirmDialog
          title={t('removeConfirm.title', { command: removeTarget.command })}
          description={t('removeConfirm.description', { command: removeTarget.command })}
          confirmLabel={t('removeConfirm.confirm')}
          cancelLabel={t('removeConfirm.cancel')}
          busyLabel={t('removeConfirm.busy')}
          busy={removing}
          onCancel={() => {
            if (!removing) setRemoveTarget(null);
          }}
          onConfirm={() => void handleRemove()}
        />
      ) : null}

      {markdownOpen ? (
        <ShortFormDialog
          title={t('markdown.title')}
          description={t('markdown.description')}
          submitLabel={t('markdown.copy')}
          cancelLabel={t('markdown.cancel')}
          submitDisabled={!markdownHasCommands}
          onCancel={() => setMarkdownOpen(false)}
          onSubmit={() => void handleCopyMarkdown()}
        >
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-text">
              {t('markdown.textareaLabel')}
            </span>
            <textarea
              value={markdownText}
              onChange={(event) => setMarkdownText(event.target.value)}
              rows={8}
              className="w-full resize-y rounded-lg border border-surface/70 bg-bg px-3 py-2 font-mono text-sm text-text outline-none focus:border-accent"
            />
          </label>
          {!markdownHasCommands ? (
            <p className="text-xs text-amber-200">{t('markdown.empty')}</p>
          ) : null}
        </ShortFormDialog>
      ) : null}

      {newOpen ? (
        <ShortFormDialog
          title={t('newDialog.title')}
          description={t('newDialog.description')}
          submitLabel={t('newDialog.submit')}
          busyLabel={t('newDialog.busy')}
          cancelLabel={t('newDialog.cancel')}
          busy={creating}
          submitDisabled={!selectedMedia}
          onCancel={() => {
            if (!creating) setNewOpen(false);
          }}
          onSubmit={() => void handleCreate()}
        >
          {!selectedMedia ? (
            <>
              <div className="flex gap-1 rounded-lg border border-surface/60 bg-bg p-1">
                {(['clip', 'gif'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={newKind === kind}
                    onClick={() => {
                      setNewKind(kind);
                      setNewSearch('');
                      setOptions([]);
                    }}
                    className={
                      'flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ' +
                      (newKind === kind
                        ? 'bg-accent-strong text-white'
                        : 'text-text-muted hover:bg-surface-soft hover:text-text')
                    }
                  >
                    {kind === 'clip' ? t('newDialog.kindClips') : t('newDialog.kindGifs')}
                  </button>
                ))}
              </div>
              <SearchField
                value={newSearch}
                onChange={setNewSearch}
                placeholder={t('newDialog.searchPlaceholder')}
                ariaLabel={t('newDialog.searchLabel')}
                clearLabel={t('newDialog.clearSearch')}
              />
              <div className="max-h-64 overflow-y-auto rounded-lg border border-surface/60">
                {optionsLoading ? (
                  <p role="status" className="p-4 text-center text-sm text-text-muted">
                    {t('newDialog.loading')}
                  </p>
                ) : optionsError ? (
                  <p className="p-4 text-center text-sm text-red-300">
                    {t('newDialog.loadError', { message: optionsError })}
                  </p>
                ) : options.length === 0 ? (
                  <p className="p-4 text-center text-sm text-text-muted">
                    {newSearch.trim()
                      ? t('newDialog.noResults')
                      : newKind === 'clip'
                        ? t('newDialog.emptyClips')
                        : t('newDialog.emptyGifs')}
                  </p>
                ) : (
                  <ul className="divide-y divide-surface/40">
                    {options.map((option) => {
                      const key =
                        option.media_type === 'clip'
                          ? `clip:${option.clip_id}`
                          : `gif:${option.gif_provider}:${option.gif_external_id}`;
                      return (
                        <li key={key}>
                          <button
                            type="button"
                            onClick={() => selectMedia(option)}
                            className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-surface-soft/60"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm text-text">
                                {option.title}
                              </span>
                              <span className="block text-xs text-text-muted">
                                {optionSubtitle(option, t)}
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-surface/60 bg-bg p-3">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wide text-text-muted">
                    {t('newDialog.selected')}
                  </p>
                  <p className="mt-0.5 truncate text-sm font-medium text-text">
                    {selectedMedia.title}
                  </p>
                  <p className="text-xs text-text-muted">{optionSubtitle(selectedMedia, t)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMedia(null);
                    setNewDraft(createEmptyChatCommandDraft());
                    setNewError(null);
                  }}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('newDialog.change')}
                </button>
              </div>
              <ChatCommandFields
                mediaType={selectedMedia.media_type}
                clipId={selectedMedia.clip_id}
                gifExternalId={selectedMedia.gif_external_id}
                title={selectedMedia.title}
                existing={null}
                draft={newDraft}
                onChange={(next) => {
                  setNewDraft(next);
                  if (newError) setNewError(null);
                }}
                disabled={creating}
                error={newError}
                forceCreate
                allowRemove={false}
              />
            </>
          )}
        </ShortFormDialog>
      ) : null}
    </>
  );
}
