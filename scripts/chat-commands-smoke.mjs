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

const PORT = Number(process.env.SMB_CHAT_SMOKE_PORT || 4401);
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smb-chat-smoke-'));
const appDataRoot = path.join(tempRoot, 'AppData');
const appData = path.join(appDataRoot, 'LocalSoundboardServer');
const dbFile = path.join(appData, 'database', 'storage.db');
const mediaRoot = path.join(appData, 'media');
const GIF_ONE = '11111111-1111-4111-8111-111111111111';
const GIF_TWO = '22222222-2222-4222-8222-222222222222';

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
            ? {
                'Content-Type': 'application/json',
                'Content-Length': payload.length,
              }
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
      if (!out.includes('Express listening')) {
        reject(new Error(`server exited ${code}: ${out}`));
      }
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
  if (!first) return null;
  return first.split(';')[0];
}

function seedMedia() {
  const files = [
    'thumbnails/smoke_clip_1.jpg',
    'thumbnails/smoke_clip_2.jpg',
    'thumbnails/smoke_clip_3.jpg',
    'audio/smoke_clip_1.mp3',
    'audio/smoke_clip_2.mp3',
    'audio/smoke_clip_3.mp3',
    'gifs/smoke-one.gif',
    'gifs/smoke-two.gif',
  ];
  for (const relative of files) {
    const absolute = path.join(mediaRoot, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, 'smoke');
  }
  db = new Database(dbFile);
  db.pragma('foreign_keys = ON');
  db.prepare(
    `INSERT INTO categories (name) VALUES ('Smoke category')`,
  ).run();
  const insertClip = db.prepare(
    `INSERT INTO clips (
       title, youtube_url, start_time, end_time, thumbnail_original_path,
       thumbnail_cropped_path, audio_path, clip_type, tags
     ) VALUES (?, 'https://example.test/source', '00:00:00.000', '00:00:10.000', ?, ?, ?, 'audio', '')`,
  );
  insertClip.run(
    'Smoke clip one',
    'thumbnails/smoke_clip_1.jpg',
    'thumbnails/smoke_clip_1.jpg',
    'audio/smoke_clip_1.mp3',
  );
  insertClip.run(
    'Smoke clip two',
    'thumbnails/smoke_clip_2.jpg',
    'thumbnails/smoke_clip_2.jpg',
    'audio/smoke_clip_2.mp3',
  );
  insertClip.run(
    'Smoke clip three',
    'thumbnails/smoke_clip_3.jpg',
    'thumbnails/smoke_clip_3.jpg',
    'audio/smoke_clip_3.mp3',
  );
  const insertGif = db.prepare(
    `INSERT INTO media_search_cache (
       provider, external_id, title, search_text, media_path, preview_path,
       media_kind, width, height, is_animated, source_play_url, source_preview_url
     ) VALUES ('imported', ?, ?, ?, ?, NULL, 'image', 100, 100, 0, '', '')`,
  );
  insertGif.run(GIF_ONE, 'Risada', 'risada', 'gifs/smoke-one.gif');
  insertGif.run(GIF_TWO, 'Outra', 'outra', 'gifs/smoke-two.gif');
  return db;
}

