import fs from 'node:fs';
import http from 'node:http';
import { createApp } from './app.js';
import { APP_NAME, HOST, ensureDataDirs, getPort } from './config.js';
import { closeDb, getDb } from './db.js';

function startServer(): void {
  const paths = ensureDataDirs();
  getDb();

  const port = getPort();
  const app = createApp();
  const server = http.createServer(app);

  server.on('listening', () => {
    try {
      fs.writeFileSync(paths.pidFile, String(process.pid), 'utf8');
    } catch {
      // ignore pid file write issues
    }
    console.log(`[${APP_NAME}] Listening on http://${HOST}:${port} (data: ${paths.dataDir})`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[${APP_NAME}] Received ${signal}, shutting down...`);

    try {
      if (fs.existsSync(paths.pidFile)) {
        const pidContent = fs.readFileSync(paths.pidFile, 'utf8').trim();
        if (pidContent === String(process.pid)) {
          fs.unlinkSync(paths.pidFile);
        }
      }
    } catch {
      // ignore
    }

    server.closeIdleConnections?.();
    server.closeAllConnections?.();
    server.close(() => {
      closeDb();
      process.exit(0);
    });

    setTimeout(() => {
      closeDb();
      process.exit(0);
    }, 1000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  server.listen(port, HOST);
}

startServer();
