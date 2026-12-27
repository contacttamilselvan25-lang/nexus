import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import AdmZip from 'adm-zip';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  APP_NAME,
  MAX_BACKUP_ENTRIES,
  MAX_BACKUP_SIZE_BYTES,
  MAX_BACKUP_UNCOMPRESSED_BYTES,
  ensureDataDirs,
} from '../config.js';
import {
  REQUIRED_TABLES,
  backupDatabaseTo,
  closeDb,
  execute,
  normalizeRow,
  queryOne,
  reopenDb,
} from '../db.js';
import type { AuthedRequest } from '../middleware/auth.js';
import {
  buildClearSessionCookie,
  resolveSafeStoragePath,
  validateZipEntryName,
} from '../security.js';
import { logActivity } from '../utils/activity.js';

export const backupRouter = Router();

function safeRmDir(dirPath: string): void {
  try {
    if (fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup failures
  }
}

function safeUnlink(filePath: string | undefined): void {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // ignore
  }
}

function backupUploadMiddleware(req: Request, res: Response, next: NextFunction): void {
  const { tmpDir } = ensureDataDirs();
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, tmpDir),
    filename: (_req, _file, cb) => cb(null, `backup-upload-${crypto.randomUUID()}.zip`),
  });
  const uploader = multer({
    storage,
    limits: {
      fileSize: MAX_BACKUP_SIZE_BYTES,
      files: 1,
    },
  }).single('backup');

  uploader(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    safeUnlink(req.file?.path);
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Backup archive exceeds 500 MB limit' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(400).json({ error: 'Invalid backup upload' });
  });
}