async function main() {
  await startServer();
  console.log('server started in', tempRoot);

  let r = await request({ path: '/api/chat-commands' });
  assert(r.status === 401, 'GET /api/chat-commands requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/status' });
  assert(r.status === 401, 'GET /api/chat-commands/status requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/media-options?kind=clip' });
  assert(r.status === 401, 'GET media-options requires auth', `got ${r.status}`);
  r = await request({
    method: 'POST',
    path: '/api/chat-commands',
    body: JSON.stringify({}),
  });
  assert(r.status === 401, 'POST /api/chat-commands requires auth', `got ${r.status}`);
  r = await request({ method: 'PATCH', path: '/api/chat-commands/1', body: JSON.stringify({}) });
  assert(r.status === 401, 'PATCH /api/chat-commands requires auth', `got ${r.status}`);
  r = await request({ method: 'DELETE', path: '/api/chat-commands/1' });
  assert(r.status === 401, 'DELETE /api/chat-commands requires auth', `got ${r.status}`);

  r = await request({
    method: 'POST',
    path: '/api/auth/setup',
    headers: { Origin: `http://127.0.0.1:${PORT}` },
    body: JSON.stringify({ password: 'password123' }),
  });
  const cookie = cookiePair(r);
  const csrf = r.json?.csrfToken;
  assert(r.status === 201 && Boolean(cookie && csrf), 'auth setup succeeded');
  const authHeaders = { Cookie: cookie, 'X-CSRF-Token': csrf };

  r = await request({
    method: 'POST',
    path: '/api/chat-commands',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert(
    r.status === 403 && r.json?.error === 'invalid_csrf',
    'chat command mutation requires CSRF',
    `got ${r.status} ${r.text}`,
  );

  db = seedMedia();

  r = await request({ path: '/api/chat-commands', headers: { Cookie: cookie } });
  assert(r.status === 200 && Array.isArray(r.json?.commands) && r.json.commands.length === 0, 'empty command list');

  // Create + normalization.
  r = await request({
    method: 'POST',
    path: '/api/chat-commands',
    headers: authHeaders,
    body: JSON.stringify({
      media: { type: 'clip', clip_id: 1 },
      command: 'Risada',
      enabled: true,
    }),
  });
  assert(
    r.status === 201 && r.json?.command?.command === '!risada' && r.json.command.enabled === true,
    'create normalizes command to lowercase with !',
    `${r.status} ${r.text}`,
  );
  const clipOneCommand = r.json?.command;
  assert(
    clipOneCommand?.media_title === 'Smoke clip one' && clipOneCommand?.media_type === 'clip',
    'command DTO includes media title/type',
  );

  r = await request({
    method: 'POST',
    path: '/api/chat-commands',
    headers: authHeaders,
    body: JSON.stringify({
      media: { type: 'clip', clip_id: 1 },
      command: '!other',
    }),
  });
  assert(
    r.status === 409 && r.json?.error === 'chat_command_media_has_command',
    'reject second command for same media',
    `${r.status} ${r.text}`,
  );

  r = await request({
    method: 'POST',
    path: '/api/chat-commands',
    headers: authHeaders,
    body: JSON.stringify({
      media: { type: 'clip', clip_id: 2 },
      command: '!risada',
    }),
  });
  assert(
    r.status === 409 && r.json?.error === 'chat_command_conflict',
    'reject duplicate command name',
    `${r.status} ${r.text}`,
  );

  r = await request({
    method: 'POST',
    path: '/api/chat-commands',
    headers: authHeaders,
    body: JSON.stringify({
      media: { type: 'clip', clip_id: 2 },
      auto_generate: true,
      enabled: true,
    }),
  });
  assert(
    r.status === 201 && r.json?.command?.command === '!cl2',
    'auto-generate !cl<id> for existing clip',
    `${r.status} ${r.text}`,
  );

  r = await request({
    method: 'PATCH',
    path: `/api/chat-commands/${clipOneCommand.id}`,
    headers: authHeaders,
    body: JSON.stringify({ command: '!Risada_2', enabled: false }),
  });
  assert(
    r.status === 200 &&
      r.json?.command?.command === '!risada_2' &&
      r.json.command.enabled === false,
    'patch command and enabled flag',
    `${r.status} ${r.text}`,
  );

  r = await request({
    path: `/api/chat-commands?search=${encodeURIComponent('risada_2')}`,
    headers: { Cookie: cookie },
  });
  assert(
    r.status === 200 && r.json?.commands?.length === 1 && r.json.commands[0].id === clipOneCommand.id,
    'search commands by command name',
    `${r.status} ${r.text}`,
  );

  // Clip metadata integration + transactional rollback.
  r = await request({
    method: 'PATCH',
    path: '/api/clips/3/metadata',
    headers: authHeaders,
    body: JSON.stringify({
      title: 'Smoke clip three',
      categories: ['Smoke category'],
      tags: 'smoke',
      chat_command: { action: 'save', command: '!meta_clip', enabled: true },
    }),
  });
  assert(
    r.status === 200 && r.json?.chat_command?.command === '!meta_clip',
    'clip metadata saves chat command',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PATCH',
    path: '/api/clips/3/metadata',
    headers: authHeaders,
    body: JSON.stringify({
      title: 'Should rollback',
      categories: ['Smoke category'],
      tags: 'smoke',
      chat_command: { action: 'save', command: '!cl2' },
    }),
  });
  assert(
    r.status === 409 && r.json?.error === 'chat_command_conflict',
    'clip metadata rejects duplicate command',
    `${r.status} ${r.text}`,
  );
  const clipThreeTitle = db.prepare('SELECT title FROM clips WHERE id = 3').get().title;
  assert(clipThreeTitle === 'Smoke clip three', 'clip metadata rollback leaves title unchanged');

  r = await request({
    method: 'DELETE',
    path: '/api/clips/3',
    headers: authHeaders,
  });
  assert(r.status === 200, 'delete temporary clip', `${r.status} ${r.text}`);
  const clipThreeCommandCount = db
    .prepare('SELECT COUNT(*) AS count FROM chat_commands WHERE clip_id = 3')
    .get().count;
  assert(clipThreeCommandCount === 0, 'clip deletion removes its chat command');

  // GIF metadata integration + transactional rollback + cache delete cleanup.
  r = await request({
    method: 'PUT',
    path: `/api/media-search/cache/imported/${GIF_ONE}/metadata`,
    headers: authHeaders,
    body: JSON.stringify({
      title: 'Risada',
      tags: [],
      chat_command: { action: 'save', auto_generate: true, enabled: true },
    }),
  });
  assert(
    r.status === 200 && r.json?.chat_command?.command === '!gif_risada',
    'GIF metadata auto-generates !gif_<slug>',
    `${r.status} ${r.text}`,
  );
  r = await request({
    method: 'PUT',
    path: `/api/media-search/cache/imported/${GIF_TWO}/metadata`,
    headers: authHeaders,
    body: JSON.stringify({
      title: 'Should rollback',
      tags: [],
      chat_command: { action: 'save', command: '!gif_risada' },
    }),
  });
  assert(
    r.status === 409 && r.json?.error === 'chat_command_conflict',
    'GIF metadata rejects duplicate command',
    `${r.status} ${r.text}`,
  );
  const gifTwoTitle = db
    .prepare("SELECT title FROM media_search_cache WHERE provider = 'imported' AND external_id = ?")
    .get(GIF_TWO).title;
  assert(gifTwoTitle === 'Outra', 'GIF metadata rollback leaves title unchanged');

  r = await request({
    path: `/api/media-search/cache/imported/${GIF_ONE}`,
    headers: { Cookie: cookie },
  });
  assert(
    r.status === 200 &&
      r.json?.title === 'Risada' &&
      r.json?.chat_command?.command === '!gif_risada',
    'GIF metadata GET returns chat command',
    `${r.status} ${r.text}`,
  );

  r = await request({
    method: 'DELETE',
    path: `/api/media-search/cache/imported/${GIF_ONE}`,
    headers: authHeaders,
  });
  assert(r.status === 200, 'delete temporary GIF', `${r.status} ${r.text}`);
  const gifCommandCount = db
    .prepare(
      "SELECT COUNT(*) AS count FROM chat_commands WHERE gif_provider = 'imported' AND gif_external_id = ?",
    )
    .get(GIF_ONE).count;
  assert(gifCommandCount === 0, 'GIF deletion removes its chat command');

  // Twitch status: no real Twitch configured, listener stops cleanly.
  r = await request({ path: '/api/chat-commands/status', headers: { Cookie: cookie } });
  assert(
    r.status === 200 &&
      r.json?.twitch?.connected === false &&
      r.json?.listener?.state === 'disconnected' &&
      !r.text.includes('access_token'),
    'status reports disconnected listener without secrets',
    `${r.status} ${r.text}`,
  );

  // Rules and listener processor (fake playback, no Twitch network).
  const rules = await import(pathToFileURL(path.join(REPO, 'backend/dist/services/chatCommandRules.js')).href);
  assert(rules.normalizeChatCommand('Risada') === '!risada', 'rule: prefix + lowercase');
  let invalid = false;
  try {
    rules.normalizeChatCommand('!bad-command');
  } catch (err) {
    invalid = err?.code === 'invalid_chat_command';
  }
  assert(invalid, 'rule: rejects invalid characters');
  assert(
    rules.suggestGifChatCommand('Risada é Boa') === '!gif_risada_e_boa',
    'rule: GIF slug removes accents and separators',
  );
  assert(
    rules.suggestGifChatCommand('x'.repeat(100)).length === 41,
    'rule: GIF suggestion respects 40 chars after !',
  );
  assert(rules.suggestClipChatCommand(42) === '!cl42', 'rule: clip suggestion');

  // Legacy compatibility: older local databases may still have media_source NOT NULL.
  const legacyDb = new Database(':memory:');
  legacyDb.pragma('foreign_keys = ON');
  legacyDb.exec(`
    CREATE TABLE clips (id INTEGER PRIMARY KEY, title TEXT, clip_type TEXT);
    CREATE TABLE media_search_cache (
      provider TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL,
      PRIMARY KEY (provider, external_id)
    );
    CREATE TABLE chat_commands (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      command TEXT NOT NULL UNIQUE,
      media_source TEXT NOT NULL CHECK (media_source IN ('clip', 'gif')),
      clip_id INTEGER REFERENCES clips(id) ON DELETE SET NULL,
      gif_provider TEXT,
      gif_external_id TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO clips (id, title, clip_type) VALUES (1, 'Legacy clip', 'audio');
  `);
  const legacyRepo = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/db/repositories/chatCommands.js')).href
  );
  legacyRepo.ensureChatCommandsSchema(legacyDb);
  const legacyInserted = legacyRepo.insertChatCommandRow(
    legacyDb,
    { type: 'clip', id: 1 },
    '!legacy_clip',
    true,
  );
  const legacyStored = legacyDb
    .prepare('SELECT media_source, clip_id FROM chat_commands WHERE id = ?')
    .get(legacyInserted.id);
  assert(
    legacyStored.media_source === 'clip' && legacyStored.clip_id === 1,
    'legacy chat_commands table with media_source column still accepts new commands',
    JSON.stringify(legacyStored),
  );
  legacyDb.close();

  const listener = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/chatCommandListener.js')).href
  );
  const twitchTypes = await import(
    pathToFileURL(path.join(REPO, 'backend/dist/services/twitchTypes.js')).href
  );
  assert(
    !twitchTypes.TWITCH_REQUIRED_SCOPES.includes(twitchTypes.TWITCH_CHAT_SCOPE),
    'free chat playback no longer requires the chat scope',
  );
  assert(listener.extractChatCommand('  !CL2 extra') === '!cl2', 'listener: extracts first command token');
  assert(listener.extractChatCommand('hello') === null, 'listener: ignores non-command messages');
  listener.resetChatCommandDedupe();
  const played = [];
  const fakePort = {
    playClip(clipId) {
      played.push(`clip:${clipId}`);
    },
    async playGif(provider, externalId) {
      played.push(`gif:${provider}:${externalId}`);
    },
  };
  const pathsStub = { databaseFile: dbFile };
  let status = await listener.processChatCommandMessage(
    pathsStub,
    db,
    { message_id: 'm1', message: { text: '!cl2 now' } },
    fakePort,
  );
  assert(
    status === 'ignored' && played.length === 0,
    'listener: enabled commands do not trigger free playback from chat',
    `${status} ${played}`,
  );
  status = await listener.processChatCommandMessage(
    pathsStub,
    db,
    { message_id: 'm2', message: { text: '!risada_2' } },
    fakePort,
  );
  assert(status === 'ignored' && played.length === 0, 'listener: ignores disabled commands');
  status = await listener.processChatCommandMessage(
    pathsStub,
    db,
    { message_id: 'm3', message: { text: '!unknown' } },
    fakePort,
  );
  assert(status === 'ignored' && played.length === 0, 'listener: ignores unknown commands');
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
