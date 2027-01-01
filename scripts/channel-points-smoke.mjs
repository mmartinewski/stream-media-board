import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(REPO, 'package.json'));
const Database = require('better-sqlite3');

const PORT = Number(process.env.SMB_REWARDS_SMOKE_PORT || 4402);
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smb-rewards-smoke-'));
const appDataRoot = path.join(tempRoot, 'AppData');
const appData = path.join(appDataRoot, 'LocalSoundboardServer');
const dbFile = path.join(appData, 'database', 'storage.db');
const mediaRoot = path.join(appData, 'media');
process.env.APPDATA = appDataRoot;

let child = null;
let db = null;
let passed = 0;
const failures = [];

function assert(cond, label, detail = '') {
  if (cond) {
    passed += 1;
    console.log(`PASS ${label}`);
  } else {
    failures.push(`${label}${detail ? ': ' + detail : ''}`);
    console.log(`FAIL ${label}${detail ? ': ' + detail : ''}`);
  }
}

function request({ method = 'GET', path: p, headers = {}, body, timeout = 5000 }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.from(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port: PORT,
        method,
        path: p,
        headers: {
          Host: `127.0.0.1:${PORT}`,
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': payload.length }
            : {}),
          ...headers,
        },
        timeout,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function startServer() {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      APPDATA: appDataRoot,
      PERSONAL_CLIP_PLAYER_ROOT: REPO,
      PORT: String(PORT),
    };
    delete env.SMB_HOST;
    child = spawn(process.execPath, [path.join(REPO, 'backend/dist/index.js')], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const timer = setTimeout(() => reject(new Error('server start timeout: ' + out)), 20000);
    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
      if (out.includes('Express listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (chunk) => {
      out += chunk.toString();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (!out.includes('Express listening')) reject(new Error(`server exited ${code}: ${out}`));
    });
  });
}

function stopServer() {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) {
      resolve();
      return;
    }
    child.once('exit', () => resolve());
    child.kill();
    setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      resolve();
    }, 3000);
  });
}

function cookiePair(res) {
  const set = res.headers['set-cookie'];
  const first = Array.isArray(set) ? set[0] : set;
  return first ? first.split(';')[0] : null;
}

function seedMedia() {
  const files = ['thumbnails/cp1.jpg', 'thumbnails/cp2.jpg', 'audio/cp1.mp3', 'audio/cp2.mp3'];
  for (const relative of files) {
    const absolute = path.join(mediaRoot, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, 'smoke');
  }
  db = new Database(dbFile);
  db.pragma('foreign_keys = ON');
  db.prepare("INSERT INTO categories (name) VALUES ('Rewards category')").run();
  const insertClip = db.prepare(
    `INSERT INTO clips (
       title, youtube_url, start_time, end_time, thumbnail_original_path,
       thumbnail_cropped_path, audio_path, clip_type, tags
     ) VALUES (?, 'https://example.test/source', '00:00:00.000', '00:00:10.000', ?, ?, ?, 'audio', '')`,
  );
  insertClip.run('CP clip one', 'thumbnails/cp1.jpg', 'thumbnails/cp1.jpg', 'audio/cp1.mp3');
  insertClip.run('CP clip two', 'thumbnails/cp2.jpg', 'thumbnails/cp2.jpg', 'audio/cp2.mp3');
}

