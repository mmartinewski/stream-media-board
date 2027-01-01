import {
  buildBitsPowerUpMutation,
  buildChannelPointsRewardMutation,
  buildChatCommandMutation,
  buildChatCommandsMarkdown,
  createBitsPowerUpDraft,
  createChannelPointsRewardDraft,
  createEmptyChatCommandDraft,
  defaultRewardTitle,
  REWARD_BACKGROUND_COLOR_PRESETS,
  suggestCommandForMedia,
  suggestGifCommand,
} from '../frontend/src/lib/chatCommands';
import {
  defaultRewardIconSourceUrl,
  isBlobUrl,
  quantizeRgbaForPng,
  REWARD_ICON_CORNER_RADIUS_112,
  REWARD_ICON_MIME_TYPE,
  REWARD_ICON_TARGET_MAX_BYTES,
  rewardIconCornerRadius,
  TWITCH_REWARD_ICON_MAX_BYTES,
} from '../frontend/src/lib/rewardIcons';
import type { ChatCommandDto } from '../frontend/src/lib/api';

let failures = 0;
function assert(condition: unknown, label: string, detail = '') {
  if (condition) {
    console.log(`PASS ${label}`);
  } else {
    failures += 1;
    console.error(`FAIL ${label}${detail ? `: ${detail}` : ''}`);
  }
}

function dto(partial: Partial<ChatCommandDto>): ChatCommandDto {
  return {
    id: 1,
    command: '!a',
    enabled: true,
    media_type: 'clip',
    clip_id: 1,
    gif_provider: null,
    gif_external_id: null,
    media_title: 'Title',
    clip_type: 'audio',
    created_at: '',
    updated_at: '',
    ...partial,
  };
}

const markdown = buildChatCommandsMarkdown(
  [
    dto({ id: 1, command: '!zeta', media_title: 'Zeta' }),
    dto({ id: 2, command: '!alpha', media_title: 'Risada\n do Chaves' }),
    dto({ id: 3, command: '!beta', enabled: false, media_title: 'Off' }),
    dto({ id: 4, command: '!gif_risada', media_title: 'Risada' }),
  ],
  'Chat commands',
  'en',
);
assert(
  markdown ===
    '## Chat commands\n\n- !alpha - Risada do Chaves\n- !gif_risada - Risada\n- !zeta - Zeta',
  'markdown includes only enabled commands, sorted, with sanitized titles',
  markdown,
);
assert(!markdown.includes('`'), 'markdown contains no backticks');
assert(markdown.includes('\n- !alpha - '), 'markdown uses list format with hyphen separators');

assert(suggestCommandForMedia({ mediaType: 'clip', clipId: 7 }) === '!cl7', 'clip suggestion');
assert(
  suggestGifCommand('Risada é Boa!') === '!gif_risada_e_boa',
  'gif suggestion removes accents and punctuation',
);
assert(suggestGifCommand('x'.repeat(100)).length === 41, 'gif suggestion truncates after !');

const autoDraft = { ...createEmptyChatCommandDraft(), create: true };
const autoMutation = buildChatCommandMutation(autoDraft, null);
assert(
  autoMutation?.action === 'save' && autoMutation.auto_generate === true && autoMutation.command === undefined,
  'new untouched clip command requests server auto-generation',
  JSON.stringify(autoMutation),
);
assert(
  buildChatCommandMutation({ ...autoDraft, remove: true }, dto({}))?.action === 'remove',
  'remove action is serialized',
);
const customMutation = buildChatCommandMutation(
  { ...autoDraft, command: '!custom', enabled: false, commandTouched: true },
  null,
);
assert(
  customMutation?.action === 'save' &&
    customMutation.command === '!custom' &&
    customMutation.enabled === false,
  'custom command and enabled flag are serialized',
);
assert(
  buildChatCommandMutation(createEmptyChatCommandDraft(), null) === undefined,
  'no command draft produces no mutation',
);

