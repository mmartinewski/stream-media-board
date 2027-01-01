import { createServer, type Server } from 'node:http';
import { createApp } from './app.js';
import { ensureAppDataDirs, resolvePaths, type AppPaths } from './config/paths.js';
import { resolvePort } from './config/port.js';
import { resolveHost } from './config/host.js';
import { closeLogger, initLogger, logger } from './lib/logger.js';
import { migrate } from './db/migrate.js';
import { closeDb, getDb } from './db/connection.js';
import { initSecretStore } from './services/secretStore.js';
import { cleanupExpiredStaging } from './services/stagingStore.js';
import { backfillVideoClipMetadata } from './services/videoClipMetadata.js';
import { attachAdvssWebSocket, closeAdvssWebSocket } from './services/advssHub.js';
import {
  startChatCommandListener,
  stopChatCommandListener,
} from './services/chatCommandListener.js';
import { cleanupOrphanCommandIcons } from './services/chatCommandIconService.js';
import {
  startPaidQueueWorker,
  stopPaidQueueWorker,
} from './services/playbackCoordinator.js';

export interface BackendServer {
  readonly paths: AppPaths;
  readonly port: number;
  readonly url: string;
  stop: (signal?: string) => Promise<void>;
}

export async function startBackendServer(): Promise<BackendServer> {
  const paths = resolvePaths();
  ensureAppDataDirs(paths);

  initLogger(paths.logFile);
  logger.info('starting Stream Media Board', {
    appData: paths.appData,
    ytDlpNode: paths.ytDlpNodeExe ?? '(not found)',
  });

  const port = resolvePort(paths.configFile);
  const host = resolveHost();
  logger.info(`resolved port: ${port}; bind host: ${host}`);

  initSecretStore(paths);
  const db = getDb(paths.databaseFile);
  const migratedPaths = migrate(db, paths);
  if (migratedPaths > 0) {
    logger.info(`stored media paths normalized: ${migratedPaths} row(s)`);
  }
  logger.info('SQLite migrations applied');
  const orphanIcons = cleanupOrphanCommandIcons(paths, db);
  if (orphanIcons > 0) {
    logger.info(`command icon cleanup: removed ${orphanIcons} orphan file(s)`);
  }

  const backfilled = await backfillVideoClipMetadata(db, paths);
  if (backfilled > 0) {
    logger.info(`video metadata backfill: updated ${backfilled} clip(s)`);
  }

  const removed = cleanupExpiredStaging(paths.mediaTemp);
  if (removed > 0) {
    logger.info(`initial cleanup: removed ${removed} staging file(s)`);
  }

  const app = createApp(paths);
  logger.info(`binding HTTP server on ${host}:${port}...`);
  let server: Server;
  try {
    server = await listen(createServer(app), port, host);
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as NodeJS.ErrnoException).code) : '';
    if (code === 'EADDRINUSE') {
      logger.error(`port ${port} is already in use — close the other app or change port in config.json`, err);
    } else {
      logger.error(`failed to bind HTTP server on ${host}:${port}`, err);
    }
    throw err;
  }

  logger.info(`Express listening at http://${host}:${port}`);
  attachAdvssWebSocket(server);
  startPaidQueueWorker(paths);
  startChatCommandListener(paths);

  let stopped = false;
  const stop = async (signal = 'shutdown') => {
    if (stopped) return;
    stopped = true;
    logger.info(`received ${signal}, shutting down...`);
    stopPaidQueueWorker();
    stopChatCommandListener();
    closeAdvssWebSocket();
    await closeServer(server);
    closeDb();
    closeLogger();
  };

  const browserHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  return {
    paths,
    port,
    url: `http://${browserHost}:${port}`,
    stop,
  };
}

function listen(server: Server, port: number, host: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(server);
    };

    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}
