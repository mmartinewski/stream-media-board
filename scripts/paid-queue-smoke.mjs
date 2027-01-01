import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(REPO, 'package.json'));
const Database = require('better-sqlite3');

const PORT = Number(process.env.SMB_PAID_QUEUE_SMOKE_PORT || 4403);
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smb-paid-queue-smoke-'));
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
  const files = [
    'thumbnails/pq1.jpg',
    'thumbnails/pq2.jpg',
    'thumbnails/pq3.jpg',
    'audio/pq1.mp3',
    'audio/pq2.mp3',
    'video/pq3.mp4',
  ];
  for (const relative of files) {
    const absolute = path.join(mediaRoot, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, 'smoke');
  }
  db = new Database(dbFile);
  db.pragma('foreign_keys = ON');
  const insertAudio = db.prepare(
    `INSERT INTO clips (
       title, youtube_url, start_time, end_time, thumbnail_original_path,
       thumbnail_cropped_path, audio_path, clip_type, tags
     ) VALUES (?, 'https://example.test/source', '00:00:00.000', '00:00:10.000', ?, ?, ?, 'audio', '')`,
  );
  insertAudio.run('PQ clip one', 'thumbnails/pq1.jpg', 'thumbnails/pq1.jpg', 'audio/pq1.mp3');
  insertAudio.run('PQ clip two', 'thumbnails/pq2.jpg', 'thumbnails/pq2.jpg', 'audio/pq2.mp3');
  db.prepare(
    `INSERT INTO clips (
       title, youtube_url, start_time, end_time, thumbnail_original_path,
       thumbnail_cropped_path, audio_path, clip_type, video_path,
       video_width, video_height, video_orientation, loop, tags
     ) VALUES ('PQ loop video', 'https://example.test/source', '00:00:00.000',
       '00:00:05.000', ?, ?, '', 'video', ?, 1280, 720, 'landscape', 1, '')`,
  ).run(
    'thumbnails/pq3.jpg',
    'thumbnails/pq3.jpg',
    'video/pq3.mp4',
  );
}

class FakeRewardApi {
  constructor() {
    this.rewards = new Map();
    this.nextId = 1;
    this.statusUpdates = [];
    this.redemptions = new Map();
  }
  async listCustomRewards() {
    return Array.from(this.rewards.values());
  }
  async createCustomReward(_db, input) {
    const id = `reward-${this.nextId++}`;
    const reward = {
      id,
      title: input.title,
      cost: input.cost,
      is_enabled: input.enabled,
      is_paused: false,
      is_user_input_required: false,
      should_redemptions_skip_request_queue: false,
    };
    this.rewards.set(id, reward);
    return reward;
  }
  async updateCustomReward(_db, id, input) {
    const reward = this.rewards.get(id);
    if (!reward) {
      const err = new Error('Not Found');
      err.status = 404;
      throw err;
    }
    reward.title = input.title;
    reward.cost = input.cost;
    reward.is_enabled = input.enabled;
    return { ...reward };
  }
  async deleteCustomReward(_db, id) {
    this.rewards.delete(id);
  }
  async listRedemptions() {
    return [];
  }
  async updateRedemptionStatus(_db, rewardId, redemptionId, status) {
    this.statusUpdates.push({ rewardId, redemptionId, status });
  }
}

