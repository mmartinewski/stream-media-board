import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type {
  ChatActivityDto,
  ChatCommandDto,
  ChatCommandMediaOption,
  ChatRewardRedemptionDto,
  RewardsSettingsResponse,
  TwitchRewardConfigDto,
} from '../lib/api';
import { api, ApiError } from '../lib/api';
import {
  buildBitsPowerUpMutation,
  buildChannelPointsRewardMutation,
  buildChatCommandMutation,
  buildChatCommandsMarkdown,
  createBitsPowerUpDraft,
  createChannelPointsRewardDraft,
  createChatCommandDraft,
  createEmptyChatCommandDraft,
  isPowerUpErrorMessage,
  isRewardErrorMessage,
  mediaOptionSubtitle,
  suggestCommandForMedia,
  type BitsPowerUpDraft,
  type ChannelPointsRewardDraft,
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
import ChannelPointsRewardFields from '../components/chatCommands/ChannelPointsRewardFields';
import BitsPowerUpFields from '../components/chatCommands/BitsPowerUpFields';
import RewardIconGenerator from '../components/chatCommands/RewardIconGenerator';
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

function formatDateTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(date);
}

function formatPendingDuration(iso: string, now: number, locale: string): string {
  const start = new Date(iso).getTime();
  if (Number.isNaN(start)) return iso;
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  let unit: 'second' | 'minute' | 'hour' | 'day' = 'second';
  let value = seconds;
  if (seconds >= 86400) {
    unit = 'day';
    value = Math.floor(seconds / 86400);
  } else if (seconds >= 3600) {
    unit = 'hour';
    value = Math.floor(seconds / 3600);
  } else if (seconds >= 60) {
    unit = 'minute';
    value = Math.floor(seconds / 60);
  }
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit,
    unitDisplay: 'long',
    maximumFractionDigits: 0,
  }).format(value);
}

