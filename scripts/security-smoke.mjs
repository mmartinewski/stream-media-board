import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(REPO, 'package.json'));
const Database = require('better-sqlite3');

const PORT = 4399;
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smb-security-smoke-'));
const appData = path.join(tempRoot, 'AppData');
fs.mkdirSync(appData, { recursive: true });
const dbFile = path.join(appData, 'LocalSoundboardServer', 'database', 'storage.db');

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
        res.on('data', (c) => chunks.push(c));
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
      APPDATA: appData,
      PERSONAL_CLIP_PLAYER_ROOT: REPO,
      PORT: String(PORT),
      SMB_ALLOWED_HOSTS: 'smb.home:8443,192.168.1.13:8443',
    };
    delete env.SMB_HOST;
    child = spawn(process.execPath, [path.join(REPO, 'backend/dist/index.js')], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const timer = setTimeout(() => reject(new Error('server start timeout: ' + out)), 20000);
    child.stdout.on('data', (d) => {
      out += d.toString();
      if (out.includes('Express listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (d) => {
      out += d.toString();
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

function runCli(args) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      APPDATA: appData,
      PERSONAL_CLIP_PLAYER_ROOT: REPO,
    };
    delete env.SMB_RESET_PASSWORD;
    const p = spawn(process.execPath, [path.join(REPO, 'backend/dist/cli/resetPassword.js'), ...args], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d.toString()));
    p.stderr.on('data', (d) => (err += d.toString()));
    p.on('exit', (code) => resolve({ code, out, err }));
  });
}

function cookiePair(res) {
  const set = res.headers['set-cookie'];
  const first = Array.isArray(set) ? set[0] : set;
  if (!first) return { raw: null, cookie: null };
  const pair = first.split(';')[0];
  return { raw: first, cookie: pair };
}

