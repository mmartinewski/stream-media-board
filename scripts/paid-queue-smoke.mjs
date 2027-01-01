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
    'thumbnails/pq4.jpg',
    'audio/pq1.mp3',
    'audio/pq2.mp3',
    'video/pq3.mp4',
    'video/pq4.mp4',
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
  db.prepare(
    `INSERT INTO stage_categories
       (key, name, color, sort_order, is_default, fade_in_ms, fade_out_ms)
     VALUES ('green-screen', 'Green Screen', '#22c55e', 10, 0, 0, 0)`,
  ).run();
  const greenCategory = db
    .prepare("SELECT id FROM stage_categories WHERE key = 'green-screen'")
    .get();
  db.prepare(
    `INSERT INTO clips (
       title, youtube_url, start_time, end_time, thumbnail_original_path,
       thumbnail_cropped_path, audio_path, clip_type, video_path,
       video_width, video_height, video_orientation, loop, stage_category_id, tags
     ) VALUES ('PQ green video', 'https://example.test/source', '00:00:00.000',
       '00:00:05.000', ?, ?, '', 'video', ?, 1280, 720, 'landscape', 0, ?, '')`,
  ).run(
    'thumbnails/pq4.jpg',
    'thumbnails/pq4.jpg',
    'video/pq4.mp4',
    greenCategory.id,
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
  const hub = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/browserSourceHub.js')).href
  );
  const settings = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/chatCommandSettings.js')).href
  );

  // Migration: legacy per-lane concurrent playing rows reconcile to one global playing row.
  const migrationDb = new Database(':memory:');
  migrationDb.pragma('foreign_keys = OFF');
  queueRepo.ensurePaidPlaybackQueueSchema(migrationDb);
  migrationDb.exec('DROP INDEX idx_paid_queue_playing_single');
  const insertLegacyPlaying = migrationDb.prepare(
    `INSERT INTO paid_playback_queue
       (lane_key, media_source, clip_id, status, redeemed_at, started_at)
     VALUES (?, 'clip', 1, 'playing', ?, ?)`,
  );
  insertLegacyPlaying.run('default', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  insertLegacyPlaying.run('green-screen', '2026-01-01T00:00:01.000Z', '2026-01-01T00:00:01.000Z');
  queueRepo.ensurePaidPlaybackQueueSchema(migrationDb);
  const migratedPlaying = migrationDb
    .prepare("SELECT id, lane_key, status, error FROM paid_playback_queue ORDER BY id ASC")
    .all();
  let duplicatePlayingRejected = false;
  try {
    insertLegacyPlaying.run('other', '2026-01-01T00:00:02.000Z', '2026-01-01T00:00:02.000Z');
  } catch {
    duplicatePlayingRejected = true;
  }
  assert(
    migratedPlaying.length === 2 &&
      migratedPlaying[0].status === 'playing' &&
      migratedPlaying[1].status === 'failed' &&
      migratedPlaying[1].error.includes('reconciled') &&
      duplicatePlayingRejected,
    'migration reconciles concurrent playing lanes and enforces a single global playing item',
    JSON.stringify(migratedPlaying),
  );
  migrationDb.close();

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
  const commandGreen = chatService.createChatCommandForMedia(
    db,
    { type: 'clip', id: 4 },
    { action: 'save', command: '!paid_green', enabled: true },
  );
  rewardService.saveChannelPointsRewardForCommand(db, commandGreen.id, {
    action: 'save',
    enabled: true,
    title: 'Green reward',
    cost: 100,
  });
  await rewardService.syncCommandRewardsWithTwitch(db, commandGreen.id, fake);
  const greenRewardId = rewardRepo.getRewardConfigByCommand(db, commandGreen.id).external_id;
  assert(
    rewardRepo.getRewardConfigByCommand(db, commandOne.id).external_id === 'reward-1' &&
      greenRewardId === 'reward-2',
    'default and green-screen rewards synced with fake Twitch',
  );

  const sse = new FakeSseResponse();
  hub.subscribeBrowserSource(sse, 'stage', 'default');
  const sseGreen = new FakeSseResponse();
  hub.subscribeBrowserSource(sseGreen, 'stage', 'green-screen');
  assert(
    hub.browserSourceLaneClientCount('default') === 1 &&
      hub.browserSourceLaneClientCount('green-screen') === 1,
    'fake browser sources connected to default and green-screen lanes',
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
    coordinator.isPaidQueueLocked(db),
    'paid queue globally locks non-paid playback while queued',
  );

  let lockedError = null;
  try {
    coordinator.playClipUnpaid(paths, db, 2);
  } catch (err) {
    lockedError = err;
  }
  assert(
    lockedError?.status === 409 && lockedError?.code === 'paid_queue_active',
    'non-paid playback returns 409 while paid queue is active on another lane',
    JSON.stringify({ status: lockedError?.status, code: lockedError?.code }),
  );

  sse.clear();
  sseGreen.clear();
  let tick = await coordinator.processPaidQueue(paths, fake, now);
  assert(tick.dispatched === 1, 'worker dispatches first queued item when browser source connected');
  let playing = queueRepo.getPlayingPaidQueueRow(db);
  let playEvent = sse.events().find((event) => event.type === 'play');
  assert(
    playing?.lane_key === 'default' &&
      Boolean(playing?.playback_token) &&
      /^[a-f0-9]{64}$/.test(playing.playback_token) &&
      playEvent?.playbackToken === playing.playback_token &&
      playEvent?.queueItemId === playing.id,
    'play event carries queue item id and unpredictable token',
    JSON.stringify({ lane: playing?.lane_key, token: playing?.playback_token, event: playEvent }),
  );
  assert(
    rewardRepo.getRedemptionByRedemptionId(db, 'pq-red-1').local_status === 'playing',
    'playing acknowledgement updates redemption local status',
  );

  const greenRedemption = await rewardService.handleRewardRedemptionEvent(db, {
    id: 'pq-green-1',
    reward: { id: 'reward-2', title: 'Green reward', cost: 100 },
    user_id: 'u2',
    user_login: 'viewer2',
    user_name: 'Viewer Two',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 2000).toISOString(),
  });
  assert(
    greenRedemption?.local_status === 'queued',
    'second redemption on green-screen is recorded as queued',
    JSON.stringify(greenRedemption),
  );
  coordinator.enqueueSpecificRedemption(db, greenRedemption);
  assert(
    queueRepo.listActivePaidQueueRows(db).length === 2,
    'default playing + green-screen queued coexist in global queue',
  );
  tick = await coordinator.processPaidQueue(paths, fake, now);
  assert(
    tick.dispatched === 0 &&
      queueRepo.getPlayingPaidQueueRow(db)?.id === playing.id &&
      sseGreen.events().every((event) => event.type !== 'play'),
    'worker does not play green-screen item while default redeem is playing',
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
  assert(
    coordinator.isPaidQueueLocked(db),
    'global lock stays active while queued green-screen item remains',
  );

  sse.clear();
  sseGreen.clear();
  tick = await coordinator.processPaidQueue(paths, fake, now + 10);
  playing = queueRepo.getPlayingPaidQueueRow(db);
  const greenPlayEvent = sseGreen.events().find((event) => event.type === 'play');
  assert(
    tick.dispatched === 1 &&
      playing?.redemption_id === 'pq-green-1' &&
      playing?.lane_key === 'green-screen' &&
      greenPlayEvent?.queueItemId === playing.id &&
      sse.events().every((event) => event.type !== 'play'),
    'green-screen redemption plays only after default item completes',
    JSON.stringify({ tick, lane: playing?.lane_key, event: greenPlayEvent }),
  );

  lockedError = null;
  try {
    coordinator.playClipUnpaid(paths, db, 2);
  } catch (err) {
    lockedError = err;
  }
  assert(
    lockedError?.status === 409 && lockedError?.code === 'paid_queue_active',
    'manual playback is blocked while green-screen redeem is playing',
  );

  sseGreen.clear();
  await coordinator.ackPaidPlayback(db, playing.playback_token, 'completed', fake);
  assert(
    rewardRepo.getRedemptionByRedemptionId(db, 'pq-green-1').twitch_status === 'FULFILLED' &&
      !coordinator.isPaidQueueLocked(db) &&
      queueRepo.listActivePaidQueueRows(db).length === 0,
    'green-screen completion fulfills redemption and releases global lock',
  );

  // With no paid queue active, manual playback works and manual clips interrupt each other.
  sse.clear();
  const manualOne = coordinator.playClipUnpaid(paths, db, 1);
  const manualTwo = coordinator.playClipUnpaid(paths, db, 2);
  const manualEvents = sse.events();
  assert(
    manualOne.status === 'playing' &&
      manualTwo.status === 'playing' &&
      manualEvents.some((event) => event.type === 'stop') &&
      manualEvents.filter((event) => event.type === 'play').length === 2,
    'manual playback can interrupt previous manual clip when paid queue is empty',
    JSON.stringify(manualEvents),
  );
  sseGreen.clear();
  const manualGreen = coordinator.playClipUnpaid(paths, db, 4);
  assert(
    manualGreen.stage_category_key === 'green-screen' &&
      sseGreen.events().some((event) => event.type === 'play'),
    'manual playback on green-screen works when paid queue is empty',
  );

  // Failed paid playback cancels/refunds and advances to the next global item.
  const failOne = await rewardService.handleRewardRedemptionEvent(db, {
    id: 'pq-red-fail-1',
    reward: { id: 'reward-1', title: 'Paid reward', cost: 100 },
    user_id: 'u3',
    user_login: 'viewer3',
    user_name: 'Viewer Three',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 500).toISOString(),
  });
  coordinator.enqueueSpecificRedemption(db, failOne);
  const failTwo = await rewardService.handleRewardRedemptionEvent(db, {
    id: 'pq-red-fail-2',
    reward: { id: 'reward-1', title: 'Paid reward', cost: 100 },
    user_id: 'u4',
    user_login: 'viewer4',
    user_name: 'Viewer Four',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 400).toISOString(),
  });
  coordinator.enqueueSpecificRedemption(db, failTwo);
  await coordinator.processPaidQueue(paths, fake, now + 20);
  playing = queueRepo.getPlayingPaidQueueRow(db);
  assert(playing?.redemption_id === 'pq-red-fail-1', 'failed-item scenario starts first redemption');
  sse.clear();
  await coordinator.ackPaidPlayback(db, playing.playback_token, 'failed', fake);
  assert(
    queueRepo.getPaidQueueRowById(db, playing.id).status === 'failed' &&
      rewardRepo.getRedemptionByRedemptionId(db, 'pq-red-fail-1').twitch_status === 'CANCELED',
    'failed playback cancels and refunds Channel Points redemption',
  );
  await coordinator.processPaidQueue(paths, fake, now + 21);
  const nextPlaying = queueRepo.getPlayingPaidQueueRow(db);
  assert(
    nextPlaying?.redemption_id === 'pq-red-fail-2' &&
      sse.events().some((event) => event.type === 'play' && event.queueItemId === nextPlaying.id),
    'paid queue advances to next global item after failure',
  );
  await coordinator.ackPaidPlayback(db, nextPlaying.playback_token, 'failed', fake);

  // Strict FIFO: a disconnected head lane blocks later items instead of skipping.
  sseGreen.emit('close');
  const greenWait = await rewardService.handleRewardRedemptionEvent(db, {
    id: 'pq-green-wait',
    reward: { id: 'reward-2', title: 'Green reward', cost: 100 },
    user_id: 'u6',
    user_login: 'viewer6',
    user_name: 'Viewer Six',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 100).toISOString(),
  });
  coordinator.enqueueSpecificRedemption(db, greenWait);
  const defaultWait = await rewardService.handleRewardRedemptionEvent(db, {
    id: 'pq-red-wait',
    reward: { id: 'reward-1', title: 'Paid reward', cost: 100 },
    user_id: 'u7',
    user_login: 'viewer7',
    user_name: 'Viewer Seven',
    user_input: '',
    status: 'UNFULFILLED',
    redeemed_at: new Date(now - 90).toISOString(),
  });
  coordinator.enqueueSpecificRedemption(db, defaultWait);
  tick = await coordinator.processPaidQueue(paths, fake, now + 30);
  assert(
    tick.dispatched === 0 &&
      queueRepo.getPlayingPaidQueueRow(db) === undefined &&
      queueRepo.listActivePaidQueueRows(db).length === 2,
    'global FIFO waits for disconnected head lane instead of skipping it',
  );
  const sseGreen2 = new FakeSseResponse();
  hub.subscribeBrowserSource(sseGreen2, 'stage', 'green-screen');
  sseGreen2.clear();
  await coordinator.processPaidQueue(paths, fake, now + 31);
  playing = queueRepo.getPlayingPaidQueueRow(db);
  assert(
    playing?.redemption_id === 'pq-green-wait' &&
      sseGreen2.events().some((event) => event.type === 'play'),
    'FIFO head starts when its lane browser source reconnects',
  );
  await coordinator.ackPaidPlayback(db, playing.playback_token, 'completed', fake);
  await coordinator.processPaidQueue(paths, fake, now + 32);
  playing = queueRepo.getPlayingPaidQueueRow(db);
  assert(
    playing?.redemption_id === 'pq-red-wait',
    'later default item plays after FIFO head completes',
  );
  await coordinator.ackPaidPlayback(db, playing.playback_token, 'completed', fake);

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
  const autoPlaying = queueRepo.getPlayingPaidQueueRow(db);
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
  playing = queueRepo.getPlayingPaidQueueRow(db);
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
  playing = queueRepo.getPlayingPaidQueueRow(db);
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