class FakeRewardApi {
  constructor() {
    this.rewards = new Map();
    this.redemptions = new Map();
    this.nextId = 1;
    this.failCancelIds = new Set();
    this.calls = [];
    this.lastCreateInput = null;
    this.lastUpdateInput = null;
  }
  async listCustomRewards() {
    this.calls.push('listCustomRewards');
    return Array.from(this.rewards.values());
  }
  async createCustomReward(_db, input) {
    this.calls.push('createCustomReward');
    this.lastCreateInput = input;
    const id = `reward-${this.nextId++}`;
    const reward = {
      id,
      title: input.title,
      cost: input.cost,
      is_enabled: input.enabled,
      is_paused: false,
      description: input.description ?? '',
      background_color: input.backgroundColor ?? null,
      is_user_input_required: input.isUserInputRequired ?? false,
      should_redemptions_skip_request_queue:
        input.shouldRedemptionsSkipRequestQueue ?? false,
      is_global_cooldown_enabled: input.isGlobalCooldownEnabled ?? false,
      global_cooldown_seconds: input.globalCooldownSeconds ?? null,
      is_max_per_stream_enabled: input.isMaxPerStreamEnabled ?? false,
      max_per_stream: input.maxPerStream ?? null,
      is_max_per_user_per_stream_enabled:
        input.isMaxPerUserPerStreamEnabled ?? false,
      max_per_user_per_stream: input.maxPerUserPerStream ?? null,
    };
    this.rewards.set(id, reward);
    return reward;
  }
  async updateCustomReward(_db, rewardId, input) {
    this.calls.push('updateCustomReward');
    this.lastUpdateInput = input;
    const reward = this.rewards.get(rewardId);
    if (!reward) {
      const err = new Error('Twitch API error: Not Found');
      err.status = 404;
      throw err;
    }
    reward.title = input.title;
    reward.cost = input.cost;
    reward.is_enabled = input.enabled;
    reward.description = input.description ?? '';
    reward.background_color = input.backgroundColor ?? null;
    reward.is_user_input_required = input.isUserInputRequired ?? false;
    reward.should_redemptions_skip_request_queue =
      input.shouldRedemptionsSkipRequestQueue ?? false;
    reward.is_global_cooldown_enabled = input.isGlobalCooldownEnabled ?? false;
    reward.global_cooldown_seconds = input.globalCooldownSeconds ?? null;
    reward.is_max_per_stream_enabled = input.isMaxPerStreamEnabled ?? false;
    reward.max_per_stream = input.maxPerStream ?? null;
    reward.is_max_per_user_per_stream_enabled =
      input.isMaxPerUserPerStreamEnabled ?? false;
    reward.max_per_user_per_stream = input.maxPerUserPerStream ?? null;
    return { ...reward };
  }
  async deleteCustomReward(_db, rewardId) {
    this.calls.push('deleteCustomReward');
    if (!this.rewards.has(rewardId)) {
      const err = new Error('Twitch API error: Not Found');
      err.status = 404;
      throw err;
    }
    this.rewards.delete(rewardId);
  }
  async listRedemptions(_db, rewardId) {
    this.calls.push('listRedemptions');
    return (this.redemptions.get(rewardId) ?? []).filter((r) => r.status === 'UNFULFILLED');
  }
  async updateRedemptionStatus(_db, rewardId, redemptionId, status) {
    this.calls.push('updateRedemptionStatus');
    if (this.failCancelIds.has(redemptionId)) {
      const err = new Error('Twitch API error: Forbidden');
      err.status = 403;
      throw err;
    }
    const list = this.redemptions.get(rewardId) ?? [];
    const item = list.find((r) => r.id === redemptionId);
    if (item) item.status = status;
  }
}

