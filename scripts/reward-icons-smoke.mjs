import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireRoot = createRequire(path.join(REPO, 'package.json'));
const requireBackend = createRequire(path.join(REPO, 'backend', 'package.json'));
const Database = requireRoot('better-sqlite3');
const sharp = requireBackend('sharp');

const PORT = Number(process.env.SMB_REWARD_ICONS_SMOKE_PORT || 4405);
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smb-icons-smoke-'));
const appDataRoot = path.join(tempRoot, 'AppData');
const appData = path.join(appDataRoot, 'LocalSoundboardServer');
const dbFile = path.join(appData, 'database', 'storage.db');
const mediaRoot = path.join(appData, 'media');

let child = null;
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
          const buffer = Buffer.concat(chunks);
          const text = buffer.toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, text, json, buffer });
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

async function iconBuffer(size, color) {
  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: color,
    },
  })
    .png()
    .toBuffer();
}

async function noisyIconBuffer(size) {
  const raw = Buffer.alloc(size * size * 4);
  let seed = 123456789;
  for (let index = 0; index < raw.length; index += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    raw[index] = seed & 0xff;
    raw[index + 1] = (seed >>> 8) & 0xff;
    raw[index + 2] = (seed >>> 16) & 0xff;
    raw[index + 3] = 255;
  }
  return sharp(raw, { raw: { width: size, height: size, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

function buildIconForm(buffers) {
  const form = new FormData();
  for (const size of [28, 56, 112]) {
    const buffer = buffers[size];
    form.append(
      `icon_${size}`,
      new Blob([buffer], { type: 'image/png' }),
      `icon-${size}.png`,
    );
  }
  return form;
}

async function uploadIcons(commandId, buffers, authHeaders = {}) {
  const response = await fetch(`http://127.0.0.1:${PORT}/api/chat-commands/${commandId}/icons`, {
    method: 'PUT',
    headers: authHeaders,
    body: buildIconForm(buffers),
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: response.status, text, json };
}

async function fetchWithCookie(url, cookie) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: PORT,
        path: url,
        headers: { Host: `127.0.0.1:${PORT}`, ...(cookie ? { Cookie: cookie } : {}) },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buffer: Buffer.concat(chunks) }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function seedMedia() {
  const thumb = path.join(mediaRoot, 'thumbnails', 'icons.jpg');
  const audio = path.join(mediaRoot, 'audio', 'icons.mp3');
  fs.mkdirSync(path.dirname(thumb), { recursive: true });
  fs.mkdirSync(path.dirname(audio), { recursive: true });
  fs.writeFileSync(thumb, 'smoke');
  fs.writeFileSync(audio, 'smoke');
  const db = new Database(dbFile);
  db.pragma('foreign_keys = ON');
  db.prepare(
    `INSERT INTO clips (
       title, youtube_url, start_time, end_time, thumbnail_original_path,
       thumbnail_cropped_path, audio_path, clip_type, tags
     ) VALUES ('Icon clip', 'https://example.test/source', '00:00:00.000', '00:00:10.000', ?, ?, ?, 'audio', '')`,
  ).run('thumbnails/icons.jpg', 'thumbnails/icons.jpg', 'audio/icons.mp3');
  db.close();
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

  seedMedia();

  r = await request({
    method: 'POST',
    path: '/api/chat-commands',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      media: { type: 'clip', clip_id: 1 },
      command: '!icon_test',
      enabled: true,
    }),
  });
  assert(r.status === 201, 'command created', `${r.status} ${r.text}`);
  const commandId = r.json.command.id;

  const buffers = {
    28: await iconBuffer(28, '#ff8800'),
    56: await iconBuffer(56, '#ff8800'),
    112: await iconBuffer(112, '#ff8800'),
  };

  let upload = await uploadIcons(commandId, buffers);
  assert(upload.status === 401, 'icon upload requires auth', `got ${upload.status}`);

  upload = await uploadIcons(commandId, {
    28: await iconBuffer(56, '#ff0000'),
    56: buffers[56],
    112: buffers[112],
  }, authHeaders);
  assert(
    upload.status === 400 && upload.json?.error === 'invalid_command_icon_dimensions',
    'wrong icon dimensions are rejected',
    `${upload.status} ${upload.text}`,
  );

  const noisy112 = await noisyIconBuffer(112);
  upload = await uploadIcons(commandId, {
    28: buffers[28],
    56: buffers[56],
    112: noisy112,
  }, authHeaders);
  assert(
    noisy112.length > 25 * 1024 &&
      upload.status === 400 &&
      upload.json?.error === 'command_icon_too_large',
    'icon above Twitch 25 KB limit is rejected',
    `${noisy112.length} ${upload.status} ${upload.text}`,
  );

  r = await request({
    method: 'PUT',
    path: `/api/chat-commands/${commandId}/icons`,
    headers: { Cookie: cookie },
    body: '{}',
  });
  assert(
    r.status === 403 && r.json?.error === 'invalid_csrf',
    'icon upload requires CSRF',
    `${r.status} ${r.text}`,
  );

  upload = await uploadIcons(commandId, buffers, authHeaders);
  assert(
    upload.status === 200 &&
      upload.json?.icons?.urls?.['28'] &&
      upload.json.icons.urls['56'] &&
      upload.json.icons.urls['112'] &&
      upload.json.command?.icons?.version === upload.json.icons.version,
    'three generated icons are saved and linked to the command',
    `${upload.status} ${upload.text}`,
  );
  const icons = upload.json.icons;

  let response = await fetchWithCookie(`/api/chat-commands/${commandId}/icons`, null);
  assert(response.status === 401, 'icons metadata requires auth', `got ${response.status}`);
  response = await fetchWithCookie(`/api/chat-commands/${commandId}/icons`, cookie);
  assert(
    response.status === 200 &&
      JSON.parse(response.buffer.toString('utf8')).icons?.version === icons.version,
    'icons metadata is returned with session',
  );
  response = await fetchWithCookie(icons.urls['112'], null);
  assert(response.status === 401, 'served icon requires auth', `got ${response.status}`);
  response = await fetchWithCookie(icons.urls['112'], cookie);
  assert(
    response.status === 200 &&
      String(response.headers['content-type']).includes('image/png') &&
      response.buffer.length === buffers[112].length,
    'generated PNG is served for dragging/download',
    `${response.status} ${response.headers['content-type']}`,
  );

  r = await request({ path: '/api/chat-commands', headers: { Cookie: cookie } });
  assert(
    r.json?.commands?.[0]?.icons?.version === icons.version,
    'command list includes linked icon metadata',
  );
  const iconDir = path.join(mediaRoot, 'command-icons');
  const filesBeforeDelete = fs.readdirSync(iconDir);
  assert(
    filesBeforeDelete.length === 3 &&
      filesBeforeDelete.every((name) => name.startsWith(`command_${commandId}_`)),
    'three PNG files exist in command-icons storage',
    JSON.stringify(filesBeforeDelete),
  );

  r = await request({
    method: 'DELETE',
    path: `/api/chat-commands/${commandId}`,
    headers: authHeaders,
  });
  assert(r.status === 200, 'delete command with icons', `${r.status} ${r.text}`);
  assert(
    fs.readdirSync(iconDir).filter((name) => name.startsWith(`command_${commandId}_`)).length === 0,
    'deleting command removes its icon files',
  );
}

let exitCode = 0;
try {
  await main();
} catch (err) {
  failures.push(`fatal: ${err instanceof Error ? err.stack || err.message : String(err)}`);
  console.error(err);
} finally {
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
