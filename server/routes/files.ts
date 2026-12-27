import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  ALLOWED_FILE_TYPES,
  KNOWLEDGE_CATEGORIES,
  MAX_FILES_PER_UPLOAD,
  ensureDataDirs,
  getMaxFileSizeBytes,
} from '../config.js';
import { execute, queryAll, queryOne, withTransaction } from '../db.js';
import {
  decodeUploadFilename,
  encodeContentDisposition,
  extractExtUpper,
  resolveSafeStoragePath,
  sanitizeFilename,
  validateStagedFile,
} from '../security.js';
import { logActivity } from '../utils/activity.js';
import { buildFolderLookup, mapFile, type FileRow, type FolderRow } from '../utils/mappers.js';

export const filesRouter = Router();

function cleanupTempFiles(files: Express.Multer.File[] | undefined): void {
  if (!files) return;
  for (const f of files) {
    if (f.path && fs.existsSync(f.path)) {
      try {
        fs.unlinkSync(f.path);
      } catch {
        // ignore cleanup error
      }
    }
  }
}

function moveFileSafe(srcPath: string, destPath: string): void {
  try {
    fs.renameSync(srcPath, destPath);
  } catch {
    fs.copyFileSync(srcPath, destPath);
    fs.unlinkSync(srcPath);
  }
}

function isValidKnowledgeCategory(cat: unknown): cat is string {
  return typeof cat === 'string' && (KNOWLEDGE_CATEGORIES as readonly string[]).includes(cat);
}

function uploadMiddleware(req: Request, res: Response, next: NextFunction): void {
  const { tmpDir } = ensureDataDirs();
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, tmpDir),
    filename: (_req, _file, cb) => cb(null, `upload-${crypto.randomUUID()}.tmp`),
  });
  const uploader = multer({
    storage,
    limits: {
      fileSize: getMaxFileSizeBytes(),
      files: MAX_FILES_PER_UPLOAD,
    },
  }).array('files', MAX_FILES_PER_UPLOAD);

  uploader(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    cleanupTempFiles(req.files as Express.Multer.File[] | undefined);
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'File exceeds maximum allowed upload size' });
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        res.status(400).json({ error: `Maximum ${MAX_FILES_PER_UPLOAD} files allowed per upload` });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(400).json({ error: 'Invalid upload payload' });
  });
}

filesRouter.get('/', (req: Request, res: Response) => {
  const { folderId, search, ext, category, scope, sort, order } = req.query;
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (typeof scope === 'string' && scope.length > 0 && scope !== 'all') {
    if (scope === 'files') {
      conditions.push('is_knowledge_item = 0');
    } else if (scope === 'knowledge') {
      conditions.push('is_knowledge_item = 1');
    } else {
      res.status(400).json({ error: 'Invalid scope parameter' });
      return;
    }
  }

  const hasSearch = typeof search === 'string' && search.trim().length > 0;
  const hasExt = typeof ext === 'string' && ext.trim().length > 0 && ext.trim().toUpperCase() !== 'ALL';

  if (typeof folderId === 'string' && folderId.length > 0) {
    if (folderId === 'all') {
      // recursive across all folders
    } else if (folderId === 'root' || folderId === 'null') {
      conditions.push('folder_id IS NULL');
    } else {
      conditions.push('folder_id = ?');
      params.push(folderId);
    }
  } else if (!hasSearch && !hasExt) {
    conditions.push('folder_id IS NULL');
  }

  if (hasExt) {
    conditions.push('UPPER(ext) = UPPER(?)');
    params.push((ext as string).trim());
  }

  if (typeof category === 'string' && category.trim().length > 0) {
    conditions.push('category = ?');
    params.push(category.trim());
  }

  if (hasSearch) {
    conditions.push('LOWER(original_name) LIKE LOWER(?)');
    params.push(`%${(search as string).trim()}%`);
  }

  let sortCol = 'created_at';
  if (sort === 'size') {
    sortCol = 'size_bytes';
  } else if (sort === 'name') {
    sortCol = 'LOWER(original_name)';
  }
  const sortDir = order === 'asc' ? 'ASC' : 'DESC';

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = queryAll<FileRow>(
    `SELECT * FROM files ${whereClause} ORDER BY ${sortCol} ${sortDir}, created_at DESC`,
    ...params
  );

  const folderMap = buildFolderLookup();
  const files = rows.map((row) => mapFile(row, folderMap));
  const totalBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);

  res.json({ files, totalBytes });
});

