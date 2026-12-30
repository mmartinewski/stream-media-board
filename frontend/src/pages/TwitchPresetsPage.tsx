import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  api,
  TWITCH_STREAM_LANGUAGES,
  type TwitchCategoryResult,
  type TwitchContentClassificationLabel,
  type TwitchIntegrationStatus,
  type TwitchStreamPreset,
  type TwitchStreamPresetInput,
} from '../lib/api';
import { useTopCenterToast } from '../components/TopCenterToast';
import { TwitchIcon } from '../components/navigation/navIcons';
import ContentClassificationDropdown from '../components/twitch/ContentClassificationDropdown';
import CardActionMenu from '../components/ui/CardActionMenu';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import SearchField, { SearchIcon } from '../components/ui/SearchField';
import SearchableSelect from '../components/ui/SearchableSelect';
import { PlusIcon } from '../components/ui/icons';
import { buttonClassName } from '../components/ui/buttonStyles';
import { PAGE_CONTENT_CLASS } from '../components/ui/pageLayout';
import type { ContentItemDto, ContentPanelDto } from '../lib/contentPanels';

type PresetForm = TwitchStreamPresetInput;

const EMPTY_FORM: PresetForm = {
  name: '',
  sort_order: 0,
  title: '',
  game_id: '',
  game_name: '',
  game_box_art_url: '',
  tags: [],
  broadcaster_language: 'pt',
  content_classification_labels: [],
  is_branded_content: false,
  content_panels: [],
};

const FIELD_CLASS =
  'w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none transition-colors placeholder:text-text-muted/60 focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50';

function presetToForm(preset: TwitchStreamPreset): PresetForm {
  return {
    name: preset.name,
    sort_order: preset.sort_order,
    title: preset.title,
    game_id: preset.game_id,
    game_name: preset.game_name,
    game_box_art_url: preset.game_box_art_url,
    tags: [...preset.tags],
    broadcaster_language: preset.broadcaster_language,
    content_classification_labels: [...preset.content_classification_labels],
    is_branded_content: preset.is_branded_content,
    content_panels: preset.content_panels.map((mapping) => ({ ...mapping })),
  };
}

