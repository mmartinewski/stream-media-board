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

const PORT = Number(process.env.SMB_BITS_SMOKE_PORT || 4404);
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smb-bits-smoke-'));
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
  const files = ['thumbnails/bits1.jpg', 'audio/bits1.mp3'];
  for (const relative of files) {
    const absolute = path.join(mediaRoot, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, 'smoke');
  }
  db = new Database(dbFile);
  db.pragma('foreign_keys = ON');
  db.prepare(
    `INSERT INTO clips (
       title, youtube_url, start_time, end_time, thumbnail_original_path,
       thumbnail_cropped_path, audio_path, clip_type, tags
     ) VALUES ('Bits clip one', 'https://example.test/source', '00:00:00.000', '00:00:10.000', ?, ?, ?, 'audio', '')`,
  ).run('thumbnails/bits1.jpg', 'thumbnails/bits1.jpg', 'audio/bits1.mp3');
}

class FakePowerUpApi {
  constructor() {
    this.powerUps = new Map();
    this.nextId = 1;
    this.calls = [];
    this.failNext = null;
  }
  async listPowerUps() {
    this.calls.push('list');
    if (this.failNext === 'list') {
      this.failNext = null;
      const err = new Error('Twitch API error: Forbidden');
      err.status = 403;
      throw err;
    }
    return Array.from(this.powerUps.values());
  }
  async createPowerUp(_db, input) {
    this.calls.push('create');
    if (this.failNext === 'create') {
      this.failNext = null;
      const err = new Error('Twitch API error: Bad Request');
      err.status = 400;
      throw err;
    }
    const id = `powerup-${this.nextId++}`;
    const powerUp = {
      id,
      title: input.title,
      bits: input.bits,
      is_enabled: input.enabled,
      is_paused: false,
    };
    this.powerUps.set(id, powerUp);
    return powerUp;
  }
  async updatePowerUp(_db, id, input) {
    this.calls.push('update');
    if (this.failNext === 'update') {
      this.failNext = null;
      const err = new Error('Twitch API error: Forbidden');
      err.status = 403;
      throw err;
    }
    const powerUp = this.powerUps.get(id);
    if (!powerUp) {
      const err = new Error('Twitch API error: Not Found');
      err.status = 404;
      throw err;
    }
    powerUp.title = input.title;
    powerUp.bits = input.bits;
    powerUp.is_enabled = input.enabled;
    return { ...powerUp };
  }
  async deletePowerUp(_db, id) {
    this.calls.push('delete');
    this.powerUps.delete(id);
  }
}

class FakeRewardApi {
  constructor() {
    this.statusUpdates = 0;
  }
  async listCustomRewards() {
    return [];
  }
  async createCustomReward() {
    throw new Error('should not create channel points reward');
  }
  async updateCustomReward() {
    throw new Error('should not update channel points reward');
  }
  async deleteCustomReward() {}
  async listRedemptions() {
    return [];
  }
  async updateRedemptionStatus() {
    this.statusUpdates += 1;
  }
}

class FakeSseResponse extends EventEmitter {
  constructor() {
    super();
    this.chunks = [];
  }
  writeHead() {}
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

  let r = await request({
    method: 'POST',
    path: '/api/auth/setup',
    headers: { Origin: `http://127.0.0.1:${PORT}` },
    body: JSON.stringify({ password: 'password123' }),
  });
  const cookie = cookiePair(r);
  const csrf = r.json?.csrfToken;
  const authHeaders = { Cookie: cookie, 'X-CSRF-Token': csrf };
  assert(Boolean(cookie && csrf), 'auth setup succeeded');

  r = await request({ path: '/api/chat-commands/rewards/settings', headers: { Cookie: cookie } });
  assert(
    r.status === 200 &&
      r.json?.bits_sync &&
      r.json.bits_sync.remote_total === null,
    'settings include bits sync summary',
    `${r.status} ${r.text}`,
  );

  seedMedia();

  r = await request({
    method: 'POST',
    path: '/api/chat-commands',
    headers: authHeaders,
    body: JSON.stringify({
      media: { type: 'clip', clip_id: 1 },
      command: '!bits',
      bits_power_up: {
        action: 'save',
        enabled: true,
        title: 'Bits Smoke',
        bits: 100,
      },
    }),
  });
  assert(
    r.status === 201 &&
      r.json?.command?.bits_power_up?.title === 'Bits Smoke' &&
      r.json?.command?.bits_power_up?.bits === 100 &&
      r.json.command.bits_power_up.sync_state === 'error',
    'Bits Power-up is saved locally and reports sync error without Twitch',
    `${r.status} ${r.text}`,
  );
  const commandId = r.json?.command?.id;

