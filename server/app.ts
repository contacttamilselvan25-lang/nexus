import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { APP_NAME, APP_VERSION, CLIENT_DIST_DIR } from './config.js';
import { localhostGuard, requireApiAuth } from './middleware/auth.js';
import { activityRouter } from './routes/activity.js';
import { authRouter } from './routes/auth.js';
import { backupRouter } from './routes/backup.js';
import { filesRouter } from './routes/files.js';
import { foldersRouter } from './routes/folders.js';
import { notesRouter } from './routes/notes.js';
import { overviewRouter } from './routes/overview.js';
import { projectsRouter } from './routes/projects.js';
import { searchRouter } from './routes/search.js';
import { settingsRouter } from './routes/settings.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(localhostGuard);
  app.use(express.json({ limit: '5mb' }));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request body' });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      app: APP_NAME,
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', requireApiAuth);

  app.use('/api/auth', authRouter);
  app.use('/api/overview', overviewRouter);
  app.use('/api/folders', foldersRouter);
  app.use('/api/files', filesRouter);
  app.use('/api/notes', notesRouter);
  app.use('/api/projects', projectsRouter);
  app.use('/api/activity', activityRouter);
  app.use('/api/search', searchRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/backup', backupRouter);

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  const clientIndex = path.join(CLIENT_DIST_DIR, 'index.html');
  if (fs.existsSync(clientIndex)) {
    app.use(express.static(CLIENT_DIST_DIR));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(clientIndex);
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      err && typeof err === 'object' && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 500;
    const message =
      err instanceof Error && err.message ? err.message : 'Internal server error';
    if (status >= 500) {
      console.error('[NEXUS] Unhandled error:', err);
    }
    if (!res.headersSent) {
      res.status(status).json({ error: message });
    }
  });

  return app;
}