async function main() {
  await startServer();
  console.log('server started in', tempRoot);

  // Health + public session
  let r = await request({ path: '/api/health' });
  assert(r.status === 200 && r.json?.status === 'ok', 'GET /api/health public');

  r = await request({ path: '/api/auth/session' });
  assert(r.status === 200 && r.json?.configured === false && r.json?.authenticated === false, 'initial auth session unconfigured');

  // Default deny
  r = await request({ path: '/api/clips' });
  assert(r.status === 401, 'GET /api/clips requires auth', `got ${r.status}`);
  r = await request({ path: '/api/macros' });
  assert(r.status === 401, 'GET /api/macros requires auth', `got ${r.status}`);
  r = await request({ path: '/api/lan/status' });
  assert(r.status === 401, 'GET /api/lan/status requires auth', `got ${r.status}`);
  r = await request({ path: '/api/settings', method: 'PUT', body: JSON.stringify({ playback_volume: 40 }) });
  assert(r.status === 401, 'PUT /api/settings requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands' });
  assert(r.status === 401, 'GET /api/chat-commands requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/status' });
  assert(r.status === 401, 'GET /api/chat-commands/status requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/media-options?kind=clip' });
  assert(r.status === 401, 'GET /api/chat-commands/media-options requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands', method: 'POST', body: JSON.stringify({}) });
  assert(r.status === 401, 'POST /api/chat-commands requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/1', method: 'PATCH', body: JSON.stringify({}) });
  assert(r.status === 401, 'PATCH /api/chat-commands requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/1', method: 'DELETE' });
  assert(r.status === 401, 'DELETE /api/chat-commands requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/rewards/settings' });
  assert(r.status === 401, 'GET /api/chat-commands/rewards/settings requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/rewards/settings', method: 'PUT', body: JSON.stringify({}) });
  assert(r.status === 401, 'PUT /api/chat-commands/rewards/settings requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/rewards/resync', method: 'POST' });
  assert(r.status === 401, 'POST /api/chat-commands/rewards/resync requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/redemptions/pending' });
  assert(r.status === 401, 'GET /api/chat-commands/redemptions/pending requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/redemptions/reconcile', method: 'POST' });
  assert(r.status === 401, 'POST /api/chat-commands/redemptions/reconcile requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/redemptions/1/cancel', method: 'POST' });
  assert(r.status === 401, 'POST /api/chat-commands/redemptions/:id/cancel requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/queue' });
  assert(r.status === 401, 'GET /api/chat-commands/queue requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/activity' });
  assert(r.status === 401, 'GET /api/chat-commands/activity requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/queue/1/cancel', method: 'POST' });
  assert(r.status === 401, 'POST /api/chat-commands/queue/:id/cancel requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/1/icons' });
  assert(r.status === 401, 'GET /api/chat-commands/:id/icons requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/1/icons', method: 'PUT', body: '{}' });
  assert(r.status === 401, 'PUT /api/chat-commands/:id/icons requires auth', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/icons/1/112' });
  assert(r.status === 401, 'GET /api/chat-commands/icons/:commandId/:size requires auth', `got ${r.status}`);
  r = await request({
    path: `/api/browser-source/playback/${'a'.repeat(64)}/started`,
    method: 'POST',
    body: '{}',
  });
  assert(
    r.status === 404 && r.json?.error === 'playback_token_not_found',
    'public playback ack accepts token format but unknown token is 404',
    `got ${r.status}`,
  );
  r = await request({
    path: `/api/browser-source/playback/${'a'.repeat(64)}/other`,
    method: 'POST',
    body: '{}',
  });
  assert(r.status === 401, 'playback ack with invalid phase is not public', `got ${r.status}`);

  // Host / Origin
  r = await request({ path: '/api/health', headers: { Host: 'evil.example' } });
  assert(r.status === 403 && r.json?.error === 'invalid_host', 'invalid Host rejected', `got ${r.status}`);
  r = await request({ path: '/api/health', headers: { Host: 'smb.home:8443' } });
  assert(r.status === 200, 'configured LAN Host accepted');
  r = await request({
    path: '/api/auth/setup',
    method: 'POST',
    headers: { Origin: 'https://evil.example' },
    body: JSON.stringify({ password: 'password123' }),
  });
  assert(r.status === 403 && r.json?.error === 'invalid_origin', 'invalid Origin rejected', `got ${r.status}`);
  r = await request({
    path: '/api/auth/setup',
    method: 'POST',
    headers: { Origin: 'https://smb.home:8443', Host: 'smb.home:8443' },
    body: JSON.stringify({ password: 'short' }),
  });
  assert(r.status === 400, 'setup enforces min password length', `got ${r.status}`);

  // Setup
  r = await request({
    path: '/api/auth/setup',
    method: 'POST',
    headers: { Origin: `http://127.0.0.1:${PORT}` },
    body: JSON.stringify({ password: 'password123' }),
  });
  assert(r.status === 201 && r.json?.authenticated === true && typeof r.json?.csrfToken === 'string', 'setup creates session');
  assert(!r.text.includes('password123'), 'setup response contains no password');
  const setupCookie = cookiePair(r);
  assert(Boolean(setupCookie.raw && /HttpOnly/i.test(setupCookie.raw) && /SameSite=Strict/i.test(setupCookie.raw)), 'session cookie flags HttpOnly+SameSite=Strict', setupCookie.raw ?? 'no cookie');
  let cookie = setupCookie.cookie;
  let csrf = r.json.csrfToken;

  // Second setup rejected
  r = await request({ path: '/api/auth/setup', method: 'POST', body: JSON.stringify({ password: 'anotherpass1' }) });
  assert(r.status === 409, 'second setup rejected', `got ${r.status}`);

  // Session
  r = await request({ path: '/api/auth/session', headers: { Cookie: cookie } });
  assert(r.status === 200 && r.json?.configured === true && r.json?.authenticated === true && r.json?.csrfToken === csrf, 'session authenticated with cookie');
  r = await request({ path: '/api/clips', headers: { Cookie: cookie } });
  assert(r.status === 200, 'GET /api/clips with session', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands', headers: { Cookie: cookie } });
  assert(r.status === 200, 'GET /api/chat-commands with session', `got ${r.status}`);
  r = await request({ path: '/api/chat-commands/status', headers: { Cookie: cookie } });
  assert(
    r.status === 200 && r.json?.twitch?.connected === false && !r.text.includes('access_token'),
    'GET /api/chat-commands/status with session returns no secrets',
    `got ${r.status}`,
  );
  r = await request({ path: '/api/chat-commands/rewards/settings', headers: { Cookie: cookie } });
  assert(
    r.status === 200 && r.json?.wildcard_reward === null && r.json?.sync,
    'GET /api/chat-commands/rewards/settings with session',
    `got ${r.status}`,
  );
  r = await request({ path: '/api/chat-commands/redemptions/pending', headers: { Cookie: cookie } });
  assert(
    r.status === 200 && Array.isArray(r.json?.redemptions),
    'GET pending redemptions with session',
    `got ${r.status}`,
  );
  r = await request({ path: '/api/lan/status', headers: { Cookie: cookie } });
  assert(
    r.status === 200 &&
      Array.isArray(r.json?.lan_ips) &&
      Array.isArray(r.json?.allowed_hosts) &&
      typeof r.json?.ca?.exists === 'boolean',
    'GET /api/lan/status returns LAN help data',
    `got ${r.status} ${r.text.slice(0, 120)}`,
  );

  // CSRF
  r = await request({ path: '/api/settings', method: 'PUT', headers: { Cookie: cookie }, body: JSON.stringify({ playback_volume: 41 }) });
  assert(r.status === 403 && r.json?.error === 'invalid_csrf', 'mutation without CSRF rejected', `got ${r.status}`);
  r = await request({ path: '/api/settings', method: 'PUT', headers: { Cookie: cookie, 'X-CSRF-Token': 'wrong' }, body: JSON.stringify({ playback_volume: 41 }) });
  assert(r.status === 403, 'mutation with wrong CSRF rejected', `got ${r.status}`);
  r = await request({
    path: '/api/chat-commands',
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({}),
  });
  assert(
    r.status === 403 && r.json?.error === 'invalid_csrf',
    'chat command mutation without CSRF rejected',
    `got ${r.status}`,
  );
  r = await request({
    path: '/api/chat-commands/1',
    method: 'PATCH',
    headers: { Cookie: cookie, 'X-CSRF-Token': 'wrong' },
    body: JSON.stringify({}),
  });
  assert(
    r.status === 403 && r.json?.error === 'invalid_csrf',
    'chat command PATCH with wrong CSRF rejected',
    `got ${r.status}`,
  );
  r = await request({
    path: '/api/chat-commands/rewards/settings',
    method: 'PUT',
    headers: { Cookie: cookie },
    body: JSON.stringify({}),
  });
  assert(
    r.status === 403 && r.json?.error === 'invalid_csrf',
    'rewards settings PUT without CSRF rejected',
    `got ${r.status}`,
  );
  r = await request({
    path: '/api/chat-commands/redemptions/reconcile',
    method: 'POST',
    headers: { Cookie: cookie },
  });
  assert(
    r.status === 403 && r.json?.error === 'invalid_csrf',
    'redemption reconcile without CSRF rejected',
    `got ${r.status}`,
  );
  r = await request({
    path: '/api/chat-commands/redemptions/1/cancel',
    method: 'POST',
    headers: { Cookie: cookie },
  });
  assert(
    r.status === 403 && r.json?.error === 'invalid_csrf',
    'redemption cancel without CSRF rejected',
    `got ${r.status}`,
  );
  r = await request({
    path: '/api/chat-commands/queue/1/cancel',
    method: 'POST',
    headers: { Cookie: cookie },
  });
  assert(
    r.status === 403 && r.json?.error === 'invalid_csrf',
    'queue cancel without CSRF rejected',
    `got ${r.status}`,
  );
  r = await request({
    path: '/api/chat-commands/1/icons',
    method: 'PUT',
    headers: { Cookie: cookie },
    body: '{}',
  });
  assert(
    r.status === 403 && r.json?.error === 'invalid_csrf',
    'command icon upload without CSRF rejected',
    `got ${r.status}`,
  );
  r = await request({ path: '/api/settings', method: 'PUT', headers: { Cookie: cookie, 'X-CSRF-Token': csrf }, body: JSON.stringify({ playback_volume: 41 }) });
  assert(r.status === 200 && r.json?.playback_volume === 41, 'mutation with CSRF succeeds', `got ${r.status} ${r.text}`);
  r = await request({
    path: '/api/settings',
    method: 'PUT',
    headers: { Cookie: cookie, 'X-CSRF-Token': csrf, Origin: 'https://evil.example' },
    body: JSON.stringify({ playback_volume: 42 }),
  });
  assert(r.status === 403 && r.json?.error === 'invalid_origin', 'mutation invalid Origin rejected even with CSRF', `got ${r.status}`);

  // Public SSE/media-ish routes
  const sse = await new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: PORT, path: '/api/alerts/events', headers: { Host: `127.0.0.1:${PORT}` } },
      (res) => {
        resolve({ status: res.statusCode, headers: res.headers });
        req.destroy();
      },
    );
    req.on('error', (err) => {
      if (err.code === 'ECONNRESET') return;
      reject(err);
    });
    req.end();
  });
  assert(sse.status === 200 && String(sse.headers['content-type']).includes('text/event-stream') && sse.headers['x-accel-buffering'] === 'no', 'public alerts SSE with no-buffering headers');
  r = await request({ path: '/api/browser-source/status' });
  assert(r.status === 401, 'browser-source status protected', `got ${r.status}`);
  r = await request({ path: '/api/stage-categories/by-key/default' });
  assert(r.status === 200 && r.json?.key === 'default', 'public stage category lookup by key', `got ${r.status} ${r.text.slice(0, 120)}`);
  r = await request({ path: '/api/stage-categories' });
  assert(r.status === 401, 'stage category list protected', `got ${r.status}`);
  r = await request({ path: '/api/cue' });
  assert(r.status === 200, 'public cue config GET', `got ${r.status}`);
  r = await request({ path: '/api/webhooks/streamerbot/events', method: 'POST', body: JSON.stringify({}) });
  assert(r.status === 400, 'public streamerbot webhook reachable', `got ${r.status}`);
  r = await request({ path: '/api/webhooks/twitch/events', method: 'POST', body: JSON.stringify({}) });
  assert(r.status !== 401, 'public twitch webhook reachable', `got ${r.status}`);
  r = await request({ path: '/api/advss/status' });
  assert(r.status === 401, 'advss status protected', `got ${r.status}`);

  // Logout
  r = await request({ path: '/api/auth/logout', method: 'POST', headers: { Cookie: cookie } });
  assert(r.status === 403, 'logout without CSRF rejected when session exists', `got ${r.status}`);
  r = await request({ path: '/api/auth/logout', method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': csrf } });
  assert(r.status === 200, 'logout with CSRF succeeds', `got ${r.status}`);
  r = await request({ path: '/api/clips', headers: { Cookie: cookie } });
  assert(r.status === 401, 'old session cookie rejected after logout', `got ${r.status}`);

  // Login wrong/correct/rate limit
  r = await request({ path: '/api/auth/login', method: 'POST', body: JSON.stringify({ password: 'wrongpass' }) });
  assert(r.status === 401 && !r.text.includes('wrongpass'), 'wrong password generic 401', `got ${r.status}`);
  r = await request({ path: '/api/auth/login', method: 'POST', body: JSON.stringify({ password: 'password123' }) });
  assert(r.status === 200 && r.json?.authenticated === true, 'correct password login succeeds', `got ${r.status}`);
  cookie = cookiePair(r).cookie;
  csrf = r.json.csrfToken;

  for (let i = 0; i < 5; i += 1) {
    r = await request({
      path: '/api/auth/login',
      method: 'POST',
      headers: { 'X-Forwarded-For': '192.168.1.50' },
      body: JSON.stringify({ password: 'wrongpass' }),
    });
    assert(r.status === 401, `brute attempt ${i + 1} returns 401`, `got ${r.status}`);
  }
  r = await request({
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'X-Forwarded-For': '192.168.1.50' },
    body: JSON.stringify({ password: 'password123' }),
  });
  assert(r.status === 429 && Boolean(r.headers['retry-after']), 'rate limit returns 429 after 5 failures', `got ${r.status}`);
  r = await request({
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'X-Forwarded-For': '192.168.1.51' },
    body: JSON.stringify({ password: 'password123' }),
  });
  assert(r.status === 200, 'other IP can still login', `got ${r.status}`);

  // Session expiry (direct temp DB manipulation)
  {
    const db = new Database(dbFile);
    db.prepare('UPDATE app_sessions SET expires_at = ?').run(Date.now() - 1000);
    db.close();
  }
  r = await request({ path: '/api/auth/session', headers: { Cookie: cookie } });
  assert(r.status === 200 && r.json?.authenticated === false, 'expired session is unauthenticated', JSON.stringify(r.json));
  r = await request({ path: '/api/clips', headers: { Cookie: cookie } });
  assert(r.status === 401, 'expired session gets 401', `got ${r.status}`);

  // DB contains no plaintext password
  {
    const db = new Database(dbFile, { readonly: true });
    const authRow = db.prepare('SELECT * FROM app_auth WHERE id = 1').get();
    assert(Boolean(authRow) && authRow.password_hash.length >= 64 && authRow.password_hash !== 'password123' && authRow.password_salt.length >= 16, 'password stored as hash+salt');
    db.close();
  }

  // Secret migration test: stop, insert plaintext, restart
  await stopServer();
  {
    const db = new Database(dbFile);
    const upsert = db.prepare(
      `INSERT INTO app_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    );
    upsert.run('integration.twitch.client_id', 'fake-client-id');
    upsert.run('integration.twitch.client_secret', 'fake-client-secret-xyz');
    upsert.run('integration.twitch.access_token', 'fake-access-token-xyz');
    upsert.run('integration.twitch.refresh_token', 'fake-refresh-token-xyz');
    upsert.run('integration.twitch.broadcaster_id', '12345');
    upsert.run('integration.giphy.api_key', 'fake-giphy-key-xyz');
    db.close();
  }
  await startServer();
  {
    const db = new Database(dbFile, { readonly: true });
    const rows = db.prepare('SELECT key, value FROM app_settings WHERE key LIKE ? OR key = ?').all('integration.twitch.%', 'integration.giphy.api_key');
    const map = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    assert(String(map['integration.twitch.client_secret']).startsWith('enc:v1:'), 'client_secret encrypted after migration');
    assert(String(map['integration.twitch.access_token']).startsWith('enc:v1:'), 'access_token encrypted after migration');
    assert(String(map['integration.twitch.refresh_token']).startsWith('enc:v1:'), 'refresh_token encrypted after migration');
    assert(String(map['integration.giphy.api_key']).startsWith('enc:v1:'), 'giphy api_key encrypted after migration');
    const rawText = fs.readFileSync(dbFile).toString('latin1');
    assert(!rawText.includes('fake-client-secret-xyz') && !rawText.includes('fake-access-token-xyz') && !rawText.includes('fake-giphy-key-xyz'), 'DB raw file has no plaintext fake secrets');
    db.close();
  }
  const backups = fs.readdirSync(path.dirname(dbFile)).filter((name) => name.startsWith('storage.db.pre-secrets-'));
  assert(backups.length >= 1, 'pre-migration DB backup created', backups.join(','));
  r = await request({ path: '/api/auth/login', method: 'POST', body: JSON.stringify({ password: 'password123' }) });
  assert(r.status === 200, 'login after restart/migration succeeds', `got ${r.status}`);
  cookie = cookiePair(r).cookie;
  csrf = r.json.csrfToken;
  r = await request({ path: '/api/integrations/twitch/status', headers: { Cookie: cookie } });
  assert(r.status === 200 && r.json?.client_id_configured === true && r.json?.connected === true, 'Twitch status reads decrypted values after migration', JSON.stringify(r.json));
  assert(!r.text.includes('fake-client-secret-xyz') && !r.text.includes('fake-access-token-xyz') && !r.text.includes('fake-refresh-token-xyz'), 'Twitch status response contains no secrets');
  r = await request({ path: '/api/integrations/giphy', headers: { Cookie: cookie } });
  assert(r.status === 200 && r.json?.giphy_api_key_configured === true && !r.text.includes('fake-giphy-key-xyz'), 'Giphy status returns only configured flag');

  // CLI password reset
  let cli = await runCli(['--password', 'newpassword456']);
  assert(cli.code === 0 && !cli.out.includes('newpassword456') && !cli.err.includes('newpassword456'), 'reset-password CLI succeeds without echoing password', cli.err);
  r = await request({ path: '/api/auth/login', method: 'POST', body: JSON.stringify({ password: 'password123' }) });
  assert(r.status === 401, 'old password rejected after CLI reset', `got ${r.status}`);
  r = await request({ path: '/api/auth/login', method: 'POST', body: JSON.stringify({ password: 'newpassword456' }) });
  assert(r.status === 200, 'new password works after CLI reset', `got ${r.status}`);
  r = await request({ path: '/api/clips', headers: { Cookie: cookie } });
  assert(r.status === 401, 'CLI reset revokes existing sessions', `got ${r.status}`);

  // Bind check on LAN IP
  const lanAddresses = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (item && item.family === 'IPv4' && !item.internal) lanAddresses.push(item.address);
    }
  }
  if (lanAddresses.length > 0) {
    let connected = false;
    try {
      const res = await fetch(`http://${lanAddresses[0]}:${PORT}/api/health`, { signal: AbortSignal.timeout(1500) });
      connected = res.ok;
    } catch {
      connected = false;
    }
    assert(!connected, `LAN IP ${lanAddresses[0]}:${PORT} not reachable directly`);
  } else {
    console.log('SKIP LAN bind check (no non-internal IPv4)');
  }

  // Check logs do not contain secrets/passwords
  const logFile = path.join(appData, 'LocalSoundboardServer', 'logs', 'latest.log');
  if (fs.existsSync(logFile)) {
    const log = fs.readFileSync(logFile, 'utf8');
    assert(!log.includes('password123') && !log.includes('newpassword456') && !log.includes('fake-client-secret-xyz') && !log.includes('fake-access-token-xyz'), 'logs contain no passwords or secrets');
  }
}

main()
  .catch((err) => {
    failures.push('unexpected: ' + (err?.stack || err));
    console.error(err);
  })
  .finally(async () => {
    await stopServer();
    try {
      const dbFileBackup = dbFile;
      if (fs.existsSync(path.dirname(dbFileBackup))) {
        // close any handles then remove temp dir (retry once for WAL/Windows)
      }
      fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (err) {
      console.log('cleanup warning:', err.message);
    }
    console.log(`\n${passed} passed, ${failures.length} failed`);
    if (failures.length) {
      for (const f of failures) console.log(' - ' + f);
      process.exit(1);
    }
  });