async function main() {
  await startServer();
  console.log('server started in', tempRoot);

  let r = await request({ path: '/api/chat-commands/rewards/settings' });
  assert(r.status === 401, 'GET rewards settings requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/redemptions/pending' });
  assert(r.status === 401, 'GET pending redemptions requires auth', `got ${r.status}`);
  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    body: JSON.stringify({}),
  });
  assert(r.status === 401, 'PUT rewards settings requires auth', `got ${r.status}`);
  r = await request({ method: 'POST', path: '/api/chat-commands/redemptions/reconcile' });
  assert(r.status === 401, 'reconcile redemptions requires auth', `got ${r.status}`);
  r = await request({ method: 'POST', path: '/api/chat-commands/redemptions/1/cancel' });
  assert(r.status === 401, 'cancel redemption requires auth', `got ${r.status}`);

  r = await request({
    method: 'POST',
    path: '/api/auth/setup',
    headers: { Origin: `http://127.0.0.1:${PORT}` },
    body: JSON.stringify({ password: 'password123' }),
  });
  const cookie = cookiePair(r);
  const csrf = r.json?.csrfToken;
  const authHeaders = { Cookie: cookie, 'X-CSRF-Token': csrf };
  assert(Boolean(cookie && csrf), 'auth setup succeeded');

  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: { Cookie: cookie },
    body: JSON.stringify({}),
  });
  assert(r.status === 403 && r.json?.error === 'invalid_csrf', 'rewards settings requires CSRF');

  seedMedia();

  r = await request({ path: '/api/chat-commands/rewards/settings', headers: { Cookie: cookie } });
  assert(
    r.status === 200 &&
      r.json?.wildcard_reward === null &&
      r.json?.sync?.remote_total === null,
    'initial rewards settings empty',
    `${r.status} ${r.text}`,
  );

  r = await request({
    method: 'POST',
    path: '/api/chat-commands',
    headers: authHeaders,
    body: JSON.stringify({
      media: { type: 'clip', clip_id: 1 },
      command: '!cp_clip',
      enabled: true,
      channel_points_reward: {
        action: 'save',
        enabled: true,
        title: 'SMOKE Reward',
        cost: 100,
      },
    }),
  });
  assert(
    r.status === 201 &&
      r.json?.command?.command === '!cp_clip' &&
      r.json?.command?.channel_points_reward?.title === 'SMOKE Reward' &&
      r.json?.command?.channel_points_reward?.sync_state === 'error',
    'command reward is saved locally and reports sync error without Twitch',
    `${r.status} ${r.text}`,
  );
  const commandId = r.json?.command?.id;

  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: authHeaders,
    body: JSON.stringify({
      wildcard_reward: { action: 'save', enabled: false, title: 'x'.repeat(46), cost: 50 },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'invalid_reward_title',
    'reward title longer than 45 is rejected',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: authHeaders,
    body: JSON.stringify({
      wildcard_reward: { action: 'save', enabled: true, title: 'Wildcard smoke', cost: 0 },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'invalid_reward_cost',
    'reward cost outside range is rejected',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: authHeaders,
    body: JSON.stringify({
      wildcard_reward: { action: 'save', enabled: true, title: 'Wildcard smoke', cost: 250 },
    }),
  });
  assert(
    r.status === 200 &&
      r.json?.wildcard_reward?.title === 'Wildcard smoke' &&
      r.json?.wildcard_reward?.cost === 250 &&
      typeof r.json?.sync?.last_sync_error === 'string',
    'wildcard reward saves locally and records sync error without Twitch',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: authHeaders,
    body: JSON.stringify({
      wildcard_reward: {
        action: 'save',
        enabled: true,
        title: 'Wildcard smoke',
        cost: 250,
        description: 'x'.repeat(201),
      },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'invalid_reward_description',
    'reward description longer than 200 is rejected',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: authHeaders,
    body: JSON.stringify({
      wildcard_reward: {
        action: 'save',
        enabled: true,
        title: 'Wildcard smoke',
        cost: 250,
        background_color: 'yellow',
      },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'invalid_reward_background_color',
    'invalid reward background color is rejected',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: authHeaders,
    body: JSON.stringify({
      wildcard_reward: {
        action: 'save',
        enabled: true,
        title: 'Wildcard smoke',
        cost: 250,
        backgroundColor: '#123456',
      },
    }),
  });
  assert(
    r.status === 200 && r.json?.wildcard_reward?.background_color === '#123456',
    'camelCase reward field aliases remain accepted for cached clients',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: authHeaders,
    body: JSON.stringify({
      wildcard_reward: {
        action: 'save',
        enabled: true,
        title: 'Wildcard smoke',
        cost: 250,
        is_global_cooldown_enabled: true,
      },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'invalid_reward_cooldown',
    'enabled reward cooldown requires seconds',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: authHeaders,
    body: JSON.stringify({
      wildcard_reward: {
        action: 'save',
        enabled: true,
        title: 'Wildcard smoke',
        cost: 250,
        is_max_per_stream_enabled: true,
      },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'invalid_reward_limit',
    'enabled reward stream limit requires an amount',
    `${r.status} ${r.text}`,
  );

  // Transaction rollback when reward requires a command that is being removed.
  r = await request({
    method: 'PATCH',
    path: '/api/clips/2/metadata',
    headers: authHeaders,
    body: JSON.stringify({
      title: 'CP clip two',
      categories: ['Rewards category'],
      tags: '',
      chat_command: { action: 'remove' },
      channel_points_reward: {
        action: 'save',
        enabled: true,
        title: 'Should fail',
        cost: 10,
      },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'reward_requires_command',
    'reward without command is rejected',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PATCH',
    path: '/api/clips/2/metadata',
    headers: authHeaders,
    body: JSON.stringify({
      title: 'Should rollback',
      categories: ['Rewards category'],
      tags: '',
      channel_points_reward: {
        action: 'save',
        enabled: true,
        title: 'Should fail',
        cost: 10,
      },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'reward_requires_command',
    'reward save without existing command is rejected',
    `${r.status} ${r.text}`,
  );
  const clipTwoTitle = db.prepare('SELECT title FROM clips WHERE id = 2').get().title;
  assert(clipTwoTitle === 'CP clip two', 'failed reward save rolls back clip metadata');

  await stopServer();
  console.log('server stopped; running service-level reward checks');

  // Initialize secret storage in this process and seed a fake Twitch connection.
  const { resolvePaths, ensureAppDataDirs } = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/config/paths.js')).href
  );
  const { initSecretStore } = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/secretStore.js')).href
  );
  const twitchSettings = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/db/repositories/twitchSettings.js')).href
  );
  const twitchTypes = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/twitchTypes.js')).href
  );
  const rewardService = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/twitchRewardService.js')).href
  );
  const rewardRepo = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/db/repositories/twitchRewards.js')).href
  );
  const chatService = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/chatCommandService.js')).href
  );

  const paths = resolvePaths();
  ensureAppDataDirs(paths);
  initSecretStore(paths);
  twitchSettings.updateTwitchIntegrationConfig(db, { client_id: 'smoke-client' });
  twitchSettings.saveTwitchTokens(db, {
    access_token: 'smoke-access-token',
    refresh_token: 'smoke-refresh-token',
    expires_in: 3600,
    broadcaster_id: '12345',
    broadcaster_login: 'smoke_channel',
    broadcaster_display_name: 'Smoke Channel',
    scopes: [
      twitchTypes.TWITCH_BROADCAST_SCOPE,
      twitchTypes.TWITCH_CHAT_SCOPE,
      twitchTypes.TWITCH_READ_REDEMPTIONS_SCOPE,
      twitchTypes.TWITCH_MANAGE_REDEMPTIONS_SCOPE,
      twitchTypes.TWITCH_MANAGE_POWER_UPS_SCOPE,
      twitchTypes.TWITCH_BITS_READ_SCOPE,
    ],
  });
  const twitchPublic = twitchSettings.getTwitchIntegrationPublic(db);
  assert(
    twitchPublic.connected && twitchPublic.missing_required_scopes.length === 0,
    'fake Twitch connection exposes required scopes without tokens',
  );
  assert(!JSON.stringify(twitchPublic).includes('smoke-access-token'), 'status contains no tokens');

  const fake = new FakeRewardApi();
  const commandReward = rewardRepo.getRewardConfigByCommand(db, commandId, 'channel_points');
  assert(Boolean(commandReward), 'command reward config exists in SQLite');
  rewardRepo.updateRewardConfig(db, commandReward.id, {
    title: 'SMOKE Reward',
    cost: 150,
    enabled: true,
  });
  await rewardService.syncCommandRewardsWithTwitch(db, commandId, fake);
  const syncedCommandReward = rewardRepo.getRewardConfigByCommand(
    db,
    commandId,
    'channel_points',
  );
  assert(
    syncedCommandReward.sync_state === 'synced' &&
      syncedCommandReward.external_id === 'reward-1' &&
      fake.rewards.get('reward-1')?.cost === 150,
    'reward create sync sets external_id and synced state',
    JSON.stringify(syncedCommandReward),
  );

  rewardService.saveChannelPointsRewardForCommand(db, commandId, {
    action: 'save',
    enabled: true,
    title: 'SMOKE Reward',
    cost: 150,
    description: 'Prompt description',
    backgroundColor: '#ffcc00',
    isUserInputRequired: true,
    shouldRedemptionsSkipRequestQueue: true,
    isGlobalCooldownEnabled: true,
    globalCooldownSeconds: 5400,
    isMaxPerStreamEnabled: true,
    maxPerStream: 3,
    isMaxPerUserPerStreamEnabled: true,
    maxPerUserPerStream: 1,
  });
  await rewardService.syncCommandRewardsWithTwitch(db, commandId, fake);
  const detailedConfig = rewardRepo.getRewardConfigByCommand(
    db,
    commandId,
    'channel_points',
  );
  const detailedRemote = fake.rewards.get('reward-1');
  assert(
    detailedConfig.description === 'Prompt description' &&
      detailedConfig.background_color === '#FFCC00' &&
      detailedConfig.is_user_input_required === 1 &&
      detailedConfig.should_redemptions_skip_request_queue === 1 &&
      detailedConfig.is_global_cooldown_enabled === 1 &&
      detailedConfig.global_cooldown_seconds === 5400 &&
      detailedConfig.is_max_per_stream_enabled === 1 &&
      detailedConfig.max_per_stream === 3 &&
      detailedConfig.is_max_per_user_per_stream_enabled === 1 &&
      detailedConfig.max_per_user_per_stream === 1 &&
      fake.lastUpdateInput?.description === 'Prompt description' &&
      fake.lastUpdateInput?.backgroundColor === '#FFCC00' &&
      fake.lastUpdateInput?.isUserInputRequired === true &&
      fake.lastUpdateInput?.shouldRedemptionsSkipRequestQueue === true &&
      fake.lastUpdateInput?.globalCooldownSeconds === 5400 &&
      fake.lastUpdateInput?.maxPerStream === 3 &&
      fake.lastUpdateInput?.maxPerUserPerStream === 1 &&
      detailedRemote?.description === 'Prompt description' &&
      detailedRemote?.background_color === '#FFCC00' &&
      detailedRemote?.is_user_input_required === true &&
      detailedRemote?.should_redemptions_skip_request_queue === true &&
      detailedRemote?.global_cooldown_seconds === 5400 &&
      detailedRemote?.max_per_stream === 3 &&
      detailedRemote?.max_per_user_per_stream === 1,
    'reward extra fields persist locally and sync to Twitch input/response',
    JSON.stringify({ detailedConfig, input: fake.lastUpdateInput, detailedRemote }),
  );

  rewardService.saveWildcardChannelPointsReward(db, {
    action: 'save',
    enabled: true,
    title: 'Wildcard smoke',
    cost: 250,
  });
  const wildcardConfig = rewardRepo.getWildcardRewardConfig(db, 'channel_points');
  await rewardService.syncWildcardRewardWithTwitch(db, wildcardConfig.id, fake);
  const syncedWildcard = rewardRepo.getWildcardRewardConfig(db, 'channel_points');
  assert(
    syncedWildcard.sync_state === 'synced' && syncedWildcard.external_id === 'reward-2',
    'wildcard reward creates remote reward',
  );

  fake.rewards.set('manual-reward', {
    id: 'manual-reward',
    title: 'Manual reward',
    cost: 999,
    is_enabled: true,
    is_paused: false,
    is_user_input_required: false,
    should_redemptions_skip_request_queue: false,
  });
  const summary = await rewardService.syncAllRewardsWithTwitch(db, fake);
  assert(
    summary.remote_total === 3 &&
      summary.unknown_rewards.length === 1 &&
      summary.unknown_rewards[0].title === 'Manual reward',
    'resync counts all rewards and reports unknown/manual ones',
    JSON.stringify(summary),
  );

  const now = Date.now();
  const specific = await rewardService.handleRewardRedemptionEvent(db, {
    id: 'red-specific-1',
    reward: { id: 'reward-1', title: 'SMOKE Reward', cost: 150 },
    user_id: 'viewer-1',
    user_login: 'viewer_one',
    user_name: 'Viewer One',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 60_000).toISOString(),
  });
  assert(
    specific?.local_status === 'queued' &&
      specific.twitch_status === 'UNFULFILLED' &&
      specific.cost === 150,
    'specific reward redemption is recorded as pending',
    JSON.stringify(specific),
  );

  const wildcardOne = await rewardService.handleRewardRedemptionEvent(db, {
    id: 'red-wild-1',
    reward: { id: 'reward-2', title: 'Wildcard smoke', cost: 250 },
    user_id: 'viewer-2',
    user_login: 'viewer_two',
    user_name: 'Viewer Two',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 50_000).toISOString(),
  });
  await rewardService.handleRewardRedemptionEvent(db, {
    id: 'red-wild-2',
    reward: { id: 'reward-2', title: 'Wildcard smoke', cost: 250 },
    user_id: 'viewer-2',
    user_login: 'viewer_two',
    user_name: 'Viewer Two',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 10_000).toISOString(),
  });
  assert(
    wildcardOne?.kind === 'wildcard' &&
      wildcardOne.local_status === 'waiting_for_command' &&
      wildcardOne.twitch_status === 'UNFULFILLED',
    'wildcard redemption becomes a waiting credit',
  );

  const pendingBefore = rewardRepo.listPendingRedemptions(db);
  assert(
    pendingBefore.length === 3 &&
      pendingBefore.filter((row) => row.kind === 'wildcard').length === 2,
    'pending list contains only UNFULFILLED redemptions',
    JSON.stringify(pendingBefore.map((r) => r.redemption_id)),
  );

  // Eligible normal command must not consume credits.
  const { processChatCommandMessage, resetChatCommandDedupe } = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/chatCommandListener.js')).href
  );
  resetChatCommandDedupe();
  const played = [];
  const playStatus = await processChatCommandMessage(
    paths,
    db,
    { message_id: 'normal-1', message: { text: '!cp_clip' } },
    {
      playClip(id) {
        played.push(id);
      },
      async playGif() {},
    },
  );
  const creditsAfterNormal = rewardRepo.listAvailableWildcardCredits(db, 'viewer-2');
  assert(
    playStatus === 'ignored' && played.length === 0 && creditsAfterNormal.length === 2,
    'chat command is ignored: no free playback and no wildcard credit consumed',
    `${playStatus} ${creditsAfterNormal.length}`,
  );
  assert(
    !twitchTypes.TWITCH_REQUIRED_SCOPES.includes(twitchTypes.TWITCH_CHAT_SCOPE),
    'chat scope is no longer required while free chat playback is disabled',
  );

  const reserved = rewardService.reserveWildcardCreditForBlockedCommand(db, {
    viewerId: 'viewer-2',
    commandId,
    reason: 'rate_limited',
  });
  assert(
    reserved?.redemption_id === 'red-wild-1' &&
      reserved.consumed_at !== null &&
      reserved.local_status === 'queued' &&
      reserved.command_text === '!cp_clip' &&
      reserved.twitch_status === 'UNFULFILLED',
    'blocked command consumes the oldest wildcard credit FIFO',
    JSON.stringify(reserved),
  );
  const released = rewardService.releaseWildcardCreditReservation(db, 'red-wild-1');
  assert(
    released?.consumed_at === null &&
      released.local_status === 'waiting_for_command' &&
      rewardRepo.listAvailableWildcardCredits(db, 'viewer-2').length === 2,
    'failed reservation before playback returns the credit to the pool',
    JSON.stringify(released),
  );
  const reservedAgain = rewardService.reserveWildcardCreditForBlockedCommand(db, {
    viewerId: 'viewer-2',
    commandId,
    reason: 'not_eligible',
  });
  assert(reservedAgain?.redemption_id === 'red-wild-1', 'FIFO order is preserved');

  fake.redemptions.set('reward-2', [
    {
      id: 'red-wild-3',
      reward_id: 'reward-2',
      user_id: 'viewer-3',
      user_login: 'viewer_three',
      user_name: 'Viewer Three',
      user_input: '',
      status: 'UNFULFILLED',
      redeemed_at: new Date(now - 5_000).toISOString(),
      reward: { id: 'reward-2', title: 'Wildcard smoke', cost: 250 },
    },
  ]);
  const reconciled = await rewardService.reconcilePendingRedemptions(db, fake);
  assert(
    reconciled.added === 1 &&
      reconciled.pending.some((row) => row.redemption_id === 'red-wild-3'),
    'reconciliation adds missing UNFULFILLED redemptions without canceling',
    JSON.stringify({ added: reconciled.added, ids: reconciled.pending.map((r) => r.redemption_id) }),
  );

  const pendingWildTwo = rewardRepo.getRedemptionByRedemptionId(db, 'red-wild-2');
  const canceled = await rewardService.cancelPendingRedemption(
    db,
    pendingWildTwo.id,
    fake,
  );
  assert(
    canceled.twitch_status === 'CANCELED' &&
      canceled.local_status === 'canceled' &&
      canceled.canceled_at !== null &&
      !rewardRepo
        .listPendingRedemptions(db)
        .some((row) => row.redemption_id === 'red-wild-2'),
    'cancel updates local row only after Twitch CANCELED',
  );

  const pendingWildThree = rewardRepo.getRedemptionByRedemptionId(db, 'red-wild-3');
  fake.failCancelIds.add('red-wild-3');
  let cancelFailed = false;
  try {
    await rewardService.cancelPendingRedemption(db, pendingWildThree.id, fake);
  } catch {
    cancelFailed = true;
  }
  const stillPending = rewardRepo.getRedemptionByRedemptionId(db, 'red-wild-3');
  assert(
    cancelFailed &&
      stillPending.twitch_status === 'UNFULFILLED' &&
      stillPending.local_status === 'waiting_for_command',
    'failed cancel keeps redemption pending',
  );
  fake.failCancelIds.clear();

  fake.redemptions.set('reward-1', [
    {
      id: 'red-specific-1',
      reward_id: 'reward-1',
      user_id: 'viewer-1',
      user_login: 'viewer_one',
      user_name: 'Viewer One',
      user_input: '',
      status: 'UNFULFILLED',
      redeemed_at: new Date(now - 60_000).toISOString(),
      reward: { id: 'reward-1', title: 'SMOKE Reward', cost: 150 },
    },
  ]);
  await rewardService.removeRewardConfigsRemoteForCommand(db, commandId, undefined, fake);
  const afterRemoval = rewardRepo.getRedemptionByRedemptionId(db, 'red-specific-1');
  assert(
    afterRemoval.twitch_status === 'CANCELED' &&
      !fake.rewards.has('reward-1') &&
      fake.calls.includes('deleteCustomReward'),
    'reward removal cancels pending redemptions before deleting remote reward',
  );

  let invalidTitle = false;
  try {
    rewardService.parseChannelPointsRewardInput({
      action: 'save',
      enabled: true,
      title: 'x'.repeat(46),
      cost: 10,
    });
  } catch (err) {
    invalidTitle = err?.code === 'invalid_reward_title';
  }
  assert(invalidTitle, 'reward parser rejects title > 45');
  let invalidCost = false;
  try {
    rewardService.parseChannelPointsRewardInput({
      action: 'save',
      enabled: true,
      title: 'ok',
      cost: 1_000_000_001,
    });
  } catch (err) {
    invalidCost = err?.code === 'invalid_reward_cost';
  }
  assert(invalidCost, 'reward parser rejects cost > 1,000,000,000');

  // Unused helper import keeps the smoke test aligned with the chat service export.
  assert(typeof chatService.createChatCommandForMedia === 'function', 'chat command service available');
}

let exitCode = 0;
try {
  await main();
} catch (err) {
  failures.push(`fatal: ${err instanceof Error ? err.stack || err.message : String(err)}`);
  console.error(err);
} finally {
  try {
    db?.close();
  } catch {}
  await stopServer();
  try {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  } catch {}
  if (failures.length > 0) {
    exitCode = 1;
    console.error(`\n${failures.length} failure(s):`);
    for (const failure of failures) console.error(`- ${failure}`);
  } else {
    console.log(`\n${passed} checks passed.`);
  }
}
process.exit(exitCode);
