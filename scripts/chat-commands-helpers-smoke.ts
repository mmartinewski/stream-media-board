import {
  buildBitsPowerUpMutation,
  buildChannelPointsRewardMutation,
  buildChatCommandMutation,
  buildChatCommandsMarkdown,
  createBitsPowerUpDraft,
  createChannelPointsRewardDraft,
  createEmptyChatCommandDraft,
  defaultRewardTitle,
  suggestCommandForMedia,
  suggestGifCommand,
} from '../frontend/src/lib/chatCommands';
import { defaultRewardIconSourceUrl, isBlobUrl } from '../frontend/src/lib/rewardIcons';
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
    emptyReward.titleTouched === false,
  'new reward draft starts disabled with media title and default cost',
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
    enabledReward.cost === 250,
  'enabled reward serializes title and numeric cost',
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

if (failures > 0) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log('All frontend chat-command helper checks passed.');