backupRouter.get('/export', async (_req: Request, res: Response) => {
  const { tmpDir } = ensureDataDirs();
  const exportDir = path.join(tmpDir, `export-${crypto.randomUUID()}`);
  fs.mkdirSync(exportDir, { recursive: true });

  const stagedDbPath = path.join(exportDir, 'nexus.db');
  const stagedZipPath = path.join(exportDir, 'nexus-backup.zip');

  try {
    await backupDatabaseTo(stagedDbPath);

    const counts = {
      files: queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM files`)?.c ?? 0,
      folders: queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM folders`)?.c ?? 0,
      notes: queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM notes`)?.c ?? 0,
      projects: queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM projects`)?.c ?? 0,
      tasks: queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM project_tasks`)?.c ?? 0,
    };

    const manifest = {
      app: APP_NAME,
      version: 1,
      createdAt: new Date().toISOString(),
      counts,
    };

    const zip = new AdmZip();
    zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
    zip.addLocalFile(stagedDbPath, '', 'nexus.db');

    const db = new DatabaseSync(stagedDbPath);
    let fileRows: Array<{ disk_rel_path: string }> = [];
    try {
      const rawRows = db.prepare(`SELECT disk_rel_path FROM files`).all();
      fileRows = rawRows
        .map((r) => normalizeRow<{ disk_rel_path: string }>(r))
        .filter((r): r is { disk_rel_path: string } => Boolean(r));
    } finally {
      db.close();
    }

    for (const row of fileRows) {
      const absPath = resolveSafeStoragePath(row.disk_rel_path);
      if (fs.existsSync(absPath)) {
        const relDir = path.posix.dirname(`storage/${row.disk_rel_path.replace(/\\/g, '/')}`);
        zip.addLocalFile(absPath, relDir, path.basename(absPath));
      }
    }

    zip.writeZip(stagedZipPath);
    const stat = fs.statSync(stagedZipPath);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const downloadName = `nexus-backup-${stamp}.zip`;

    logActivity('BACKUP_EXPORT', 'backup', null, downloadName, 'Exported workspace backup');

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const stream = fs.createReadStream(stagedZipPath);
    res.on('close', () => safeRmDir(exportDir));
    stream.on('error', () => {
      safeRmDir(exportDir);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to stream backup archive' });
      }
    });
    stream.pipe(res);
  } catch (err) {
    safeRmDir(exportDir);
    throw err;
  }
});

backupRouter.post('/import', backupUploadMiddleware, async (req: AuthedRequest, res: Response) => {
  const uploadedFile = req.file;
  if (!uploadedFile) {
    res.status(400).json({ error: 'Backup .zip file is required under field "backup"' });
    return;
  }

  const paths = ensureDataDirs();
  const restoreDir = path.join(paths.tmpDir, `restore-${crypto.randomUUID()}`);
  const rollbackDir = path.join(paths.tmpDir, `rollback-${crypto.randomUUID()}`);

  try {
    if (uploadedFile.size < 4 || uploadedFile.size > MAX_BACKUP_SIZE_BYTES) {
      res.status(400).json({ error: 'Invalid backup archive size' });
      return;
    }

    const fd = fs.openSync(uploadedFile.path, 'r');
    const sig = Buffer.alloc(4);
    try {
      fs.readSync(fd, sig, 0, 4, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (sig[0] !== 0x50 || sig[1] !== 0x4b || sig[2] !== 0x03 || sig[3] !== 0x04) {
      res.status(400).json({ error: 'Invalid backup file: expected a .zip archive' });
      return;
    }

    let zip: AdmZip;
    try {
      zip = new AdmZip(uploadedFile.path);
    } catch {
      res.status(400).json({ error: 'Corrupted or unreadable .zip archive' });
      return;
    }

    const entries = zip.getEntries();
    if (entries.length === 0) {
      res.status(400).json({ error: 'Backup archive is empty' });
      return;
    }
    if (entries.length > MAX_BACKUP_ENTRIES) {
      res.status(400).json({ error: 'Backup archive exceeds maximum entry limit' });
      return;
    }

    let totalDeclaredBytes = 0;
    const validatedEntries: Array<{ entry: AdmZip.IZipEntry; normalized: string }> = [];
    for (const entry of entries) {
      const check = validateZipEntryName(entry.entryName);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      totalDeclaredBytes += Math.max(0, entry.header.size || 0);
      if (totalDeclaredBytes > MAX_BACKUP_UNCOMPRESSED_BYTES) {
        res.status(400).json({ error: 'Backup archive uncompressed size exceeds 1 GB safety limit' });
        return;
      }
      validatedEntries.push({ entry, normalized: check.normalized });
    }

    fs.mkdirSync(restoreDir, { recursive: true });
    const restoreRootResolved = path.resolve(restoreDir);
    let actualTotalBytes = 0;

    for (const { entry, normalized } of validatedEntries) {
      const targetPath = path.resolve(restoreRootResolved, normalized);
      if (
        targetPath !== restoreRootResolved &&
        !targetPath.startsWith(restoreRootResolved + path.sep)
      ) {
        res.status(400).json({ error: 'Path traversal detected during archive extraction' });
        return;
      }

      if (entry.isDirectory) {
        fs.mkdirSync(targetPath, { recursive: true });
        continue;
      }

      const data = entry.getData();
      actualTotalBytes += data.length;
      if (actualTotalBytes > MAX_BACKUP_UNCOMPRESSED_BYTES) {
        res.status(400).json({ error: 'Backup archive uncompressed size exceeds 1 GB safety limit' });
        return;
      }
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, data);
    }

    const manifestPath = path.join(restoreDir, 'manifest.json');
    const stagedDbPath = path.join(restoreDir, 'nexus.db');
    const stagedStorageDir = path.join(restoreDir, 'storage');

    if (!fs.existsSync(manifestPath) || !fs.existsSync(stagedDbPath)) {
      res.status(400).json({ error: 'Backup archive is missing manifest.json or nexus.db' });
      return;
    }

    let manifest: { app?: unknown; version?: unknown };
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      res.status(400).json({ error: 'Invalid manifest.json in backup archive' });
      return;
    }
    if (manifest.app !== APP_NAME || manifest.version !== 1) {
      res.status(400).json({ error: 'Incompatible backup manifest app or version' });
      return;
    }

    let stagedPasswordHash = '';
    let counts = { files: 0, folders: 0, notes: 0, projects: 0, tasks: 0 };

    const stagedDb = new DatabaseSync(stagedDbPath);
    try {
      const integrityRow = normalizeRow<{ integrity_check: string }>(
        stagedDb.prepare(`PRAGMA integrity_check`).get()
      );
      if (!integrityRow || integrityRow.integrity_check !== 'ok') {
        res.status(400).json({ error: 'Backup database failed SQLite integrity check' });
        return;
      }

      const tableRows = stagedDb
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
        .all()
        .map((r) => normalizeRow<{ name: string }>(r)?.name)
        .filter((n): n is string => Boolean(n));
      const tableSet = new Set(tableRows);
      for (const reqTable of REQUIRED_TABLES) {
        if (!tableSet.has(reqTable)) {
          res.status(400).json({ error: `Backup database missing required table: ${reqTable}` });
          return;
        }
      }

      const authRow = normalizeRow<{ id: number; password_hash: string }>(
        stagedDb.prepare(`SELECT id, password_hash FROM auth_config WHERE id = 1`).get()
      );
      if (!authRow || !authRow.password_hash) {
        res.status(400).json({ error: 'Backup database missing workspace auth configuration' });
        return;
      }
      stagedPasswordHash = authRow.password_hash;

      const fileRows = stagedDb
        .prepare(`SELECT id, disk_rel_path FROM files`)
        .all()
        .map((r) => normalizeRow<{ id: string; disk_rel_path: string }>(r))
        .filter((r): r is { id: string; disk_rel_path: string } => Boolean(r));

      for (const f of fileRows) {
        const expectedPath = resolveSafeStoragePath(f.disk_rel_path, stagedStorageDir);
        if (!fs.existsSync(expectedPath)) {
          res.status(400).json({
            error: `Backup archive missing referenced storage file: ${f.disk_rel_path}`,
          });
          return;
        }
      }

      counts = {
        files: normalizeRow<{ c: number }>(stagedDb.prepare(`SELECT COUNT(*) AS c FROM files`).get())?.c ?? 0,
        folders: normalizeRow<{ c: number }>(stagedDb.prepare(`SELECT COUNT(*) AS c FROM folders`).get())?.c ?? 0,
        notes: normalizeRow<{ c: number }>(stagedDb.prepare(`SELECT COUNT(*) AS c FROM notes`).get())?.c ?? 0,
        projects: normalizeRow<{ c: number }>(stagedDb.prepare(`SELECT COUNT(*) AS c FROM projects`).get())?.c ?? 0,
        tasks: normalizeRow<{ c: number }>(stagedDb.prepare(`SELECT COUNT(*) AS c FROM project_tasks`).get())?.c ?? 0,
      };
    } finally {
      stagedDb.close();
    }

    const currentAuth = queryOne<{ password_hash: string }>(
      `SELECT password_hash FROM auth_config WHERE id = 1`
    );
    const preRestoreHash = currentAuth?.password_hash ?? '';
    const activeSession = req.session;

    fs.mkdirSync(rollbackDir, { recursive: true });
    await backupDatabaseTo(path.join(rollbackDir, 'nexus.db'));
    if (fs.existsSync(paths.storageRoot)) {
      fs.cpSync(paths.storageRoot, path.join(rollbackDir, 'storage'), { recursive: true });
    }

    closeDb();

    try {
      safeUnlink(`${paths.dbPath}-wal`);
      safeUnlink(`${paths.dbPath}-shm`);
      safeUnlink(paths.dbPath);
      fs.copyFileSync(stagedDbPath, paths.dbPath);

      safeRmDir(paths.storageRoot);
      fs.mkdirSync(paths.filesStorageDir, { recursive: true });
      if (fs.existsSync(stagedStorageDir)) {
        fs.cpSync(stagedStorageDir, paths.storageRoot, { recursive: true });
      }
      fs.mkdirSync(paths.filesStorageDir, { recursive: true });

      reopenDb();
    } catch (swapErr) {
      closeDb();
      try {
        safeUnlink(`${paths.dbPath}-wal`);
        safeUnlink(`${paths.dbPath}-shm`);
        safeUnlink(paths.dbPath);
        if (fs.existsSync(path.join(rollbackDir, 'nexus.db'))) {
          fs.copyFileSync(path.join(rollbackDir, 'nexus.db'), paths.dbPath);
        }
        safeRmDir(paths.storageRoot);
        fs.mkdirSync(paths.filesStorageDir, { recursive: true });
        if (fs.existsSync(path.join(rollbackDir, 'storage'))) {
          fs.cpSync(path.join(rollbackDir, 'storage'), paths.storageRoot, { recursive: true });
        }
        reopenDb();
      } catch {
        // best-effort rollback
      }
      throw swapErr;
    }

    const requiresRelogin = stagedPasswordHash !== preRestoreHash;
    if (requiresRelogin) {
      execute(`DELETE FROM sessions`);
      res.setHeader('Set-Cookie', buildClearSessionCookie());
    } else if (activeSession) {
      const stillPresent = queryOne<{ id: string }>(
        `SELECT id FROM sessions WHERE id = ?`,
        activeSession.id
      );
      if (!stillPresent) {
        const nowIso = new Date().toISOString();
        execute(
          `INSERT INTO sessions (id, token_hash, created_at, expires_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?)`,
          activeSession.id,
          activeSession.tokenHash,
          nowIso,
          activeSession.expiresAt,
          nowIso
        );
      }
    }

    logActivity(
      'BACKUP_IMPORT',
      'backup',
      null,
      uploadedFile.originalname || 'backup.zip',
      `Restored ${counts.files} files, ${counts.notes} notes, ${counts.projects} projects`
    );

    res.json({
      ok: true,
      requiresRelogin,
      counts,
    });
  } finally {
    safeUnlink(uploadedFile.path);
    safeRmDir(restoreDir);
    safeRmDir(rollbackDir);
  }
});