function pendingStatusLabel(
  status: ChatRewardRedemptionDto['local_status'],
  t: TFunction<'chatCommands'>,
): string {
  switch (status) {
    case 'queued':
      return t('pending.status.queued');
    case 'playing':
      return t('pending.status.playing');
    case 'waiting_for_command':
      return t('pending.status.waiting_for_command');
    case 'completed':
      return t('pending.status.completed');
    case 'failed':
      return t('pending.status.failed');
    case 'canceled':
      return t('pending.status.canceled');
    case 'stale':
    default:
      return t('pending.status.stale');
  }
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
  const [iconTarget, setIconTarget] = useState<ChatCommandDto | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ChatCommandDto | null>(null);
  const [removing, setRemoving] = useState(false);

  const [editTarget, setEditTarget] = useState<ChatCommandDto | null>(null);
  const [editDraft, setEditDraft] = useState<ChatCommandDraft>(createEmptyChatCommandDraft);
  const [editError, setEditError] = useState<string | null>(null);
  const [editRewardExisting, setEditRewardExisting] =
    useState<TwitchRewardConfigDto | null>(null);
  const [editRewardDraft, setEditRewardDraft] = useState<ChannelPointsRewardDraft>(() =>
    createChannelPointsRewardDraft(null, ''),
  );
  const [editRewardError, setEditRewardError] = useState<string | null>(null);
  const [editPowerUpExisting, setEditPowerUpExisting] =
    useState<TwitchRewardConfigDto | null>(null);
  const [editPowerUpDraft, setEditPowerUpDraft] = useState<BitsPowerUpDraft>(() =>
    createBitsPowerUpDraft(null, ''),
  );
  const [editPowerUpError, setEditPowerUpError] = useState<string | null>(null);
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
  const [newRewardExisting] = useState<TwitchRewardConfigDto | null>(null);
  const [newRewardDraft, setNewRewardDraft] = useState<ChannelPointsRewardDraft>(() =>
    createChannelPointsRewardDraft(null, ''),
  );
  const [newRewardError, setNewRewardError] = useState<string | null>(null);
  const [newPowerUpExisting] = useState<TwitchRewardConfigDto | null>(null);
  const [newPowerUpDraft, setNewPowerUpDraft] = useState<BitsPowerUpDraft>(() =>
    createBitsPowerUpDraft(null, ''),
  );
  const [newPowerUpError, setNewPowerUpError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const optionSeq = useRef(0);

  const [rewardsSettings, setRewardsSettings] = useState<RewardsSettingsResponse | null>(null);
  const [rewardsLoading, setRewardsLoading] = useState(true);
  const [rewardsError, setRewardsError] = useState<string | null>(null);
  const [wildcardExisting, setWildcardExisting] =
    useState<TwitchRewardConfigDto | null>(null);
  const [wildcardDraft, setWildcardDraft] = useState<ChannelPointsRewardDraft>(() =>
    createChannelPointsRewardDraft(null, ''),
  );
  const [wildcardError, setWildcardError] = useState<string | null>(null);
  const [wildcardSaving, setWildcardSaving] = useState(false);
  const [loopDurationDraft, setLoopDurationDraft] = useState('10');
  const [loopDurationError, setLoopDurationError] = useState<string | null>(null);
  const [loopDurationSaving, setLoopDurationSaving] = useState(false);
  const [resyncing, setResyncing] = useState(false);

  const [pending, setPending] = useState<ChatRewardRedemptionDto[]>([]);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [pendingRefreshing, setPendingRefreshing] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<ChatRewardRedemptionDto | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const pendingSeq = useRef(0);

  const [activity, setActivity] = useState<ChatActivityDto[]>([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activityRefreshing, setActivityRefreshing] = useState(false);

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

  const applyRewardsSettings = useCallback(
    (res: RewardsSettingsResponse) => {
      setRewardsSettings(res);
      setRewardsError(null);
      setWildcardExisting(res.wildcard_reward);
      setWildcardDraft(
        createChannelPointsRewardDraft(
          res.wildcard_reward,
          t('rewards.defaultWildcardTitle'),
        ),
      );
      setWildcardError(null);
      setLoopDurationDraft(String(res.paid_loop_clip_duration_seconds));
      setLoopDurationError(null);
    },
    [t],
  );

  const loadRewards = useCallback(async () => {
    setRewardsLoading(true);
    setRewardsError(null);
    try {
      applyRewardsSettings(await api.getRewardSettings());
    } catch (err) {
      setRewardsError(err instanceof Error ? err.message : String(err));
    } finally {
      setRewardsLoading(false);
    }
  }, [applyRewardsSettings]);

  const loadPending = useCallback(async () => {
    const seq = ++pendingSeq.current;
    setPendingLoading(true);
    setPendingError(null);
    try {
      const res = await api.getPendingRedemptions();
      if (seq !== pendingSeq.current) return;
      setPending(res.redemptions);
    } catch (err) {
      if (seq !== pendingSeq.current) return;
      setPendingError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === pendingSeq.current) setPendingLoading(false);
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

  const loadActivity = useCallback(async (refreshing = false) => {
    if (refreshing) setActivityRefreshing(true);
    else setActivityLoading(true);
    setActivityError(null);
    try {
      const res = await api.getChatActivity(30);
      setActivity(res.activity);
    } catch (err) {
      setActivityError(err instanceof Error ? err.message : String(err));
    } finally {
      if (refreshing) setActivityRefreshing(false);
      else setActivityLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRewards();
    void loadPending();
    void loadActivity();
  }, [loadRewards, loadPending, loadActivity]);

  useEffect(() => {
    if (status?.listener.state !== 'connecting') return;
    const timer = window.setInterval(() => void loadStatus(true), 2000);
    return () => window.clearInterval(timer);
  }, [status?.listener.state, loadStatus]);

  useEffect(() => {
    if (pending.length === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [pending.length]);

  const reloadAfterTwitchConnect = useCallback(async () => {
    showToast(t('status.connectedToast'), 'success');
    await Promise.all([
      loadStatus(),
      loadCommands(query),
      loadRewards(),
      loadPending(),
    ]);
  }, [loadCommands, loadStatus, loadPending, loadRewards, query, showToast, t]);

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
      const reward = res.command.channel_points_reward;
      const powerUp = res.command.bits_power_up;
      const rewardFailed =
        (reward &&
          reward.sync_state !== 'synced' &&
          reward.sync_state !== 'pending') ||
        (powerUp &&
          powerUp.sync_state !== 'synced' &&
          powerUp.sync_state !== 'pending');
      if (rewardFailed) {
        const failed = reward?.last_error ?? powerUp?.last_error ?? 'Unknown error';
        showToast(t('reward.syncError', { message: failed }), 'error');
      } else {
        showToast(
          res.command.enabled
            ? t('feedback.enabled', { command: res.command.command })
            : t('feedback.disabled', { command: res.command.command }),
          'success',
        );
      }
      void loadRewards();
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
      void loadRewards();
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
    const existingReward = command.channel_points_reward ?? null;
    setEditRewardExisting(existingReward);
    setEditRewardDraft(
      createChannelPointsRewardDraft(existingReward, command.media_title),
    );
    setEditRewardError(null);
    const existingPowerUp = command.bits_power_up ?? null;
    setEditPowerUpExisting(existingPowerUp);
    setEditPowerUpDraft(createBitsPowerUpDraft(existingPowerUp, command.media_title));
    setEditPowerUpError(null);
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
    setEditRewardError(null);
    setEditPowerUpError(null);
    try {
      const commandAvailable = editDraft.create && !editDraft.remove;
      const reward = buildChannelPointsRewardMutation(
        editRewardDraft,
        editRewardExisting,
        commandAvailable,
      );
      const powerUp = buildBitsPowerUpMutation(
        editPowerUpDraft,
        editPowerUpExisting,
        commandAvailable,
      );
      const res = await api.updateChatCommand(editTarget.id, {
        command: mutation.command,
        enabled: mutation.enabled,
        ...(reward ? { channel_points_reward: reward } : {}),
        ...(powerUp ? { bits_power_up: powerUp } : {}),
      });
      setCommands((current) =>
        current.map((item) => (item.id === editTarget.id ? res.command : item)),
      );
      setEditTarget(null);
      const savedReward = res.command.channel_points_reward;
      const savedPowerUp = res.command.bits_power_up;
      const syncFailed =
        (savedReward &&
          savedReward.sync_state !== 'synced' &&
          savedReward.sync_state !== 'pending') ||
        (savedPowerUp &&
          savedPowerUp.sync_state !== 'synced' &&
          savedPowerUp.sync_state !== 'pending');
      if (syncFailed) {
        const failed = savedReward?.last_error ?? savedPowerUp?.last_error ?? 'Unknown error';
        showToast(t('reward.syncError', { message: failed }), 'error');
      } else {
        showToast(t('feedback.updated'), 'success');
      }
      void loadRewards();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (isRewardErrorMessage(err)) {
        setEditRewardError(message);
      } else if (isPowerUpErrorMessage(err)) {
        setEditPowerUpError(message);
      } else {
        setEditError(message);
      }
      showToast(message, 'error');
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

  const handleSaveWildcard = async () => {
    if (wildcardSaving) return;
    const mutation = buildChannelPointsRewardMutation(
      wildcardDraft,
      wildcardExisting,
      true,
    );
    if (!mutation) {
      setWildcardError(t('reward.titleError'));
      return;
    }
    setWildcardSaving(true);
    setWildcardError(null);
    try {
      const res = await api.updateRewardSettings({ wildcard_reward: mutation });
      applyRewardsSettings(res);
      showToast(t('rewards.saved'), 'success');
      await loadCommands(query);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (isRewardErrorMessage(err)) setWildcardError(message);
      showToast(message, 'error');
    } finally {
      setWildcardSaving(false);
    }
  };

  const handleSaveLoopDuration = async () => {
    if (loopDurationSaving) return;
    const value = Number(loopDurationDraft);
    if (!Number.isInteger(value) || value < 1 || value > 300) {
      setLoopDurationError(t('rewards.loopDurationError'));
      return;
    }
    setLoopDurationSaving(true);
    setLoopDurationError(null);
    try {
      const res = await api.updateRewardSettings({
        paid_loop_clip_duration_seconds: value,
      });
      applyRewardsSettings(res);
      showToast(t('rewards.durationSaved'), 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLoopDurationError(message);
      showToast(message, 'error');
    } finally {
      setLoopDurationSaving(false);
    }
  };

  const handleResyncRewards = async () => {
    if (resyncing) return;
    setResyncing(true);
    try {
      const res = await api.resyncRewards();
      applyRewardsSettings(res);
      showToast(t('rewards.resynced'), 'success');
      await loadCommands(query);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(t('rewards.syncFailed', { message }), 'error');
      await loadRewards();
    } finally {
      setResyncing(false);
    }
  };

  const handleRefreshPending = async () => {
    if (pendingRefreshing) return;
    setPendingRefreshing(true);
    setPendingError(null);
    try {
      const res = await api.reconcileRedemptions();
      setPending(res.redemptions);
      showToast(t('pending.refreshed'), 'success');
      void loadActivity(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(t('pending.refreshError', { message }), 'error');
      await loadPending();
    } finally {
      setPendingRefreshing(false);
    }
  };

  const handleCancelRedemption = async () => {
    if (!cancelTarget || canceling) return;
    setCanceling(true);
    try {
      await api.cancelRedemption(cancelTarget.id);
      setPending((current) => current.filter((row) => row.id !== cancelTarget.id));
      setCancelTarget(null);
      showToast(t('pending.canceled'), 'success');
      void loadActivity(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(message, 'error');
    } finally {
      setCanceling(false);
    }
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
    setNewRewardDraft(createChannelPointsRewardDraft(null, ''));
    setNewRewardError(null);
    setNewPowerUpDraft(createBitsPowerUpDraft(null, ''));
    setNewPowerUpError(null);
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
    setNewRewardError(null);
    setNewRewardDraft(createChannelPointsRewardDraft(null, option.title));
    setNewPowerUpError(null);
    setNewPowerUpDraft(createBitsPowerUpDraft(null, option.title));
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
    setNewRewardError(null);
    setNewPowerUpError(null);
    try {
      const media =
        selectedMedia.media_type === 'clip'
          ? ({ type: 'clip', clip_id: selectedMedia.clip_id! } as const)
          : ({
              type: 'gif',
              gif_provider: selectedMedia.gif_provider!,
              gif_external_id: selectedMedia.gif_external_id!,
            } as const);
      const commandAvailable = newDraft.create && !newDraft.remove;
      const reward = buildChannelPointsRewardMutation(
        newRewardDraft,
        newRewardExisting,
        commandAvailable,
      );
      const powerUp = buildBitsPowerUpMutation(
        newPowerUpDraft,
        newPowerUpExisting,
        commandAvailable,
      );
      const created = await api.createChatCommand({
        media,
        ...(mutation.command ? { command: mutation.command } : {}),
        enabled: mutation.enabled,
        ...(mutation.auto_generate ? { auto_generate: true } : {}),
        ...(reward ? { channel_points_reward: reward } : {}),
        ...(powerUp ? { bits_power_up: powerUp } : {}),
      });
      setNewOpen(false);
      const createdReward = created.command.channel_points_reward;
      const createdPowerUp = created.command.bits_power_up;
      const syncFailed =
        (createdReward &&
          createdReward.sync_state !== 'synced' &&
          createdReward.sync_state !== 'pending') ||
        (createdPowerUp &&
          createdPowerUp.sync_state !== 'synced' &&
          createdPowerUp.sync_state !== 'pending');
      if (syncFailed) {
        const failed =
          createdReward?.last_error ?? createdPowerUp?.last_error ?? 'Unknown error';
        showToast(t('reward.syncError', { message: failed }), 'error');
      } else {
        showToast(t('feedback.created'), 'success');
      }
      await loadCommands(query);
      void loadRewards();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (isRewardErrorMessage(err)) {
        setNewRewardError(message);
      } else if (isPowerUpErrorMessage(err)) {
        setNewPowerUpError(message);
      } else {
        setNewError(message);
      }
      if (err instanceof ApiError) {
        showToast(err.message, 'error');
      }
    } finally {
      setCreating(false);
    }
  };

  const locale = i18n.resolvedLanguage || i18n.language;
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

          <section className="mb-5 rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-text">{t('rewards.title')}</h2>
                <p className="mt-1 text-xs text-text-muted">
                  {rewardsSettings
                    ? rewardsSettings.sync.remote_total !== null
                      ? t('rewards.counter', {
                          current: String(rewardsSettings.sync.remote_total),
                        })
                      : t('rewards.counterUnknown')
                    : t('rewards.counterUnknown')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleResyncRewards()}
                disabled={resyncing || rewardsLoading}
                className={buttonClassName({ variant: 'secondary', size: 'sm' })}
              >
                {resyncing ? t('rewards.resyncing') : t('rewards.resync')}
              </button>
            </div>

            {rewardsLoading ? (
              <p role="status" className="mt-3 text-sm text-text-muted">
                {t('page.loading')}
              </p>
            ) : rewardsError ? (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="text-sm text-red-300">
                  {t('rewards.syncFailed', { message: rewardsError })}
                </p>
                <button
                  type="button"
                  onClick={() => void loadRewards()}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('page.retry')}
                </button>
              </div>
            ) : rewardsSettings ? (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-text-muted">
                  {rewardsSettings.sync.last_sync_at
                    ? t('rewards.syncLast', {
                        time: formatDateTime(rewardsSettings.sync.last_sync_at, locale),
                      })
                    : t('rewards.neverSynced')}
                </p>
                {rewardsSettings.sync.last_sync_error ? (
                  <p className="text-xs text-red-300">
                    {t('rewards.syncError', {
                      message: rewardsSettings.sync.last_sync_error,
                    })}
                  </p>
                ) : null}
                {rewardsSettings.sync.unknown_rewards.length > 0 ? (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                    <p>
                      {t('rewards.unknownWarning', {
                        count: rewardsSettings.sync.unknown_rewards.length,
                      })}
                    </p>
                    <p className="mt-1 text-amber-200/80">
                      {t('rewards.unknownNames', {
                        names: rewardsSettings.sync.unknown_rewards
                          .slice(0, 4)
                          .map((reward) => reward.title)
                          .join(', '),
                      })}
                    </p>
                  </div>
                ) : null}

                <div className="border-t border-surface/40 pt-3">
                  <p className="text-xs text-text-muted">
                    {t('rewards.wildcardDescription')}
                  </p>
                  <div className="mt-2">
                    <ChannelPointsRewardFields
                      heading={t('rewards.wildcardTitle')}
                      defaultTitle={t('rewards.defaultWildcardTitle')}
                      existing={wildcardExisting}
                      draft={wildcardDraft}
                      onChange={(next) => {
                        setWildcardDraft(next);
                        if (wildcardError) setWildcardError(null);
                      }}
                      commandAvailable
                      disabled={wildcardSaving}
                      error={wildcardError}
                    />
                  </div>
                  <div className="mt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleSaveWildcard()}
                      disabled={wildcardSaving || (!wildcardDraft.enabled && !wildcardExisting)}
                      className={buttonClassName({ variant: 'primary', size: 'sm' })}
                    >
                      {wildcardSaving ? t('rewards.saving') : t('rewards.save')}
                    </button>
                  </div>
                </div>

                <div className="border-t border-surface/40 pt-3">
                  <label
                    htmlFor="paid-loop-clip-duration"
                    className="block text-sm font-medium text-text"
                  >
                    {t('rewards.loopDurationLabel')}
                  </label>
                  <div className="mt-0.5 flex flex-wrap items-end gap-2">
                    <div className="w-36">
                      <input
                        id="paid-loop-clip-duration"
                        type="number"
                        min={1}
                        max={300}
                        step={1}
                        value={loopDurationDraft}
                        disabled={loopDurationSaving}
                        onChange={(event) => {
                          setLoopDurationDraft(event.target.value);
                          if (loopDurationError) setLoopDurationError(null);
                        }}
                        aria-invalid={loopDurationError ? true : undefined}
                        className="w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSaveLoopDuration()}
                      disabled={loopDurationSaving}
                      className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                    >
                      {loopDurationSaving
                        ? t('rewards.durationSaving')
                        : t('rewards.saveDuration')}
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-text-muted">
                    {t('rewards.loopDurationHelp')}
                  </p>
                  {loopDurationError ? (
                    <p role="alert" className="mt-1 text-xs text-red-300">
                      {loopDurationError}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>

          <section className="mb-5 rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-text">{t('powerUps.title')}</h2>
                <p className="mt-1 text-xs text-text-muted">
                  {rewardsSettings
                    ? rewardsSettings.bits_sync.remote_total !== null
                      ? t('powerUps.counter', {
                          current: String(rewardsSettings.bits_sync.remote_total),
                        })
                      : t('powerUps.counterUnknown')
                    : t('powerUps.counterUnknown')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleResyncRewards()}
                disabled={resyncing || rewardsLoading}
                className={buttonClassName({ variant: 'secondary', size: 'sm' })}
              >
                {resyncing ? t('rewards.resyncing') : t('rewards.resync')}
              </button>
            </div>
            <p className="mt-2 text-xs text-text-muted">{t('powerUps.description')}</p>
            {rewardsSettings ? (
              <div className="mt-2 space-y-2">
                <p className="text-xs text-text-muted">
                  {rewardsSettings.bits_sync.last_sync_at
                    ? t('rewards.syncLast', {
                        time: formatDateTime(rewardsSettings.bits_sync.last_sync_at, locale),
                      })
                    : t('rewards.neverSynced')}
                </p>
                {rewardsSettings.bits_sync.last_sync_error ? (
                  <p className="text-xs text-red-300">
                    {t('rewards.syncError', {
                      message: rewardsSettings.bits_sync.last_sync_error,
                    })}
                  </p>
                ) : null}
                {rewardsSettings.bits_sync.unknown_power_ups.length > 0 ? (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                    <p>
                      {t('powerUps.unknownWarning', {
                        count: rewardsSettings.bits_sync.unknown_power_ups.length,
                      })}
                    </p>
                    <p className="mt-1 text-amber-200/80">
                      {t('powerUps.unknownNames', {
                        names: rewardsSettings.bits_sync.unknown_power_ups
                          .slice(0, 4)
                          .map((powerUp) => powerUp.title)
                          .join(', '),
                      })}
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="mb-5 rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-text">{t('pending.title')}</h2>
                <p className="mt-1 text-xs text-text-muted">{t('pending.description')}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleRefreshPending()}
                disabled={pendingRefreshing}
                className={buttonClassName({ variant: 'secondary', size: 'sm' })}
              >
                {pendingRefreshing ? t('pending.refreshing') : t('pending.refresh')}
              </button>
            </div>

            {pendingLoading ? (
              <p role="status" className="mt-3 text-sm text-text-muted">
                {t('pending.loading')}
              </p>
            ) : pendingError ? (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="text-sm text-red-300">
                  {t('pending.loadError', { message: pendingError })}
                </p>
                <button
                  type="button"
                  onClick={() => void loadPending()}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('page.retry')}
                </button>
              </div>
            ) : pending.length === 0 ? (
              <p className="mt-3 text-sm text-text-muted">
                <span className="font-medium text-text">{t('pending.emptyTitle')}.</span>{' '}
                {t('pending.emptyDescription')}
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {pending.map((row) => {
                  const statusLabel = pendingStatusLabel(row.local_status, t);
                  const commandLabel =
                    row.kind === 'wildcard'
                      ? t('pending.wildcardCommand')
                      : row.command_text
                        ? `${row.command_text}${row.media_title ? ` · ${row.media_title}` : ''}`
                        : t('pending.noCommand');
                  return (
                    <li
                      key={row.id}
                      className="rounded-lg border border-surface/50 bg-bg/40 p-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-text">
                            {row.viewer_name || row.viewer_login}
                          </p>
                          <p className="mt-0.5 text-xs text-text-muted">
                            {t('pending.reward')}: {row.reward_title} ·{' '}
                            {row.kind === 'wildcard'
                              ? t('pending.wildcard')
                              : t('pending.specific')}
                          </p>
                          <p className="mt-0.5 break-words text-xs text-text-muted">
                            {commandLabel}
                          </p>
                          <p className="mt-1 text-xs text-text-muted">
                            {t('pending.cost', { cost: String(row.cost) })} ·{' '}
                            {t('pending.redeemedAt', {
                              time: formatDateTime(row.redeemed_at, locale),
                            })}{' '}
                            ·{' '}
                            {t('pending.pendingFor', {
                              duration: formatPendingDuration(row.redeemed_at, now, locale),
                            })}
                          </p>
                          <p
                            className={
                              'mt-1 text-xs ' +
                              (row.local_status === 'stale' || row.local_status === 'failed'
                                ? 'text-red-300'
                                : row.local_status === 'waiting_for_command' ||
                                    row.local_status === 'queued'
                                  ? 'text-amber-200'
                                  : 'text-text-muted')
                            }
                          >
                            {row.local_status === 'stale' && row.error
                              ? t('pending.staleError', {
                                  status: statusLabel,
                                  message: row.error,
                                })
                              : statusLabel}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCancelTarget(row)}
                          aria-label={t('pending.cancelLabel', {
                            viewer: row.viewer_name || row.viewer_login,
                          })}
                          className={buttonClassName({ variant: 'danger', size: 'sm' })}
                        >
                          {t('pending.cancel')}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="mb-5 rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-text">{t('activity.title')}</h2>
                <p className="mt-1 text-xs text-text-muted">{t('activity.description')}</p>
              </div>
              <button
                type="button"
                onClick={() => void loadActivity(true)}
                disabled={activityRefreshing}
                className={buttonClassName({ variant: 'secondary', size: 'sm' })}
              >
                {activityRefreshing ? t('activity.refreshing') : t('activity.refresh')}
              </button>
            </div>
            {activityLoading ? (
              <p role="status" className="mt-3 text-sm text-text-muted">
                {t('activity.loading')}
              </p>
            ) : activityError ? (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="text-sm text-red-300">
                  {t('activity.loadError', { message: activityError })}
                </p>
                <button
                  type="button"
                  onClick={() => void loadActivity()}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('page.retry')}
                </button>
              </div>
            ) : activity.length === 0 ? (
              <p className="mt-3 text-sm text-text-muted">
                <span className="font-medium text-text">{t('activity.emptyTitle')}.</span>{' '}
                {t('activity.emptyDescription')}
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {activity.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-surface/40 bg-bg/30 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="mr-2 rounded bg-surface/40 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-text-muted">
                        {t(`activity.${entry.category}`)}
                      </span>
                      <span className="font-medium text-text">{entry.status}</span>
                      {entry.command_text ? (
                        <span className="ml-2 font-mono text-text-muted">{entry.command_text}</span>
                      ) : null}
                      {entry.media_title ? (
                        <span className="ml-2 text-text-muted">· {entry.media_title}</span>
                      ) : null}
                      {entry.viewer_name ? (
                        <span className="ml-2 text-text-muted">· {entry.viewer_name}</span>
                      ) : null}
                      {entry.detail ? (
                        <p className="mt-0.5 break-words text-text-muted">{entry.detail}</p>
                      ) : null}
                    </div>
                    <time dateTime={entry.created_at} className="shrink-0 text-text-muted/80">
                      {formatDateTime(entry.created_at, locale)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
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
                      <div className="flex min-w-0 items-start gap-2">
                        {command.icons ? (
                          <img
                            src={command.icons.urls[28]}
                            alt=""
                            className="mt-0.5 h-7 w-7 shrink-0 rounded-md border border-surface/60"
                          />
                        ) : null}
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
                        onClick={() => setIconTarget(command)}
                        aria-label={t('icons.actionLabel', { command: command.command })}
                        className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                      >
                        {t('icons.action')}
                      </button>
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

      {iconTarget ? (
        <RewardIconGenerator
          command={iconTarget}
          onClose={() => setIconTarget(null)}
          onSaved={(icons, updatedCommand) => {
            const nextCommand = { ...(updatedCommand ?? iconTarget), icons };
            setCommands((current) =>
              current.map((item) =>
                item.id === iconTarget.id ? nextCommand : item,
              ),
            );
            setIconTarget(nextCommand);
            showToast(
              t('iconGenerator.saved', { command: iconTarget.command }),
              'success',
            );
          }}
        />
      ) : null}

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
          <ChannelPointsRewardFields
            defaultTitle={editTarget.media_title}
            existing={editRewardExisting}
            draft={editRewardDraft}
            onChange={(next) => {
              setEditRewardDraft(next);
              if (editRewardError) setEditRewardError(null);
            }}
            commandAvailable={editDraft.create && !editDraft.remove}
            disabled={editSaving}
            error={editRewardError}
          />
          <BitsPowerUpFields
            defaultTitle={editTarget.media_title}
            existing={editPowerUpExisting}
            draft={editPowerUpDraft}
            onChange={(next) => {
              setEditPowerUpDraft(next);
              if (editPowerUpError) setEditPowerUpError(null);
            }}
            commandAvailable={editDraft.create && !editDraft.remove}
            disabled={editSaving}
            error={editPowerUpError}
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

      {cancelTarget ? (
        <ConfirmDialog
          title={t('pending.cancelTitle', {
            viewer: cancelTarget.viewer_name || cancelTarget.viewer_login,
          })}
          description={t('pending.cancelDescription', {
            reward: cancelTarget.reward_title,
            cost: String(cancelTarget.cost),
          })}
          confirmLabel={t('pending.cancelConfirm')}
          cancelLabel={t('pending.cancelCancel')}
          busyLabel={t('pending.cancelBusy')}
          busy={canceling}
          onCancel={() => {
            if (!canceling) setCancelTarget(null);
          }}
          onConfirm={() => void handleCancelRedemption()}
        />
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
                    setNewRewardDraft(createChannelPointsRewardDraft(null, ''));
                    setNewRewardError(null);
                    setNewPowerUpDraft(createBitsPowerUpDraft(null, ''));
                    setNewPowerUpError(null);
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
              <ChannelPointsRewardFields
                defaultTitle={selectedMedia.title}
                existing={newRewardExisting}
                draft={newRewardDraft}
                onChange={(next) => {
                  setNewRewardDraft(next);
                  if (newRewardError) setNewRewardError(null);
                }}
                commandAvailable={newDraft.create && !newDraft.remove}
                disabled={creating}
                error={newRewardError}
              />
              <BitsPowerUpFields
                defaultTitle={selectedMedia.title}
                existing={newPowerUpExisting}
                draft={newPowerUpDraft}
                onChange={(next) => {
                  setNewPowerUpDraft(next);
                  if (newPowerUpError) setNewPowerUpError(null);
                }}
                commandAvailable={newDraft.create && !newDraft.remove}
                disabled={creating}
                error={newPowerUpError}
              />
            </>
          )}
        </ShortFormDialog>
      ) : null}
    </>
  );
}