filesRouter.post('/upload', uploadMiddleware, async (req: Request, res: Response) => {
  const uploaded = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (uploaded.length === 0) {
    res.status(400).json({ error: 'At least one file is required' });
    return;
  }

  const rawKnowledge = req.body?.isKnowledgeItem;
  const isKnowledgeItem =
    rawKnowledge === true || rawKnowledge === 'true' || rawKnowledge === '1';

  const rawFolderId = req.body?.folderId;
  const folderId =
    typeof rawFolderId === 'string' && rawFolderId.trim().length > 0 && rawFolderId !== 'root'
      ? rawFolderId.trim()
      : null;

  let category: string | null =
    typeof req.body?.category === 'string' && req.body.category.trim().length > 0
      ? req.body.category.trim()
      : null;

  if (folderId) {
    const folder = queryOne<FolderRow>(`SELECT * FROM folders WHERE id = ?`, folderId);
    if (!folder) {
      cleanupTempFiles(uploaded);
      res.status(404).json({ error: 'Target folder not found' });
      return;
    }
    const expectedScope = isKnowledgeItem ? 'knowledge' : 'files';
    if (folder.scope !== expectedScope) {
      cleanupTempFiles(uploaded);
      res.status(400).json({ error: 'Target folder scope mismatch' });
      return;
    }
    if (isKnowledgeItem) {
      if (category && folder.category !== category) {
        cleanupTempFiles(uploaded);
        res.status(400).json({ error: 'Target folder category mismatch' });
        return;
      }
      category = folder.category;
    }
  }

  if (isKnowledgeItem) {
    if (!isValidKnowledgeCategory(category)) {
      cleanupTempFiles(uploaded);
      res.status(400).json({ error: 'Valid Knowledge Centre category is required' });
      return;
    }
  } else if (category !== null && !isValidKnowledgeCategory(category)) {
    cleanupTempFiles(uploaded);
    res.status(400).json({ error: 'Invalid category' });
    return;
  }

  interface PreparedUpload {
    file: Express.Multer.File;
    id: string;
    originalName: string;
    storedName: string;
    diskRelPath: string;
    extUpper: string;
    mimeType: string;
  }

  const prepared: PreparedUpload[] = [];
  for (const file of uploaded) {
    const decodedName = decodeUploadFilename(file.originalname);
    const extUpper = extractExtUpper(decodedName);
    if (!extUpper || !ALLOWED_FILE_TYPES[extUpper]) {
      cleanupTempFiles(uploaded);
      res.status(400).json({
        error: `Unsupported file type for "${decodedName || 'upload'}"`,
      });
      return;
    }

    const spec = ALLOWED_FILE_TYPES[extUpper];
    const check = await validateStagedFile(extUpper, file.path, file.size);
    if (!check.ok) {
      cleanupTempFiles(uploaded);
      res.status(400).json({ error: `${decodedName}: ${check.error}` });
      return;
    }

    const id = crypto.randomUUID();
    const extLower = extUpper.toLowerCase();
    const storedName = `${id}.${extLower}`;
    const diskRelPath = `files/${storedName}`;
    const safeOriginalName = sanitizeFilename(decodedName, extLower);

    prepared.push({
      file,
      id,
      originalName: safeOriginalName,
      storedName,
      diskRelPath,
      extUpper,
      mimeType: spec.mimeType,
    });
  }

  ensureDataDirs();
  const movedPaths: string[] = [];

  try {
    for (const item of prepared) {
      const destPath = resolveSafeStoragePath(item.diskRelPath);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      moveFileSafe(item.file.path, destPath);
      movedPaths.push(destPath);
    }

    const now = new Date().toISOString();
    withTransaction(() => {
      for (const item of prepared) {
        execute(
          `INSERT INTO files (
             id, folder_id, original_name, stored_name, disk_rel_path, ext, mime_type,
             size_bytes, category, is_knowledge_item, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          item.id,
          folderId,
          item.originalName,
          item.storedName,
          item.diskRelPath,
          item.extUpper,
          item.mimeType,
          item.file.size,
          category,
          isKnowledgeItem ? 1 : 0,
          now,
          now
        );
        logActivity(
          'FILE_UPLOAD',
          'file',
          item.id,
          item.originalName,
          isKnowledgeItem && category ? `Knowledge Centre (${category})` : 'My Files'
        );
      }
    });
  } catch (err) {
    cleanupTempFiles(uploaded);
    for (const p of movedPaths) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore rollback cleanup failure
      }
    }
    throw err;
  }

  const folderMap = buildFolderLookup();
  const createdRows = prepared
    .map((p) => queryOne<FileRow>(`SELECT * FROM files WHERE id = ?`, p.id))
    .filter((r): r is FileRow => Boolean(r));

  res.status(201).json({ files: createdRows.map((r) => mapFile(r, folderMap)) });
});

filesRouter.patch('/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<FileRow>(`SELECT * FROM files WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  let nextName = existing.original_name;
  if (req.body?.name !== undefined) {
    if (typeof req.body.name !== 'string' || req.body.name.trim().length === 0) {
      res.status(400).json({ error: 'File name must be a non-empty string' });
      return;
    }
    const sanitized = sanitizeFilename(req.body.name);
    if (!sanitized || sanitized === 'unnamed') {
      res.status(400).json({ error: 'Invalid file name' });
      return;
    }
    const candidateExt = extractExtUpper(sanitized);
    if (!candidateExt) {
      nextName = `${sanitized}.${existing.ext.toLowerCase()}`;
    } else if (candidateExt !== existing.ext) {
      res.status(400).json({ error: 'Cannot change file extension during rename' });
      return;
    } else {
      const base = path.basename(sanitized, path.extname(sanitized));
      if (!base.trim()) {
        res.status(400).json({ error: 'File name cannot be empty' });
        return;
      }
      nextName = sanitized;
    }
  }

  let nextIsKnowledge = existing.is_knowledge_item === 1;
  if (req.body?.isKnowledgeItem !== undefined) {
    const v = req.body.isKnowledgeItem;
    nextIsKnowledge = v === true || v === 'true' || v === 1 || v === '1';
  }

  let nextFolderId = existing.folder_id;
  if (req.body?.folderId !== undefined) {
    const raw = req.body.folderId;
    nextFolderId =
      typeof raw === 'string' && raw.trim().length > 0 && raw !== 'root' ? raw.trim() : null;
  }

  let nextCategory = existing.category;
  if (req.body?.category !== undefined) {
    const raw = req.body.category;
    nextCategory = typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null;
  } else if (!nextIsKnowledge && existing.is_knowledge_item === 1) {
    nextCategory = null;
  }

  if (nextFolderId) {
    const folder = queryOne<FolderRow>(`SELECT * FROM folders WHERE id = ?`, nextFolderId);
    if (!folder) {
      res.status(404).json({ error: 'Target folder not found' });
      return;
    }
    const expectedScope = nextIsKnowledge ? 'knowledge' : 'files';
    if (folder.scope !== expectedScope) {
      res.status(400).json({ error: 'Target folder scope mismatch' });
      return;
    }
    if (nextIsKnowledge) {
      if (req.body?.category !== undefined && nextCategory && folder.category !== nextCategory) {
        res.status(400).json({ error: 'Target folder category mismatch' });
        return;
      }
      nextCategory = folder.category;
    }
  }

  if (nextIsKnowledge) {
    if (!isValidKnowledgeCategory(nextCategory)) {
      res.status(400).json({ error: 'Valid Knowledge Centre category is required' });
      return;
    }
  } else if (nextCategory !== null && !isValidKnowledgeCategory(nextCategory)) {
    res.status(400).json({ error: 'Invalid category' });
    return;
  }

  const now = new Date().toISOString();
  withTransaction(() => {
    execute(
      `UPDATE files
       SET original_name = ?, folder_id = ?, category = ?, is_knowledge_item = ?, updated_at = ?
       WHERE id = ?`,
      nextName,
      nextFolderId,
      nextCategory,
      nextIsKnowledge ? 1 : 0,
      now,
      id
    );
    logActivity('FILE_UPDATE', 'file', id, nextName, 'Updated file metadata');
  });

  const updated = queryOne<FileRow>(`SELECT * FROM files WHERE id = ?`, id)!;
  res.json({ file: mapFile(updated, buildFolderLookup()) });
});

filesRouter.delete('/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<FileRow>(`SELECT * FROM files WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  withTransaction(() => {
    execute(`DELETE FROM files WHERE id = ?`, id);
    logActivity('FILE_DELETE', 'file', id, existing.original_name, 'Deleted file');
  });

  try {
    const absPath = resolveSafeStoragePath(existing.disk_rel_path);
    if (fs.existsSync(absPath)) {
      fs.unlinkSync(absPath);
    }
  } catch {
    // ignore post-commit unlink failure
  }

  res.json({ ok: true });
});

filesRouter.get('/:id/download', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<FileRow>(`SELECT * FROM files WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  const absPath = resolveSafeStoragePath(existing.disk_rel_path);
  if (!fs.existsSync(absPath)) {
    res.status(404).json({ error: 'Stored file missing on disk' });
    return;
  }

  const stat = fs.statSync(absPath);
  res.setHeader('Content-Type', existing.mime_type);
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Content-Disposition', encodeContentDisposition('attachment', existing.original_name));
  res.setHeader('X-Content-Type-Options', 'nosniff');

  fs.createReadStream(absPath).pipe(res);
});

filesRouter.get('/:id/preview', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<FileRow>(`SELECT * FROM files WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  const spec = ALLOWED_FILE_TYPES[existing.ext];
  if (!spec || !spec.previewable) {
    res.status(415).json({ error: `Inline preview is not supported for .${existing.ext} files` });
    return;
  }

  const absPath = resolveSafeStoragePath(existing.disk_rel_path);
  if (!fs.existsSync(absPath)) {
    res.status(404).json({ error: 'Stored file missing on disk' });
    return;
  }

  const stat = fs.statSync(absPath);
  const total = stat.size;

  res.setHeader('Content-Type', existing.mime_type);
  res.setHeader('Content-Disposition', encodeContentDisposition('inline', existing.original_name));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');

  if (existing.ext === 'MP4') {
    res.setHeader('Accept-Ranges', 'bytes');
    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.trim().length > 0) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      if (!match || (!match[1] && !match[2]) || total === 0) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      let start: number;
      let end: number;
      if (!match[1]) {
        const suffixLength = Number(match[2]);
        if (!Number.isInteger(suffixLength) || suffixLength <= 0) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        start = Math.max(0, total - suffixLength);
        end = total - 1;
      } else {
        start = Number(match[1]);
        end = match[2] ? Number(match[2]) : total - 1;
      }

      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        start >= total ||
        end < start
      ) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      end = Math.min(end, total - 1);
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(chunkSize));
      fs.createReadStream(absPath, { start, end }).pipe(res);
      return;
    }
  }

  res.setHeader('Content-Length', String(total));
  fs.createReadStream(absPath).pipe(res);
});