assert(
  defaultRewardTitle('x'.repeat(80)).length === 45,
  'default reward title is truncated to 45 characters',
);
const emptyReward = createChannelPointsRewardDraft(null, 'My clip');
assert(
  emptyReward.enabled === false &&
    emptyReward.title === 'My clip' &&
    emptyReward.cost === '100' &&
    emptyReward.titleTouched === false &&
    emptyReward.description === '' &&
    emptyReward.backgroundColor === '' &&
    emptyReward.isUserInputRequired === false &&
    emptyReward.shouldRedemptionsSkipRequestQueue === false &&
    emptyReward.isGlobalCooldownEnabled === false &&
    emptyReward.isMaxPerStreamEnabled === false &&
    emptyReward.isMaxPerUserPerStreamEnabled === false,
  'new reward draft starts disabled with media title, default cost and extra fields',
);
assert(
  buildChannelPointsRewardMutation(emptyReward, null, true) === undefined,
  'disabled new reward produces no mutation',
);
const enabledReward = buildChannelPointsRewardMutation(
  { ...emptyReward, enabled: true, title: 'Reward title', cost: '250' },
  null,
  true,
);
assert(
  enabledReward?.action === 'save' &&
    enabledReward.enabled === true &&
    enabledReward.title === 'Reward title' &&
    enabledReward.cost === 250 &&
    enabledReward.description === '' &&
    enabledReward.background_color === null &&
    enabledReward.global_cooldown_seconds === null &&
    enabledReward.max_per_stream === null &&
    enabledReward.max_per_user_per_stream === null,
  'enabled reward serializes title, numeric cost and empty extra fields',
);
const detailedReward = buildChannelPointsRewardMutation(
  {
    ...emptyReward,
    enabled: true,
    title: 'Detailed reward',
    cost: '250',
    description: '  Prompt text  ',
    backgroundColor: '#ffcc00',
    isUserInputRequired: true,
    shouldRedemptionsSkipRequestQueue: true,
    isGlobalCooldownEnabled: true,
    globalCooldownMinutes: '90',
    isMaxPerStreamEnabled: true,
    maxPerStream: '3',
    isMaxPerUserPerStreamEnabled: true,
    maxPerUserPerStream: '1',
  },
  null,
  true,
);
assert(
  detailedReward?.description === 'Prompt text' &&
    detailedReward.background_color === '#ffcc00' &&
    detailedReward.is_user_input_required === true &&
    detailedReward.should_redemptions_skip_request_queue === true &&
    detailedReward.is_global_cooldown_enabled === true &&
    detailedReward.global_cooldown_seconds === 5400 &&
    detailedReward.is_max_per_stream_enabled === true &&
    detailedReward.max_per_stream === 3 &&
    detailedReward.is_max_per_user_per_stream_enabled === true &&
    detailedReward.max_per_user_per_stream === 1,
  'detailed reward serializes description, color, queue and cooldown/limit fields',
  JSON.stringify(detailedReward),
);
assert(
  REWARD_BACKGROUND_COLOR_PRESETS.length >= 12 &&
    new Set(REWARD_BACKGROUND_COLOR_PRESETS).size ===
      REWARD_BACKGROUND_COLOR_PRESETS.length &&
    REWARD_BACKGROUND_COLOR_PRESETS.every((color) => /^#[0-9A-F]{6}$/.test(color)) &&
    REWARD_BACKGROUND_COLOR_PRESETS.includes('#9147FF') &&
    REWARD_BACKGROUND_COLOR_PRESETS.includes('#FFC800'),
  'reward background color presets are varied, unique, valid and include Twitch purple/gold',
);
const existingRewardDraft = createChannelPointsRewardDraft(
  {
    id: 1,
    kind: 'command',
    currency: 'channel_points',
    command_id: 1,
    external_id: 'reward-1',
    title: 'Detailed reward',
    cost: 250,
    bits: null,
    enabled: true,
    description: 'Prompt text',
    background_color: '#FFCC00',
    is_user_input_required: true,
    should_redemptions_skip_request_queue: true,
    is_global_cooldown_enabled: true,
    global_cooldown_seconds: 5400,
    is_max_per_stream_enabled: true,
    max_per_stream: 3,
    is_max_per_user_per_stream_enabled: true,
    max_per_user_per_stream: 1,
    sync_state: 'synced',
    last_error: null,
    created_at: '',
    updated_at: '',
  },
  'Detailed reward',
);
assert(
  existingRewardDraft.description === 'Prompt text' &&
    existingRewardDraft.backgroundColor === '#FFCC00' &&
    existingRewardDraft.isUserInputRequired === true &&
    existingRewardDraft.globalCooldownMinutes === '90' &&
    existingRewardDraft.maxPerStream === '3' &&
    existingRewardDraft.maxPerUserPerStream === '1',
  'existing reward draft populates extra fields',
  JSON.stringify(existingRewardDraft),
);
assert(
  buildChannelPointsRewardMutation(emptyReward, dto({ id: 9 } as never), false)?.action ===
    'remove',
  'removing the command requests reward removal',
);

const bitsDraft = createBitsPowerUpDraft(null, 'Clip title');
assert(
  bitsDraft.enabled === false &&
    bitsDraft.title === 'Clip title' &&
    bitsDraft.bits === '100',
  'new Bits Power-up draft starts disabled with defaults',
);
assert(
  buildBitsPowerUpMutation(bitsDraft, null, true) === undefined,
  'disabled Bits Power-up produces no mutation',
);
const bitsMutation = buildBitsPowerUpMutation(
  { ...bitsDraft, enabled: true, title: 'Bits reward', bits: '250' },
  null,
  true,
);
assert(
  bitsMutation?.action === 'save' &&
    bitsMutation.enabled === true &&
    bitsMutation.title === 'Bits reward' &&
    bitsMutation.bits === 250,
  'enabled Bits Power-up serializes title and numeric bits',
);
assert(
  buildBitsPowerUpMutation(bitsDraft, dto({ id: 10 } as never), false)?.action ===
    'remove',
  'removing command requests Bits Power-up removal',
);

assert(
  defaultRewardIconSourceUrl(dto({ media_type: 'clip', clip_id: 85 })) ===
    '/api/thumbnails/85/cropped',
  'reward icon defaults to the clip thumbnail when nothing is linked',
);
assert(
  defaultRewardIconSourceUrl(
    dto({
      media_type: 'gif',
      clip_id: null,
      gif_provider: 'giphy',
      gif_external_id: 'abc/123',
    }),
  ) === '/api/media-search/cache/giphy/abc%2F123/preview',
  'reward icon defaults to the cached GIF preview',
);
assert(
  defaultRewardIconSourceUrl(
    dto({ media_type: 'clip', clip_id: null }),
  ) === null,
  'reward icon has no default source without media',
);
assert(
  isBlobUrl('blob:http://127.0.0.1/abc') &&
    !isBlobUrl('/api/thumbnails/1/cropped') &&
    !isBlobUrl(null),
  'only blob URLs are revoked by the reward icon generator',
);
assert(
  REWARD_ICON_MIME_TYPE === 'image/png' &&
    REWARD_ICON_TARGET_MAX_BYTES < TWITCH_REWARD_ICON_MAX_BYTES &&
    REWARD_ICON_CORNER_RADIUS_112 === 8 &&
    rewardIconCornerRadius(28) === 2 &&
    rewardIconCornerRadius(56) === 4 &&
    rewardIconCornerRadius(112) === 8,
  'reward icon is always PNG with rounded corners scaled from 8px at 112px',
  `${rewardIconCornerRadius(28)}/${rewardIconCornerRadius(56)}/${rewardIconCornerRadius(112)}`,
);
const sampleRgba = new Uint8ClampedArray([
  250, 6, 130, 255,
  123, 124, 125, 0,
]);
const quantizedRgba = quantizeRgbaForPng(sampleRgba, 4);
assert(
  quantizedRgba[0] === 255 &&
    quantizedRgba[1] === 0 &&
    quantizedRgba[2] === 128 &&
    quantizedRgba[3] === 255 &&
    quantizedRgba[4] === 123 &&
    quantizedRgba[7] === 0,
  'reward icon PNG quantization reduces RGB while preserving alpha/transparency',
  Array.from(quantizedRgba).join(','),
);

if (failures > 0) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log('All frontend chat-command helper checks passed.');