  r = await request({
    method: 'PATCH',
    path: `/api/chat-commands/${commandId}`,
    headers: authHeaders,
    body: JSON.stringify({
      bits_power_up: { action: 'save', enabled: true, title: 'Bad', bits: 9 },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'invalid_power_up_bits',
    'Power-up Bits below 10 is rejected',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PATCH',
    path: `/api/chat-commands/${commandId}`,
    headers: authHeaders,
    body: JSON.stringify({
      bits_power_up: { action: 'save', enabled: true, title: 'Bad', bits: 10001 },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'invalid_power_up_bits',
    'Power-up Bits above 10,000 is rejected',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PATCH',
    path: `/api/chat-commands/${commandId}`,
    headers: authHeaders,
    body: JSON.stringify({
      bits_power_up: {
        action: 'save',
        enabled: true,
        title: 'x'.repeat(46),
        bits: 100,
      },
    }),
  });
  assert(
    r.status === 400 && r.json?.error === 'invalid_power_up_title',
    'Power-up title longer than 45 is rejected',
    `${r.status} ${r.text}`,
  );

  await stopServer();
  console.log('server stopped; running Bits Power-up service checks');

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
  const powerUpService = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/twitchPowerUpService.js')).href
  );
  const rewardRepo = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/db/repositories/twitchRewards.js')).href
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
  const activityRepo = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/db/repositories/chatActivity.js')).href
  );

  const paths = resolvePaths();
  ensureAppDataDirs(paths);
  initSecretStore(paths);
  twitchSettings.updateTwitchIntegrationConfig(db, { client_id: 'bits-client' });
  twitchSettings.saveTwitchTokens(db, {
    access_token: 'bits-token',
    refresh_token: 'bits-refresh',
    expires_in: 3600,
    broadcaster_id: '777',
    broadcaster_login: 'bits_channel',
    broadcaster_display_name: 'Bits Channel',
    scopes: [
      twitchTypes.TWITCH_BROADCAST_SCOPE,
      twitchTypes.TWITCH_CHAT_SCOPE,
      twitchTypes.TWITCH_READ_REDEMPTIONS_SCOPE,
      twitchTypes.TWITCH_MANAGE_REDEMPTIONS_SCOPE,
      twitchTypes.TWITCH_MANAGE_POWER_UPS_SCOPE,
      twitchTypes.TWITCH_BITS_READ_SCOPE,
    ],
  });
  assert(
    twitchSettings.getTwitchIntegrationPublic(db).missing_required_scopes.length === 0,
    'fake Twitch connection grants Bits scopes',
  );

  const fake = new FakePowerUpApi();
  const fakeRewards = new FakeRewardApi();
  const command = rewardRepo.getBitsPowerUpDtoForCommand(db, commandId);
  assert(Boolean(command), 'Bits config is attached to command DTO');
  const bitsConfig = rewardRepo.getRewardConfigByCommand(db, commandId, 'bits');
  powerUpService.savePowerUpForCommand(db, commandId, {
    action: 'save',
    enabled: true,
    title: 'Bits Power-up',
    bits: 250,
  });
  await powerUpService.syncCommandPowerUpsWithTwitch(db, commandId, fake);
  const synced = rewardRepo.getRewardConfigByCommand(db, commandId, 'bits');
  assert(
    synced.sync_state === 'synced' &&
      synced.external_id === 'powerup-1' &&
      synced.title === 'Bits Power-up' &&
      synced.bits === 250 &&
      fake.powerUps.get('powerup-1')?.bits === 250,
    'Power-up create sync sets external id and synced state',
    JSON.stringify(synced),
  );

  fake.powerUps.set('manual-powerup', {
    id: 'manual-powerup',
    title: 'Manual Power-up',
    bits: 500,
    is_enabled: true,
    is_paused: false,
  });
  const summary = await powerUpService.syncAllPowerUpsWithTwitch(db, fake);
  assert(
    summary.remote_total === 2 &&
      summary.unknown_power_ups.length === 1 &&
      summary.unknown_power_ups[0].title === 'Manual Power-up',
    'Power-up resync counts all and reports unknown/manual ones',
    JSON.stringify(summary),
  );

  const sse = new FakeSseResponse();
  hub.subscribeBrowserSource(sse, 'stage', 'default');
  const now = Date.now();
  const bitsEvent = {
    id: 'bits-red-1',
    user_id: 'u1',
    user_login: 'bitsviewer',
    user_name: 'Bits Viewer',
    redeemed_at: new Date(now - 1000).toISOString(),
    custom_power_up: { id: 'powerup-1', title: 'Bits Power-up', bits: 250 },
  };
  let queued = coordinator.enqueueBitsPowerUpRedemption(db, bitsEvent);
  assert(
    queued?.currency === 'bits' &&
      queued.cost === 250 &&
      queued.status === 'queued' &&
      queued.redemption_local_id === null,
    'Bits Power-up redemption creates a paid queue item',
    JSON.stringify(queued),
  );
  const duplicate = coordinator.enqueueBitsPowerUpRedemption(db, bitsEvent);
  assert(duplicate?.id === queued.id, 'duplicate Bits redemption event is deduplicated');
  assert(
    rewardRepo.listPendingRedemptions(db).length === 0,
    'Bits Power-ups do not appear in Channel Points pending redemptions',
  );

  sse.clear();
  await coordinator.processPaidQueue(paths, fakeRewards, now);
  const playing = queueRepo.getPlayingPaidQueueRowForLane(db, 'default');
  const playEvent = sse.events().find((event) => event.type === 'play');
  assert(
    playing?.id === queued.id &&
      playEvent?.playbackToken === playing.playback_token &&
      playEvent?.queueItemId === queued.id,
    'Bits queue item uses the paid queue with playback token',
  );
  await coordinator.ackPaidPlayback(db, playing.playback_token, 'completed', fakeRewards);
  assert(
    queueRepo.getPaidQueueRowById(db, playing.id).status === 'completed' &&
      fakeRewards.statusUpdates === 0,
    'Bits completion is local only without Twitch status API',
  );
  assert(
    activityRepo
      .listChatActivity(db, 50)
      .some((entry) => entry.category === 'queue' && entry.status === 'completed') &&
      activityRepo
        .listChatActivity(db, 50)
        .some((entry) => entry.category === 'reward' && entry.status === 'queued'),
    'Recent activity records Bits reward and queue lifecycle',
  );

  // Failure has no refund/status API.
  const failEvent = {
    ...bitsEvent,
    id: 'bits-red-2',
    redeemed_at: new Date(now + 1000).toISOString(),
  };
  coordinator.enqueueBitsPowerUpRedemption(db, failEvent);
  await coordinator.processPaidQueue(paths, fakeRewards, now + 1000);
  const playingFail = queueRepo.getPlayingPaidQueueRowForLane(db, 'default');
  sse.clear();
  await coordinator.ackPaidPlayback(db, playingFail.playback_token, 'failed', fakeRewards);
  assert(
    queueRepo.getPaidQueueRowById(db, playingFail.id).status === 'failed' &&
      fakeRewards.statusUpdates === 0 &&
      activityRepo
        .listChatActivity(db, 50)
        .some((entry) => entry.category === 'queue' && entry.status === 'failed'),
    'failed Bits playback has no refund/status API and is logged',
  );

  // Disabling command syncs remote Power-up disabled.
  chatService.updateChatCommandById(db, commandId, { enabled: false });
  await powerUpService.syncCommandPowerUpsWithTwitch(db, commandId, fake);
  assert(
    fake.powerUps.get('powerup-1')?.is_enabled === false,
    'disabling command disables remote Bits Power-up',
  );
  const blocked = coordinator.enqueueBitsPowerUpRedemption(db, {
    ...bitsEvent,
    id: 'bits-red-3',
  });
  assert(blocked === null, 'redemption for disabled command does not queue');
  const failedActivity = activityRepo
    .listChatActivity(db, 20)
    .find((entry) => entry.detail?.includes('Bits are not refunded'));
  assert(Boolean(failedActivity), 'disabled-command Bits redemption is logged as not refunded');

  // Ownership error -> unmanaged; limit/duplicate 400 -> error.
  fake.failNext = 'update';
  await powerUpService.syncCommandPowerUpsWithTwitch(db, commandId, fake);
  assert(
    rewardRepo.getRewardConfigByCommand(db, commandId, 'bits').sync_state === 'unmanaged',
    '403 marks Power-up as unmanaged',
  );
  powerUpService.savePowerUpForCommand(db, commandId, {
    action: 'save',
    enabled: true,
    title: 'New power-up',
    bits: 300,
  });
  const fresh = rewardRepo.getRewardConfigByCommand(db, commandId, 'bits');
  rewardRepo.updateRewardConfig(db, fresh.id, { external_id: null });
  fake.failNext = 'create';
  await powerUpService.syncCommandPowerUpsWithTwitch(db, commandId, fake);
  assert(
    rewardRepo.getRewardConfigByCommand(db, commandId, 'bits').sync_state === 'error',
    'Twitch 400 (limit/duplicate) stores sync error',
  );

  // Remote removal via fake API.
  rewardRepo.updateRewardConfig(db, fresh.id, { external_id: 'powerup-1' });
  await powerUpService.removePowerUpsRemoteForCommand(db, commandId, fake);
  assert(!fake.powerUps.has('powerup-1'), 'command cleanup removes remote Bits Power-up');

  // Stop all warns Bits are not refunded.
  sse.clear();
  queueRepo.insertPaidQueueItem(db, {
    lane_key: 'default',
    media_source: 'clip',
    clip_id: 1,
    media_title: 'Bits clip one',
    viewer_name: 'Bits Viewer',
    cost: 250,
    currency: 'bits',
    redeemed_at: new Date(now + 5000).toISOString(),
  });
  await coordinator.processPaidQueue(paths, fakeRewards, now + 5000);
  const stopResult = await coordinator.stopAllPlaybackCoordinated(
    paths,
    db,
    true,
    fakeRewards,
  );
  assert(
    stopResult.canceled_paid_items === 1 &&
      stopResult.warnings.some((warning) => warning.includes('Bits Power-ups are not refunded')),
    'Stop all cancels Bits item and warns no refund',
    JSON.stringify(stopResult),
  );

  sse.emit('close');
  void bitsConfig;
  void fake.calls;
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