class FakeSseResponse extends EventEmitter {
  constructor() {
    super();
    this.chunks = [];
    this.headers = null;
  }
  writeHead(status, headers) {
    this.statusCode = status;
    this.headers = headers;
  }
  write(chunk) {
    this.chunks.push(String(chunk));
    return true;
  }
  events() {
    return this.chunks
      .flatMap((chunk) => chunk.split('\n\n'))
      .filter((part) => part.startsWith('data: '))
      .map((part) => {
        try {
          return JSON.parse(part.slice(6));
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }
  clear() {
    this.chunks = [];
  }
}

async function main() {
  await startServer();
  console.log('server started in', tempRoot);

  let r = await request({ path: '/api/chat-commands/queue' });
  assert(r.status === 401, 'GET queue requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/queue/1/cancel', method: 'POST' });
  assert(r.status === 401, 'POST queue cancel requires auth', `got ${r.status}`);

  r = await request({
    path: `/api/browser-source/playback/${'a'.repeat(64)}/started`,
    method: 'POST',
    body: '{}',
  });
  assert(
    r.status === 404 && r.json?.error === 'playback_token_not_found',
    'playback acknowledgement is public with per-item token only',
    `${r.status} ${r.text}`,
  );
  r = await request({
    path: `/api/browser-source/playback/${'a'.repeat(64)}/invalid`,
    method: 'POST',
    body: '{}',
  });
  assert(r.status === 401, 'invalid playback phase is not public', `got ${r.status}`);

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
    method: 'POST',
    path: '/api/chat-commands/queue/1/cancel',
    headers: { Cookie: cookie },
  });
  assert(r.status === 403 && r.json?.error === 'invalid_csrf', 'queue cancel requires CSRF');
  r = await request({ path: '/api/chat-commands/queue', headers: { Cookie: cookie } });
  assert(
    r.status === 200 && Array.isArray(r.json?.items) && r.json.active_count === 0,
    'queue endpoint returns empty state',
    `${r.status} ${r.text}`,
  );

  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: authHeaders,
    body: JSON.stringify({ paid_loop_clip_duration_seconds: 0 }),
  });
  assert(
    r.status === 400 && r.json?.error === 'invalid_paid_loop_duration',
    'paid loop duration rejects 0',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PUT',
    path: '/api/chat-commands/rewards/settings',
    headers: authHeaders,
    body: JSON.stringify({ paid_loop_clip_duration_seconds: 1 }),
  });
  assert(
    r.status === 200 && r.json?.paid_loop_clip_duration_seconds === 1,
    'paid loop duration 1 is persisted',
    `${r.status} ${r.text}`,
  );

  seedMedia();
  await stopServer();
  console.log('server stopped; running paid queue lifecycle checks');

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
  const rewardRepo = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/db/repositories/twitchRewards.js')).href
  );
  const rewardService = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/twitchRewardService.js')).href
  );
  const queueRepo = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/db/repositories/paidPlaybackQueue.js')).href
  );
  const chatService = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/chatCommandService.js')).href
  );
  const coordinator = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/playbackCoordinator.js')).href
  );
  const listener = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/chatCommandListener.js')).href
  );
  const hub = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/browserSourceHub.js')).href
  );
  const settings = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/chatCommandSettings.js')).href
  );

  const paths = resolvePaths();
  ensureAppDataDirs(paths);
  initSecretStore(paths);
  twitchSettings.updateTwitchIntegrationConfig(db, { client_id: 'pq-client' });
  twitchSettings.saveTwitchTokens(db, {
    access_token: 'pq-token',
    refresh_token: 'pq-refresh',
    expires_in: 3600,
    broadcaster_id: '999',
    broadcaster_login: 'pq_channel',
    broadcaster_display_name: 'PQ Channel',
    scopes: [
      twitchTypes.TWITCH_BROADCAST_SCOPE,
      twitchTypes.TWITCH_CHAT_SCOPE,
      twitchTypes.TWITCH_READ_REDEMPTIONS_SCOPE,
      twitchTypes.TWITCH_MANAGE_REDEMPTIONS_SCOPE,
      twitchTypes.TWITCH_MANAGE_POWER_UPS_SCOPE,
      twitchTypes.TWITCH_BITS_READ_SCOPE,
    ],
  });

  const fake = new FakeRewardApi();
  const commandOne = chatService.createChatCommandForMedia(
    db,
    { type: 'clip', id: 1 },
    { action: 'save', command: '!paid', enabled: true },
  );
  rewardService.saveChannelPointsRewardForCommand(db, commandOne.id, {
    action: 'save',
    enabled: true,
    title: 'Paid reward',
    cost: 100,
  });
  await rewardService.syncCommandRewardsWithTwitch(db, commandOne.id, fake);
  const wildcard = rewardService.saveWildcardChannelPointsReward(db, {
    action: 'save',
    enabled: true,
    title: 'Wildcard paid',
    cost: 250,
  });
  await rewardService.syncWildcardRewardWithTwitch(db, wildcard.id, fake);
  assert(
    rewardRepo.getRewardConfigByCommand(db, commandOne.id).external_id === 'reward-1' &&
      rewardRepo.getWildcardRewardConfig(db).external_id === 'reward-2',
    'reward configs synced with fake Twitch',
  );

  const sse = new FakeSseResponse();
  hub.subscribeBrowserSource(sse, 'stage', 'default');
  assert(
    hub.browserSourceLaneClientCount('default') === 1,
    'fake browser source connected to default lane',
  );

  const now = Date.now();
  const specific = await rewardService.handleRewardRedemptionEvent(db, {
    id: 'pq-red-1',
    reward: { id: 'reward-1', title: 'Paid reward', cost: 100 },
    user_id: 'u1',
    user_login: 'viewer1',
    user_name: 'Viewer One',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 3000).toISOString(),
  });
  coordinator.enqueueSpecificRedemption(db, specific);
  assert(
    queueRepo.listActivePaidQueueRows(db).length === 1 &&
      queueRepo.listActivePaidQueueRows(db)[0].status === 'queued',
    'specific reward redemption is queued',
  );
  assert(
    coordinator.isLaneLocked(db, 'default') && !coordinator.isLaneLocked(db, 'other'),
    'paid queue lock is scoped per lane',
  );

  let lockedError = null;
  try {
    coordinator.playClipUnpaid(paths, db, 2);
  } catch (err) {
    lockedError = err;
  }
  assert(
    lockedError?.status === 409 && lockedError?.code === 'paid_queue_active',
    'non-paid playback on locked lane returns 409',
    JSON.stringify({ status: lockedError?.status, code: lockedError?.code }),
  );

  sse.clear();
  let tick = await coordinator.processPaidQueue(paths, fake, now);
  assert(tick.dispatched === 1, 'worker dispatches first queued item when browser source connected');
  let playing = queueRepo.getPlayingPaidQueueRowForLane(db, 'default');
  let playEvent = sse.events().find((event) => event.type === 'play');
  assert(
    Boolean(playing?.playback_token) &&
      /^[a-f0-9]{64}$/.test(playing.playback_token) &&
      playEvent?.playbackToken === playing.playback_token &&
      playEvent?.queueItemId === playing.id,
    'play event carries queue item id and unpredictable token',
    JSON.stringify({ token: playing?.playback_token, event: playEvent }),
  );
  assert(
    rewardRepo.getRedemptionByRedemptionId(db, 'pq-red-1').local_status === 'playing',
    'playing acknowledgement updates redemption local status',
  );

  let ack = await coordinator.ackPaidPlayback(db, playing.playback_token, 'started', fake);
  assert(ack.status === 'playing', 'started ack accepted for playing item');
  ack = await coordinator.ackPaidPlayback(db, playing.playback_token, 'completed', fake);
  assert(ack.status === 'completed', 'completed ack marks queue item completed');
  assert(
    queueRepo.getPaidQueueRowById(db, playing.id).status === 'completed' &&
      rewardRepo.getRedemptionByRedemptionId(db, 'pq-red-1').twitch_status === 'FULFILLED' &&
      fake.statusUpdates.some(
        (update) => update.redemptionId === 'pq-red-1' && update.status === 'FULFILLED',
      ),
    'browser source completion fulfills Channel Points redemption',
    JSON.stringify(fake.statusUpdates),
  );
  assert(!coordinator.isLaneLocked(db, 'default'), 'lane unlocks after queue drains');

  // Free lane: normal command plays and does not consume wildcard credits.
  await rewardService.handleRewardRedemptionEvent(db, {
    id: 'pq-wild-1',
    reward: { id: 'reward-2', title: 'Wildcard paid', cost: 250 },
    user_id: 'u2',
    user_login: 'viewer2',
    user_name: 'Viewer Two',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 2000).toISOString(),
  });
  await rewardService.handleRewardRedemptionEvent(db, {
    id: 'pq-wild-2',
    reward: { id: 'reward-2', title: 'Wildcard paid', cost: 250 },
    user_id: 'u2',
    user_login: 'viewer2',
    user_name: 'Viewer Two',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 1000).toISOString(),
  });
  listener.resetChatCommandDedupe();
  let chatResult = await listener.processChatCommandMessage(paths, db, {
    message_id: 'pq-msg-1',
    chatter_user_id: 'u2',
    chatter_user_login: 'viewer2',
    chatter_user_name: 'Viewer Two',
    message: { text: '!paid' },
  });
  assert(
    chatResult === 'played' &&
      rewardRepo.listAvailableWildcardCredits(db, 'u2').length === 2,
    'eligible chat command on free lane plays without consuming credit',
    `${chatResult}`,
  );

  // Lock default lane, then blocked command consumes the oldest credit and queues.
  const specific2 = await rewardService.handleRewardRedemptionEvent(db, {
    id: 'pq-red-2',
    reward: { id: 'reward-1', title: 'Paid reward', cost: 100 },
    user_id: 'u3',
    user_login: 'viewer3',
    user_name: 'Viewer Three',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 500).toISOString(),
  });
  coordinator.enqueueSpecificRedemption(db, specific2);
  await coordinator.processPaidQueue(paths, fake, now + 10);
  playing = queueRepo.getPlayingPaidQueueRowForLane(db, 'default');
  assert(Boolean(playing), 'second specific redemption is playing');
  chatResult = await listener.processChatCommandMessage(paths, db, {
    message_id: 'pq-msg-2',
    chatter_user_id: 'u2',
    chatter_user_login: 'viewer2',
    chatter_user_name: 'Viewer Two',
    message: { text: '!paid' },
  });
  const queuedWildcard = queueRepo
    .listActivePaidQueueRows(db)
    .find((row) => row.redemption_id === 'pq-wild-1');
  assert(
    chatResult === 'queued' &&
      Boolean(queuedWildcard) &&
      rewardRepo.getRedemptionByRedemptionId(db, 'pq-wild-1').consumed_at !== null &&
      rewardRepo.listAvailableWildcardCredits(db, 'u2').length === 1,
    'blocked chat command consumes oldest wildcard credit and queues it',
    `${chatResult} ${JSON.stringify(queuedWildcard)}`,
  );

  // Failure of playing item refunds via CANCELED, then advances to queued wildcard item.
  await coordinator.ackPaidPlayback(db, playing.playback_token, 'failed', fake);
  assert(
    queueRepo.getPaidQueueRowById(db, playing.id).status === 'failed' &&
      rewardRepo.getRedemptionByRedemptionId(db, 'pq-red-2').twitch_status === 'CANCELED',
    'failed playback cancels and refunds Channel Points redemption',
  );
  sse.clear();
  await coordinator.processPaidQueue(paths, fake, now + 20);
  const wildcardPlaying = queueRepo.getPlayingPaidQueueRowForLane(db, 'default');
  const wildcardEvent = sse.events().find((event) => event.type === 'play');
  assert(
    wildcardPlaying?.redemption_id === 'pq-wild-1' &&
      wildcardEvent?.playbackToken === wildcardPlaying.playback_token,
    'paid queue advances to the next item after failure',
  );
  await coordinator.ackPaidPlayback(db, wildcardPlaying.playback_token, 'failed', fake);
  assert(
    rewardRepo.getRedemptionByRedemptionId(db, 'pq-wild-1').twitch_status === 'CANCELED' &&
      queueRepo.getPaidQueueRowById(db, wildcardPlaying.id).status === 'failed',
    'failed wildcard paid item is canceled/refunded on Twitch',
  );

  // Auto-fulfilled (skip-queue) redemptions must still play, without status API calls.
  const autoFulfilled = await rewardService.handleRewardRedemptionEvent(db, {
    id: 'pq-red-auto',
    reward: { id: 'reward-1', title: 'Paid reward', cost: 100 },
    user_id: 'u5',
    user_login: 'viewer5',
    user_name: 'Viewer Five',
    user_input: '',
    status: 'FULFILLED',
    redeemed_at: new Date(now + 25).toISOString(),
  });
  assert(
    autoFulfilled?.twitch_status === 'FULFILLED' &&
      autoFulfilled.local_status === 'queued',
    'auto-fulfilled redemptions are recorded for playback',
    JSON.stringify(autoFulfilled),
  );
  coordinator.enqueueSpecificRedemption(db, autoFulfilled);
  await coordinator.processPaidQueue(paths, fake, now + 25);
  const autoPlaying = queueRepo.getPlayingPaidQueueRowForLane(db, 'default');
  const updatesBefore = fake.statusUpdates.length;
  await coordinator.ackPaidPlayback(db, autoPlaying.playback_token, 'completed', fake);
  assert(
    rewardRepo.getRedemptionByRedemptionId(db, 'pq-red-auto').local_status === 'completed' &&
      fake.statusUpdates.length === updatesBefore &&
      queueRepo.getPaidQueueRowById(db, autoPlaying.id).status === 'completed',
    'auto-fulfilled redemption plays and completes without duplicate Twitch status update',
  );

  // Paid looping clip uses configured duration and watchdog.
  settings.setPaidLoopClipDurationSeconds(db, 1);
  queueRepo.insertPaidQueueItem(db, {
    lane_key: 'default',
    media_source: 'clip',
    clip_id: 3,
    media_title: 'PQ loop video',
    viewer_id: 'u4',
    viewer_login: 'viewer4',
    viewer_name: 'Viewer Four',
    cost: 0,
    currency: 'channel_points',
    redeemed_at: new Date(now + 30).toISOString(),
  });
  sse.clear();
  await coordinator.processPaidQueue(paths, fake, now + 30);
  playing = queueRepo.getPlayingPaidQueueRowForLane(db, 'default');
  playEvent = sse.events().find((event) => event.type === 'play');
  assert(
    playing?.max_display_duration_sec === 1 &&
      playEvent?.maxDisplayDurationSec === 1 &&
      playEvent?.loop === true,
    'paid looping clip sends maxDisplayDurationSec from setting',
    JSON.stringify({ row: playing?.max_display_duration_sec, event: playEvent }),
  );
  await coordinator.processPaidQueue(paths, fake, now + 30 + 10_000);
  const timedOut = queueRepo.getPaidQueueRowById(db, playing.id);
  assert(
    timedOut.status === 'failed' && timedOut.error === 'Playback timed out.',
    'watchdog fails stale playing item',
    JSON.stringify(timedOut),
  );

  // Browser source disconnect fails playing item.
  queueRepo.insertPaidQueueItem(db, {
    lane_key: 'default',
    media_source: 'clip',
    clip_id: 1,
    media_title: 'PQ clip one',
    redeemed_at: new Date(now + 100).toISOString(),
  });
  await coordinator.processPaidQueue(paths, fake, now + 100);
  playing = queueRepo.getPlayingPaidQueueRowForLane(db, 'default');
  assert(Boolean(playing), 'new item starts before disconnect test');
  sse.emit('close');
  await coordinator.processPaidQueue(paths, fake, now + 110);
  assert(
    queueRepo.getPaidQueueRowById(db, playing.id)?.status === 'failed' &&
      queueRepo.getPaidQueueRowById(db, playing.id)?.error === 'Browser source disconnected.',
    'browser source disconnect fails active item and pauses lane',
  );

  // Stop all requires confirmation while paid items are active.
  const sse2 = new FakeSseResponse();
  hub.subscribeBrowserSource(sse2, 'stage', 'default');
  queueRepo.insertPaidQueueItem(db, {
    lane_key: 'default',
    media_source: 'clip',
    clip_id: 1,
    media_title: 'PQ clip one',
    redeemed_at: new Date(now + 200).toISOString(),
  });
  queueRepo.insertPaidQueueItem(db, {
    lane_key: 'default',
    media_source: 'clip',
    clip_id: 2,
    media_title: 'PQ clip two',
    redeemed_at: new Date(now + 210).toISOString(),
  });
  await coordinator.processPaidQueue(paths, fake, now + 200);
  let stopBlocked = false;
  try {
    await coordinator.stopAllPlaybackCoordinated(paths, db, false, fake);
  } catch (err) {
    stopBlocked = err?.code === 'paid_queue_active';
  }
  assert(stopBlocked, 'Stop all without confirmation is blocked during paid queue');
  const stopResult = await coordinator.stopAllPlaybackCoordinated(paths, db, true, fake);
  assert(
    stopResult.canceled_paid_items === 2 &&
      queueRepo.listActivePaidQueueRows(db).length === 0 &&
      sse2.events().some((event) => event.type === 'stop'),
    'confirmed Stop all cancels paid queue and stops overlays',
    JSON.stringify(stopResult),
  );

  // Queue cancel API helper marks queued item canceled.
  const cancelRow = queueRepo.insertPaidQueueItem(db, {
    lane_key: 'default',
    media_source: 'clip',
    clip_id: 1,
    media_title: 'PQ clip one',
    redeemed_at: new Date(now + 300).toISOString(),
  });
  const canceledItem = await coordinator.cancelPaidQueueItem(db, cancelRow.id, 'Test cancel', fake);
  assert(
    canceledItem.status === 'canceled' &&
      queueRepo.getPaidQueueRowById(db, cancelRow.id).status === 'canceled',
    'queue item cancellation works',
  );

  // Payment duration validation parser defaults/ranges.
  assert(
    settings.getPaidLoopClipDurationSeconds(db) === 1,
    'paid loop duration reads persisted value',
  );
  let badDuration = false;
  try {
    settings.parsePaidLoopClipDurationSeconds(301);
  } catch (err) {
    badDuration = err?.code === 'invalid_paid_loop_duration';
  }
  assert(badDuration, 'paid loop duration rejects values above 300');

  sse2.emit('close');
  if (typeof hub.browserSourceLaneClientCount('default') === 'number') {
    assert(hub.browserSourceLaneClientCount('default') === 0, 'fake browser sources closed cleanly');
  }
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