export default function TwitchPresetsPage() {
  const { t } = useTranslation('twitchPresets');
  const { t: tContent } = useTranslation('contentPanels');
  const [searchParams, setSearchParams] = useSearchParams();
  const [status, setStatus] = useState<TwitchIntegrationStatus | null>(null);
  const [presets, setPresets] = useState<TwitchStreamPreset[]>([]);
  const [search, setSearch] = useState('');
  const [contentLabels, setContentLabels] = useState<TwitchContentClassificationLabel[]>([]);
  const [contentPanels, setContentPanels] = useState<ContentPanelDto[]>([]);
  const [contentItems, setContentItems] = useState<ContentItemDto[]>([]);
  const [lockedContentLabels, setLockedContentLabels] = useState<string[]>([]);
  const [lockedLabelsLoading, setLockedLabelsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | 'new' | null>(null);
  const [form, setForm] = useState<PresetForm>(EMPTY_FORM);
  const [editingBaseline, setEditingBaseline] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<TwitchStreamPreset | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const deleteReturnFocusRef = useRef<HTMLElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [applyingId, setApplyingId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [categoryInput, setCategoryInput] = useState('');
  const [categoryResults, setCategoryResults] = useState<TwitchCategoryResult[]>([]);
  const [categorySearching, setCategorySearching] = useState(false);
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [tagSuggestions, setTagSuggestions] = useState<string[]>([]);
  const [tagSearching, setTagSearching] = useState(false);
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const [tagHighlightIndex, setTagHighlightIndex] = useState(-1);
  const [deviceAuth, setDeviceAuth] = useState<{
    user_code: string;
    verification_uri: string;
    interval: number;
  } | null>(null);
  const categoryDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tagDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tagListRef = useRef<HTMLUListElement>(null);
  const devicePollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { showToast, toastPortal } = useTopCenterToast();

  const showError = useCallback(
    (err: unknown) => {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    },
    [showToast],
  );

  const reload = useCallback(async () => {
    setLoadError(null);
    try {
      const [statusRes, presetsRes, panelsRes, itemsRes] = await Promise.all([
        api.getTwitchStatus(),
        api.getTwitchPresets(),
        api.getContentPanels(),
        api.getContentItems(),
      ]);
      setStatus(statusRes);
      setPresets(presetsRes.presets);
      setContentPanels(panelsRes.panels);
      setContentItems(itemsRes.items);
      if (statusRes.connected) {
        try {
          const labelsRes = await api.getTwitchContentLabels();
          setContentLabels(labelsRes.labels);
        } catch {
          /* labels require connection */
        }
      } else {
        setContentLabels([]);
      }
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : String(err));
      throw err;
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void reload()
      .catch(() => {
        /* loadError renders the retry state */
      })
      .finally(() => setLoading(false));
  }, [reload]);

  useEffect(() => {
    const oauth = searchParams.get('oauth');
    const oauthError = searchParams.get('oauth_error');
    if (oauth === 'success') {
      showToast(t('feedback.connected'), 'success');
      setSearchParams({}, { replace: true });
      void reload().catch(showError);
    } else if (oauthError) {
      showToast(t('feedback.oauthError', { message: oauthError }), 'error');
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, reload, showError, showToast, t]);

  useEffect(() => {
    if (!status?.connected || !categoryMenuOpen) {
      setCategoryResults([]);
      return;
    }
    if (categoryDebounce.current) clearTimeout(categoryDebounce.current);
    if (!categoryInput.trim()) {
      setCategoryResults([]);
      return;
    }
    categoryDebounce.current = setTimeout(() => {
      setCategorySearching(true);
      void api
        .searchTwitchCategories(categoryInput)
        .then((res) => setCategoryResults(res.categories))
        .catch(() => setCategoryResults([]))
        .finally(() => setCategorySearching(false));
    }, 300);
    return () => {
      if (categoryDebounce.current) clearTimeout(categoryDebounce.current);
    };
  }, [categoryInput, categoryMenuOpen, status?.connected]);

  useEffect(() => {
    if (!status?.connected || !tagMenuOpen) {
      setTagSuggestions([]);
      return;
    }
    if (tagDebounce.current) clearTimeout(tagDebounce.current);
    if (!tagInput.trim()) {
      setTagSuggestions([]);
      return;
    }
    tagDebounce.current = setTimeout(() => {
      setTagSearching(true);
      void api
        .searchTwitchTags(tagInput, form.game_id || undefined)
        .then((res) => setTagSuggestions(res.tags))
        .catch(() => setTagSuggestions([]))
        .finally(() => setTagSearching(false));
    }, 250);
    return () => {
      if (tagDebounce.current) clearTimeout(tagDebounce.current);
    };
  }, [tagInput, tagMenuOpen, status?.connected, form.game_id]);

  useEffect(() => {
    setTagHighlightIndex(-1);
  }, [tagInput, tagSuggestions]);

  useEffect(() => {
    if (tagHighlightIndex < 0 || !tagListRef.current) return;
    const item = tagListRef.current.children[tagHighlightIndex] as HTMLElement | undefined;
    item?.scrollIntoView({ block: 'nearest' });
  }, [tagHighlightIndex]);

  const fetchLockedLabels = useCallback(
    async (gameId: string) => {
      if (!status?.connected || !gameId.trim()) {
        setLockedContentLabels([]);
        return;
      }
      setLockedLabelsLoading(true);
      try {
        const res = await api.getTwitchLockedContentLabels(gameId);
        setLockedContentLabels(res.locked);
      } catch {
        setLockedContentLabels([]);
      } finally {
        setLockedLabelsLoading(false);
      }
    },
    [status?.connected],
  );

  useEffect(() => {
    void fetchLockedLabels(form.game_id);
  }, [form.game_id, fetchLockedLabels]);

  const stopDevicePoll = useCallback(() => {
    if (devicePollTimer.current) {
      clearTimeout(devicePollTimer.current);
      devicePollTimer.current = null;
    }
  }, []);

  useEffect(() => () => stopDevicePoll(), [stopDevicePoll]);

  const scheduleDevicePoll = useCallback(
    (intervalSec: number) => {
      stopDevicePoll();
      devicePollTimer.current = setTimeout(() => {
        void (async () => {
          try {
            const result = await api.pollTwitchDeviceAuth();
            if (result.status === 'connected') {
              stopDevicePoll();
              setDeviceAuth(null);
              setStatus(result);
              showToast(t('feedback.connected'), 'success');
              await reload();
              return;
            }
            if (result.status === 'error') {
              stopDevicePoll();
              setDeviceAuth(null);
              showToast(result.message, 'error');
              return;
            }
            const nextInterval =
              result.status === 'slow_down' ? result.interval : intervalSec;
            scheduleDevicePoll(nextInterval);
          } catch (err: unknown) {
            stopDevicePoll();
            setDeviceAuth(null);
            showError(err);
          }
        })();
      }, intervalSec * 1000);
    },
    [reload, showError, showToast, stopDevicePoll, t],
  );

  const resetEditorFields = useCallback(() => {
    setCategoryInput('');
    setCategoryResults([]);
    setCategoryMenuOpen(false);
    setTagInput('');
    setTagSuggestions([]);
    setTagMenuOpen(false);
    setTagHighlightIndex(-1);
  }, []);

  const openEdit = useCallback(
    (preset: TwitchStreamPreset) => {
      const nextForm = presetToForm(preset);
      setEditingId(preset.id);
      setForm(nextForm);
      setEditingBaseline(JSON.stringify(nextForm));
      resetEditorFields();
    },
    [resetEditorFields],
  );

  const startNew = useCallback(() => {
    const nextForm = { ...EMPTY_FORM, sort_order: presets.length * 10 };
    setEditingId('new');
    setForm(nextForm);
    setEditingBaseline(JSON.stringify(nextForm));
    resetEditorFields();
  }, [presets.length, resetEditorFields]);

  const closeEditor = useCallback(() => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setEditingBaseline('');
    resetEditorFields();
  }, [resetEditorFields]);

  const handleSave = async () => {
    setSaving(true);
    try {
      if (editingId === 'new') {
        const created = await api.createTwitchPreset(form);
        setPresets((prev) => [...prev, created].sort(sortPresets));
        const savedForm = presetToForm(created);
        setEditingId(created.id);
        setForm(savedForm);
        setEditingBaseline(JSON.stringify(savedForm));
        showToast(t('feedback.created'), 'success');
      } else if (typeof editingId === 'number') {
        const updated = await api.updateTwitchPreset(editingId, form);
        setPresets((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p)).sort(sortPresets),
        );
        const savedForm = presetToForm(updated);
        setForm(savedForm);
        setEditingBaseline(JSON.stringify(savedForm));
        showToast(t('feedback.saved'), 'success');
      }
    } catch (err: unknown) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleApply = async (id: number) => {
    setApplyingId(id);
    try {
      const result = await api.applyTwitchPreset(id);
      showToast(t('feedback.applied', { name: result.preset.name }), 'success');
      if (result.preset.game_id && form.game_id === result.preset.game_id) {
        await fetchLockedLabels(result.preset.game_id);
      }
    } catch (err: unknown) {
      showError(err);
    } finally {
      setApplyingId(null);
    }
  };

  const setPanelMapping = (panelId: number, rawValue: string) => {
    setForm((f) => {
      const rest = f.content_panels.filter((mapping) => mapping.panel_id !== panelId);
      const next = rawValue
        ? [...rest, { panel_id: panelId, content_id: Number(rawValue) }]
        : rest;
      next.sort((a, b) => a.panel_id - b.panel_id);
      return { ...f, content_panels: next };
    });
  };

  const mappingForPanel = (panelId: number): string => {
    const mapping = form.content_panels.find((entry) => entry.panel_id === panelId);
    return mapping ? String(mapping.content_id) : '';
  };

  const openDelete = (preset: TwitchStreamPreset, trigger: HTMLButtonElement | null) => {
    deleteReturnFocusRef.current = trigger;
    setDeleteTarget(preset);
  };

  const closeDelete = () => {
    if (deletingId != null) return;
    setDeleteTarget(null);
    const target = deleteReturnFocusRef.current;
    window.requestAnimationFrame(() => target?.focus());
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeletingId(id);
    try {
      await api.deleteTwitchPreset(id);
      setPresets((prev) => prev.filter((p) => p.id !== id));
      if (editingId === id) closeEditor();
      setDeleteTarget(null);
      showToast(t('feedback.deleted'), 'success');
    } catch (err: unknown) {
      showError(err);
    } finally {
      setDeletingId(null);
    }
  };

  const handleDuplicate = async (id: number) => {
    try {
      const copy = await api.duplicateTwitchPreset(id);
      setPresets((prev) => [...prev, copy].sort(sortPresets));
      openEdit(copy);
      showToast(t('feedback.duplicated'), 'success');
    } catch (err: unknown) {
      showError(err);
    }
  };

  const handleConnect = async () => {
    setConnecting(true);
    try {
      const started = await api.startTwitchDeviceAuth();
      setDeviceAuth({
        user_code: started.user_code,
        verification_uri: started.verification_uri,
        interval: started.interval,
      });
      scheduleDevicePoll(started.interval);
    } catch (err: unknown) {
      showError(err);
    } finally {
      setConnecting(false);
    }
  };

  const cancelDeviceAuth = () => {
    stopDevicePoll();
    setDeviceAuth(null);
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      const body: { client_id?: string; client_secret?: string } = {};
      if (clientId.trim()) body.client_id = clientId.trim();
      if (clientSecret.trim()) body.client_secret = clientSecret.trim();
      const saved = await api.updateTwitchConfig(body);
      setStatus(saved);
      setClientId('');
      setClientSecret('');
      showToast(t('feedback.configSaved'), 'success');
    } catch (err: unknown) {
      showError(err);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleLogout = async () => {
    setDisconnecting(true);
    try {
      await api.twitchLogout();
      setStatus((s) =>
        s ? { ...s, connected: false, broadcaster_login: null, broadcaster_display_name: null } : s,
      );
      setContentLabels([]);
      setShowConfig(false);
      showToast(t('feedback.disconnected'), 'success');
    } catch (err: unknown) {
      showError(err);
    } finally {
      setDisconnecting(false);
    }
  };

  const addTag = (raw?: string) => {
    const trimmed = (raw ?? tagInput).trim();
    if (!trimmed || form.tags.length >= 10) return;
    if (form.tags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setTagInput('');
      setTagMenuOpen(false);
      setTagSuggestions([]);
      setTagHighlightIndex(-1);
      return;
    }
    setForm((f) => ({ ...f, tags: [...f.tags, trimmed] }));
    setTagInput('');
    setTagMenuOpen(false);
    setTagSuggestions([]);
    setTagHighlightIndex(-1);
  };

  const handleTagKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const hasSuggestions = tagMenuOpen && tagSuggestions.length > 0;

    if (event.key === 'ArrowDown') {
      if (!hasSuggestions) return;
      event.preventDefault();
      setTagHighlightIndex((index) => Math.min(index + 1, tagSuggestions.length - 1));
      return;
    }

    if (event.key === 'ArrowUp') {
      if (!hasSuggestions) return;
      event.preventDefault();
      setTagHighlightIndex((index) => Math.max(index - 1, -1));
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (hasSuggestions && tagHighlightIndex >= 0) {
        addTag(tagSuggestions[tagHighlightIndex]);
      } else {
        addTag();
      }
      return;
    }

    if (event.key === 'Escape' && tagMenuOpen) {
      event.preventDefault();
      setTagMenuOpen(false);
      setTagHighlightIndex(-1);
    }
  };

  const removeTag = (tag: string) => {
    setForm((f) => ({ ...f, tags: f.tags.filter((t) => t !== tag) }));
  };

  const toggleContentLabel = (labelId: string) => {
    if (lockedContentLabels.includes(labelId)) return;
    setForm((f) => {
      const has = f.content_classification_labels.includes(labelId);
      const optionalCount = f.content_classification_labels.filter(
        (id) => !lockedContentLabels.includes(id),
      ).length;
      if (!has && optionalCount >= 6) {
        showToast(t('feedback.maxLabels'), 'error');
        return f;
      }
      return {
        ...f,
        content_classification_labels: has
          ? f.content_classification_labels.filter((id) => id !== labelId)
          : [...f.content_classification_labels, labelId],
      };
    });
  };

  const selectCategory = (cat: TwitchCategoryResult) => {
    setForm((f) => ({
      ...f,
      game_id: cat.id,
      game_name: cat.name,
      game_box_art_url: cat.box_art_url,
    }));
    setCategoryInput('');
    setCategoryResults([]);
    setCategoryMenuOpen(false);
  };

  const titleChars = form.title.length;
  const canEdit = editingId !== null;
  const isDirty = canEdit && JSON.stringify(form) !== editingBaseline;

  const sortedPresets = useMemo(() => [...presets].sort(sortPresets), [presets]);
  const filteredPresets = useMemo(() => {
    const query = normalizeSearch(search);
    if (!query) return sortedPresets;
    return sortedPresets.filter((preset) => {
      const haystack = normalizeSearch(
        [preset.name, preset.title, preset.game_name, ...preset.tags].join('\n'),
      );
      return haystack.includes(query);
    });
  }, [sortedPresets, search]);
  const trimmedSearch = search.trim();

  const connectionActions = loading ? null : status?.connected ? (
    <>
      <span className="inline-flex h-10 items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 text-sm text-emerald-300">
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-400" />
        {t('connection.connectedAs', {
          name: status.broadcaster_display_name ?? status.broadcaster_login ?? '',
        })}
      </span>
      <button
        type="button"
        disabled={disconnecting}
        onClick={() => void handleLogout()}
        className={buttonClassName({
          variant: 'secondary',
          size: 'sm',
          className: 'flex-1 sm:flex-none',
        })}
      >
        {disconnecting ? t('connection.disconnecting') : t('connection.disconnect')}
      </button>
    </>
  ) : (
    <>
      {status?.client_id_configured ? (
        <button
          type="button"
          disabled={connecting}
          onClick={() => void handleConnect()}
          className={buttonClassName({
            variant: 'primary',
            size: 'sm',
            className: 'flex-1 sm:flex-none',
          })}
        >
          {connecting ? t('connection.connecting') : t('connection.connect')}
        </button>
      ) : null}
      <button
        type="button"
        aria-expanded={showConfig}
        onClick={() => setShowConfig((value) => !value)}
        className={buttonClassName({
          variant: 'secondary',
          size: 'sm',
          className: 'flex-1 sm:flex-none',
        })}
      >
        {showConfig ? t('connection.hideSetup') : t('connection.configure')}
      </button>
    </>
  );

  return (
    <>
      {toastPortal}
      <div className="pb-10">
        <PageHeader title={t('title')} description={t('description')} actions={connectionActions} />

        <div className={PAGE_CONTENT_CLASS + ' space-y-4'}>
          {showConfig && !status?.connected ? (
            <section className="rounded-xl border border-surface/60 bg-bg-soft/60 p-4 sm:p-5">
              <h2 className="text-base font-semibold tracking-tight text-text">
                {t('connection.configTitle')}
              </h2>
              <p className="mt-1 text-sm leading-6 text-text-muted">
                {t('connection.configHelpBefore')}{' '}
                <a
                  href="https://dev.twitch.tv/console"
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent-highlight underline underline-offset-2"
                >
                  dev.twitch.tv
                </a>
                {t('connection.configHelpAfter')}{' '}
                <code className="rounded bg-surface/60 px-1.5 py-0.5 text-xs text-text">
                  https://localhost
                </code>{' '}
                {t('connection.configHelpAfterCode')}
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-text-muted">{t('connection.clientIdLabel')}</span>
                  <input
                    type="text"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder={status?.client_id_configured ? t('connection.keepClientId') : ''}
                    className={'mt-1 ' + FIELD_CLASS}
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-text-muted">{t('connection.clientSecretLabel')}</span>
                  <input
                    type="password"
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                    placeholder={t('connection.clientSecretPlaceholder')}
                    className={'mt-1 ' + FIELD_CLASS}
                  />
                </label>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void handleSaveConfig()}
                  className={buttonClassName({ variant: 'primary' })}
                >
                  {savingConfig ? t('connection.savingConfig') : t('connection.saveConfig')}
                </button>
                {status?.client_id_configured ? (
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={() => void handleConnect()}
                    className={buttonClassName({ variant: 'secondary' })}
                  >
                    {connecting ? t('connection.connecting') : t('connection.connect')}
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}

          {deviceAuth ? (
            <section className="rounded-xl border border-accent/40 bg-accent/[0.08] p-4 sm:p-5">
              <h2 className="text-base font-semibold tracking-tight text-text">
                {t('connection.deviceTitle')}
              </h2>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-text-muted">
                <li>
                  {t('connection.deviceOpen')}{' '}
                  <a
                    href={deviceAuth.verification_uri}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent-highlight underline underline-offset-2"
                  >
                    twitch.tv/activate
                  </a>
                </li>
                <li>
                  {t('connection.deviceCode')}{' '}
                  <span className="font-mono text-lg font-bold tracking-widest text-text">
                    {deviceAuth.user_code}
                  </span>
                </li>
                <li>{t('connection.deviceAuthorize')}</li>
              </ol>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    window.open(deviceAuth.verification_uri, '_blank', 'noopener,noreferrer')
                  }
                  className={buttonClassName({ variant: 'primary' })}
                >
                  {t('connection.deviceOpenButton')}
                </button>
                <button
                  type="button"
                  onClick={cancelDeviceAuth}
                  className={buttonClassName({ variant: 'secondary' })}
                >
                  {t('connection.deviceCancel')}
                </button>
              </div>
            </section>
          ) : null}

          {loading ? (
            <TwitchPresetsSkeleton label={t('list.loading')} />
          ) : loadError ? (
            <EmptyState
              icon={<TwitchIcon className="h-5 w-5" />}
              title={t('loadError.title')}
              description={t('loadError.description', { message: loadError })}
              action={
                <button
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    void reload()
                      .catch(() => {
                        /* loadError renders the retry state */
                      })
                      .finally(() => setLoading(false));
                  }}
                  className={buttonClassName({ variant: 'secondary' })}
                >
                  {t('actions.retry')}
                </button>
              }
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
              <aside className="lg:sticky lg:top-24 lg:flex lg:max-h-[calc(100vh-10rem)] lg:flex-col">
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-surface/60 bg-bg-soft/60">
                  <div className="space-y-3 border-b border-surface/40 p-3">
                    <button
                      type="button"
                      onClick={startNew}
                      className={buttonClassName({ variant: 'primary', className: 'w-full' })}
                    >
                      <PlusIcon className="h-4 w-4" />
                      {t('actions.new')}
                    </button>
                    <SearchField
                      value={search}
                      onChange={setSearch}
                      placeholder={t('list.searchPlaceholder')}
                      ariaLabel={t('list.searchLabel')}
                      clearLabel={t('actions.clearSearch')}
                    />
                    <p className="text-xs text-text-muted" aria-live="polite">
                      {t('list.count', { count: filteredPresets.length })}
                    </p>
                  </div>
                  {filteredPresets.length === 0 ? (
                    <div className="space-y-3 px-4 py-8 text-center">
                      <p className="text-sm text-text-muted">
                        {sortedPresets.length === 0
                          ? t('list.empty')
                          : t('list.noMatches', { query: trimmedSearch })}
                      </p>
                      {sortedPresets.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setSearch('')}
                          className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                        >
                          {t('actions.clearSearch')}
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <ul className="twitch-preset-scroll max-h-80 min-h-0 flex-1 space-y-1 overflow-y-auto p-2 lg:max-h-none">
                      {filteredPresets.map((preset) => {
                        const isActive = editingId === preset.id;
                        const isApplying = applyingId === preset.id;
                        const applyBlockedByDirty = isActive && isDirty;
                        const applyDisabled =
                          !status?.connected || isApplying || applyBlockedByDirty;
                        return (
                          <li key={preset.id}>
                            <div
                              className={
                                'flex items-center gap-1 rounded-lg border px-1.5 py-1.5 transition-colors ' +
                                (isActive
                                  ? 'border-accent/60 bg-accent/[0.08]'
                                  : 'border-transparent hover:border-surface/60 hover:bg-surface-soft/30')
                              }
                            >
                              <button
                                type="button"
                                onClick={() => openEdit(preset)}
                                aria-label={t('actions.editLabel', { name: preset.name })}
                                title={preset.name}
                                className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                              >
                                <span className="block truncate text-sm font-medium text-text">
                                  {preset.name}
                                </span>
                                {preset.game_name && preset.game_name !== preset.name ? (
                                  <span
                                    className="mt-0.5 block truncate text-[11px] text-text-muted"
                                    title={preset.game_name}
                                  >
                                    {preset.game_name}
                                  </span>
                                ) : null}
                              </button>
                              <button
                                type="button"
                                disabled={applyDisabled}
                                title={
                                  !status?.connected
                                    ? t('actions.connectToApply')
                                    : applyBlockedByDirty
                                      ? t('editor.saveBeforeApply')
                                      : t('actions.applyLabel', { name: preset.name })
                                }
                                aria-label={t('actions.applyLabel', { name: preset.name })}
                                onClick={() => void handleApply(preset.id)}
                                className={buttonClassName({
                                  variant: 'primary',
                                  size: 'sm',
                                  className: 'h-8 px-2.5 text-xs',
                                })}
                              >
                                {isApplying ? t('actions.applyingShort') : t('actions.apply')}
                              </button>
                              <CardActionMenu
                                triggerLabel={t('actions.more', { name: preset.name })}
                                menuLabel={t('actions.menuLabel')}
                                items={[
                                  {
                                    key: 'edit',
                                    type: 'button',
                                    label: t('actions.edit'),
                                    onSelect: () => openEdit(preset),
                                  },
                                  {
                                    key: 'duplicate',
                                    type: 'button',
                                    label: t('actions.duplicate'),
                                    onSelect: () => void handleDuplicate(preset.id),
                                  },
                                  { key: 'separator', type: 'separator' },
                                  {
                                    key: 'delete',
                                    type: 'button',
                                    label:
                                      deletingId === preset.id
                                        ? t('delete.deleting')
                                        : t('actions.delete'),
                                    disabled: deletingId === preset.id,
                                    danger: true,
                                    onSelect: (trigger) => openDelete(preset, trigger),
                                  },
                                ]}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </aside>

              {!canEdit ? (
                sortedPresets.length === 0 ? (
                  <EmptyState
                    icon={<TwitchIcon className="h-5 w-5" />}
                    title={t('list.emptyTitle')}
                    description={t('list.emptyDescription')}
                    action={
                      <button
                        type="button"
                        onClick={startNew}
                        className={buttonClassName({ variant: 'primary' })}
                      >
                        <PlusIcon className="h-4 w-4" />
                        {t('actions.new')}
                      </button>
                    }
                  />
                ) : (
                  <section className="flex min-h-[16rem] flex-col items-center justify-center rounded-xl border border-dashed border-surface/60 bg-bg-soft/30 p-6 text-center">
                    <span
                      aria-hidden="true"
                      className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-surface/60 bg-surface/20 text-accent-highlight"
                    >
                      <TwitchIcon className="h-5 w-5" />
                    </span>
                    <p className="max-w-sm text-sm leading-6 text-text-muted">
                      {t('list.editHint')}
                    </p>
                  </section>
                )
              ) : (
                <section
                  id="preset-editor"
                  className="min-w-0 rounded-xl border border-surface/60 bg-bg-soft/60 p-4 sm:p-5"
                >
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-surface/40 pb-4">
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold tracking-tight text-text">
                          {editingId === 'new' ? t('editor.newTitle') : t('editor.editTitle')}
                        </h2>
                        {isDirty ? (
                          <p className="mt-1 text-xs text-amber-300">{t('editor.unsaved')}</p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={closeEditor}
                        className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                      >
                        {t('actions.close')}
                      </button>
                    </div>

                    <div className="space-y-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                        {t('editor.detailsSection')}
                      </p>

                      <label className="block text-sm">
                        <span className="text-text-muted">{t('editor.nameLabel')}</span>
                        <input
                          type="text"
                          value={form.name}
                          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                          className={'mt-1 ' + FIELD_CLASS}
                          placeholder={t('editor.namePlaceholder')}
                        />
                      </label>

                      <label className="block text-sm">
                        <span className="text-text-muted">{t('editor.titleLabel')}</span>
                        <input
                          type="text"
                          value={form.title}
                          maxLength={140}
                          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                          className={'mt-1 ' + FIELD_CLASS}
                          placeholder={t('editor.titlePlaceholder')}
                        />
                        <span className="mt-1 block text-xs text-text-muted">
                          {titleChars}/140
                        </span>
                      </label>

                      <div className="text-sm">
                        <label
                          htmlFor="twitch-preset-category"
                          className="text-text-muted"
                        >
                          {t('editor.categoryLabel')}
                        </label>
                        <div className="relative mt-1">
                          <input
                            id="twitch-preset-category"
                            type="text"
                            value={categoryInput}
                            onFocus={() => setCategoryMenuOpen(true)}
                            onChange={(e) => {
                              setCategoryMenuOpen(true);
                              setCategoryInput(e.target.value);
                              if (!e.target.value.trim()) {
                                setForm((f) => ({
                                  ...f,
                                  game_id: '',
                                  game_name: '',
                                  game_box_art_url: '',
                                }));
                              }
                            }}
                            onBlur={() => {
                              window.setTimeout(() => setCategoryMenuOpen(false), 150);
                            }}
                            disabled={!status?.connected}
                            className={FIELD_CLASS}
                            placeholder={
                              status?.connected
                                ? form.game_name
                                  ? t('editor.categoryPlaceholderChange')
                                  : t('editor.categoryPlaceholderEmpty')
                                : t('editor.categoryPlaceholderDisconnected')
                            }
                          />
                          {categorySearching ? (
                            <span
                              role="status"
                              className="absolute right-3 top-2.5 text-xs text-text-muted"
                            >
                              …
                            </span>
                          ) : null}
                          {categoryMenuOpen && categoryResults.length > 0 ? (
                            <ul className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-surface/70 bg-bg shadow-xl">
                              {categoryResults.map((cat) => (
                                <li key={cat.id}>
                                  <button
                                    type="button"
                                    onClick={() => selectCategory(cat)}
                                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-soft focus-visible:bg-surface-soft focus-visible:outline-none"
                                  >
                                    {cat.box_art_url ? (
                                      <img
                                        src={cat.box_art_url}
                                        alt=""
                                        className="h-8 w-6 rounded object-cover"
                                      />
                                    ) : null}
                                    <span>{cat.name}</span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          {categoryMenuOpen &&
                          categoryInput.trim() &&
                          !categorySearching &&
                          categoryResults.length === 0 ? (
                            <div className="absolute z-10 mt-1 w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-xs text-text-muted shadow-xl">
                              {t('editor.categoryNoResults')}
                            </div>
                          ) : null}
                        </div>
                        {form.game_name ? (
                          <div className="mt-2 flex items-center gap-2 rounded-lg border border-surface/60 bg-bg px-3 py-2">
                            {form.game_box_art_url ? (
                              <img
                                src={form.game_box_art_url
                                  .replace('{width}', '52')
                                  .replace('{height}', '72')}
                                alt=""
                                className="h-12 w-9 rounded object-cover"
                              />
                            ) : null}
                            <span className="font-medium text-text">{form.game_name}</span>
                          </div>
                        ) : null}
                      </div>

                      <div className="text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="twitch-preset-tags" className="text-text-muted">
                            {t('editor.tagsLabel')}
                          </label>
                          <span className="text-xs text-text-muted">
                            {t('editor.tagsCount', { count: form.tags.length })}
                          </span>
                        </div>
                        {form.tags.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {form.tags.map((tag) => (
                              <span
                                key={tag}
                                className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs text-text"
                              >
                                {tag}
                                <button
                                  type="button"
                                  onClick={() => removeTag(tag)}
                                  className="text-text-muted hover:text-text"
                                  aria-label={t('editor.tagRemoveLabel', { tag })}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : null}
                        <div className="relative mt-2 flex gap-2">
                          <div className="relative min-w-0 flex-1">
                            <input
                              id="twitch-preset-tags"
                              type="text"
                              value={tagInput}
                              onFocus={() => setTagMenuOpen(true)}
                              onChange={(e) => {
                                setTagMenuOpen(true);
                                setTagInput(e.target.value);
                              }}
                              onBlur={() => {
                                window.setTimeout(() => {
                                  setTagMenuOpen(false);
                                  setTagHighlightIndex(-1);
                                }, 150);
                              }}
                              onKeyDown={handleTagKeyDown}
                              maxLength={25}
                              disabled={form.tags.length >= 10 || !status?.connected}
                              placeholder={
                                status?.connected
                                  ? t('editor.tagPlaceholder')
                                  : t('editor.tagPlaceholderDisconnected')
                              }
                              className={FIELD_CLASS}
                            />
                            {tagSearching ? (
                              <span
                                role="status"
                                className="absolute right-3 top-2.5 text-xs text-text-muted"
                              >
                                …
                              </span>
                            ) : null}
                            {tagMenuOpen && tagSuggestions.length > 0 ? (
                              <ul
                                ref={tagListRef}
                                role="listbox"
                                aria-label={t('editor.tagSuggestionsLabel')}
                                className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-surface/70 bg-bg shadow-xl"
                              >
                                {tagSuggestions.map((tag, index) => (
                                  <li
                                    key={tag}
                                    role="option"
                                    aria-selected={index === tagHighlightIndex}
                                  >
                                    <button
                                      type="button"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onMouseEnter={() => setTagHighlightIndex(index)}
                                      onClick={() => addTag(tag)}
                                      className={
                                        'w-full px-3 py-2 text-left text-sm ' +
                                        (index === tagHighlightIndex
                                          ? 'bg-accent/20 text-text'
                                          : 'hover:bg-surface-soft')
                                      }
                                    >
                                      {tag}
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            onClick={() => addTag()}
                            disabled={form.tags.length >= 10 || !tagInput.trim()}
                            className={buttonClassName({ variant: 'secondary' })}
                          >
                            {t('editor.addTag')}
                          </button>
                        </div>
                        <span className="mt-1 block text-xs leading-5 text-text-muted">
                          {t('editor.tagsHint')}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-4 border-t border-surface/40 pt-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                        {t('editor.streamSection')}
                      </p>

                      <label className="block text-sm">
                        <span className="text-text-muted">{t('editor.languageLabel')}</span>
                        <select
                          value={form.broadcaster_language}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, broadcaster_language: e.target.value }))
                          }
                          className={'form-select mt-1 pr-9 ' + FIELD_CLASS}
                        >
                          {TWITCH_STREAM_LANGUAGES.map((lang) => (
                            <option key={lang.code} value={lang.code}>
                              {lang.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      {contentLabels.length > 0 ? (
                        <ContentClassificationDropdown
                          labels={contentLabels}
                          selected={form.content_classification_labels}
                          lockedIds={lockedContentLabels}
                          onToggle={toggleContentLabel}
                        />
                      ) : status?.connected ? (
                        <p className="text-xs text-text-muted">{t('editor.labelsLoading')}</p>
                      ) : (
                        <p className="text-xs text-text-muted">{t('editor.labelsConnect')}</p>
                      )}
                      {lockedLabelsLoading && form.game_id ? (
                        <p className="text-xs text-text-muted">{t('editor.lockedLabelsLoading')}</p>
                      ) : null}

                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-accent"
                          checked={form.is_branded_content}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, is_branded_content: e.target.checked }))
                          }
                        />
                        <span>{t('editor.brandedContent')}</span>
                      </label>
                    </div>

                    <div className="space-y-4 border-t border-surface/40 pt-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                        {t('editor.screensSection')}
                      </p>
                      <p className="text-xs leading-5 text-text-muted">
                        {t('editor.screensHint')}
                      </p>
                      {contentPanels.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-surface/60 p-3 text-xs text-text-muted">
                          {t('editor.screensEmpty')}
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {contentPanels.map((panel) => {
                            const value = mappingForPanel(panel.id);
                            const selectId = `twitch-preset-panel-${panel.id}`;
                            return (
                              <div key={panel.id} className="block text-sm">
                                <label htmlFor={selectId} className="text-text-muted">
                                  {panel.name}
                                </label>
                                <SearchableSelect
                                  id={selectId}
                                  value={value}
                                  options={[
                                    {
                                      value: '',
                                      label: panel.default_content_name
                                        ? t('editor.screensUseDefault', {
                                            name: panel.default_content_name,
                                          })
                                        : t('editor.screensUseDefaultEmpty'),
                                    },
                                    ...contentItems.map((item) => ({
                                      value: String(item.id),
                                      label: item.name,
                                    })),
                                  ]}
                                  onChange={(nextValue) =>
                                    setPanelMapping(panel.id, nextValue)
                                  }
                                  searchPlaceholder={tContent('common.searchContentPlaceholder')}
                                  searchLabel={tContent('common.searchContentLabel')}
                                  noResultsLabel={tContent('common.searchContentNoResults')}
                                  optionsLabel={tContent('common.searchContentOptionsLabel')}
                                  className="mt-1"
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-surface/40 pt-4">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSave()}
                        className={buttonClassName({ variant: 'primary' })}
                      >
                        {saving ? t('actions.saving') : t('actions.savePreset')}
                      </button>
                      {typeof editingId === 'number' && status?.connected ? (
                        <button
                          type="button"
                          disabled={applyingId === editingId || isDirty}
                          title={isDirty ? t('editor.saveBeforeApply') : undefined}
                          onClick={() => void handleApply(editingId)}
                          className={buttonClassName({ variant: 'secondary' })}
                        >
                          {applyingId === editingId
                            ? t('actions.applying')
                            : t('actions.applyOnTwitch')}
                        </button>
                      ) : null}
                      {isDirty ? (
                        <span className="text-xs text-text-muted">
                          {t('editor.saveBeforeApply')}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </div>

      {deleteTarget ? (
        <ConfirmDialog
          title={t('delete.title')}
          description={t('delete.description', { name: deleteTarget.name })}
          confirmLabel={t('delete.confirm')}
          cancelLabel={t('delete.cancel')}
          busyLabel={t('delete.deleting')}
          busy={deletingId === deleteTarget.id}
          onCancel={closeDelete}
          onConfirm={() => void handleDeleteConfirm()}
        />
      ) : null}
    </>
  );
}

function TwitchPresetsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]" aria-hidden="true">
        <div className="space-y-2 rounded-xl border border-surface/40 bg-bg-soft/40 p-3">
          <div className="h-10 animate-pulse rounded-lg bg-surface/40" />
          <div className="h-10 animate-pulse rounded-lg bg-surface/30" />
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div key={item} className="h-11 animate-pulse rounded-lg bg-surface/25" />
          ))}
        </div>
        <div className="rounded-xl border border-surface/40 bg-bg-soft/40 p-5">
          <div className="h-5 w-40 animate-pulse rounded bg-surface/40" />
          <div className="mt-6 space-y-4">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="space-y-2">
                <div className="h-3 w-24 animate-pulse rounded bg-surface/30" />
                <div className="h-10 w-full animate-pulse rounded-lg bg-surface/25" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function sortPresets(a: TwitchStreamPreset, b: TwitchStreamPreset): number {
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

