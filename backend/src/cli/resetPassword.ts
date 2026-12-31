import { readFileSync } from 'node:fs';
import { ensureAppDataDirs, resolvePaths } from '../config/paths.js';
import { closeDb, getDb } from '../db/connection.js';
import { migrate } from '../db/migrate.js';
import {
  deleteAllSessions,
  insertAuditLog,
  updateAuthPassword,
} from '../db/repositories/auth.js';
import {
  MIN_PASSWORD_LENGTH,
  hashPassword,
  isValidPasswordStrength,
} from '../services/auth.js';

async function main(): Promise<void> {
  const password = await resolvePasswordInput();
  if (!isValidPasswordStrength(password)) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const paths = resolvePaths();
  ensureAppDataDirs(paths);
  const db = getDb(paths.databaseFile);
  try {
    migrate(db, paths);
    const { hash, salt } = await hashPassword(password);
    updateAuthPassword(db, hash, salt);
    deleteAllSessions(db);
    insertAuditLog(db, { event: 'password_reset_cli', detail: 'local CLI reset' });
    process.stdout.write('Admin password updated and all sessions revoked.\n');
  } finally {
    closeDb();
  }
}

async function resolvePasswordInput(): Promise<string> {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--password') {
      return args[i + 1] ?? '';
    }
    if (arg?.startsWith('--password=')) {
      return arg.slice('--password='.length);
    }
  }
  const fromEnv = process.env.SMB_RESET_PASSWORD;
  if (fromEnv !== undefined) return fromEnv;

  if (!process.stdin.isTTY) {
    const input = readFileSync(0, 'utf8');
    return input.split(/\r?\n/)[0] ?? '';
  }

  const first = await promptHidden('New password: ');
  const second = await promptHidden('Confirm new password: ');
  if (first !== second) {
    throw new Error('Passwords do not match.');
  }
  return first;
}

function promptHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(prompt);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (char === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          reject(new Error('Cancelled.'));
          return;
        }
        if (char === '\u007f' || char === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        if (char >= ' ') {
          value += char;
          process.stdout.write('*');
        }
      }
    };
    stdin.on('data', onData);
  });
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
