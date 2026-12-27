import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { execute, queryAll, queryOne, withTransaction } from '../db.js';
import { logActivity } from '../utils/activity.js';
import {
  buildFolderLookup,
  mapNote,
  parseTagsJson,
  type FolderRow,
  type NoteRow,
} from '../utils/mappers.js';

export const notesRouter = Router();

function normalizeTags(raw: unknown): { ok: true; value: string[] } | { ok: false; error: string } {
  if (raw === undefined) {
    return { ok: true, value: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'Tags must be an array of strings' };
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      return { ok: false, error: 'Each tag must be a string' };
    }
    const trimmed = item.trim().slice(0, 50);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return { ok: true, value: out };
}

notesRouter.get('/', (req: Request, res: Response) => {
  const { folderId, search, category, tag, pinnedOnly } = req.query;
  const conditions: string[] = [];
  const params: string[] = [];

  if (typeof folderId === 'string' && folderId.length > 0 && folderId !== 'all') {
    if (folderId === 'root' || folderId === 'null') {
      conditions.push('folder_id IS NULL');
    } else {
      conditions.push('folder_id = ?');
      params.push(folderId);
    }
  }

  if (typeof category === 'string' && category.trim().length > 0 && category !== 'All') {
    conditions.push('category = ?');
    params.push(category.trim());
  }

  if (typeof tag === 'string' && tag.trim().length > 0) {
    conditions.push(
      `EXISTS (SELECT 1 FROM json_each(notes.tags_json) WHERE LOWER(value) = LOWER(?))`
    );
    params.push(tag.trim());
  }

  if (pinnedOnly === 'true' || pinnedOnly === '1') {
    conditions.push('is_pinned = 1');
  }

  if (typeof search === 'string' && search.trim().length > 0) {
    const pattern = `%${search.trim()}%`;
    conditions.push(
      `(LOWER(title) LIKE LOWER(?) OR LOWER(description) LIKE LOWER(?) OR LOWER(content_md) LIKE LOWER(?))`
    );
    params.push(pattern, pattern, pattern);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = queryAll<NoteRow>(
    `SELECT * FROM notes ${whereClause} ORDER BY is_pinned DESC, updated_at DESC, created_at DESC`,
    ...params
  );

  const folderMap = buildFolderLookup();
  res.json({ notes: rows.map((r) => mapNote(r, folderMap)) });
});

notesRouter.get('/:id', (req: Request, res: Response) => {
  const row = queryOne<NoteRow>(`SELECT * FROM notes WHERE id = ?`, String(req.params.id));
  if (!row) {
    res.status(404).json({ error: 'Note not found' });
    return;
  }
  const folderMap = buildFolderLookup();
  res.json({ note: mapNote(row, folderMap) });
});

notesRouter.post('/', (req: Request, res: Response) => {
  const rawTitle = req.body?.title;
  if (typeof rawTitle !== 'string' || rawTitle.trim().length === 0 || rawTitle.trim().length > 200) {
    res.status(400).json({ error: 'Note title must be between 1 and 200 characters' });
    return;
  }
  const title = rawTitle.trim();

  const description = typeof req.body?.description === 'string' ? req.body.description : '';
  const contentMd = typeof req.body?.contentMd === 'string' ? req.body.contentMd : '';
  const category =
    typeof req.body?.category === 'string' && req.body.category.trim().length > 0
      ? req.body.category.trim().slice(0, 80)
      : 'General';

  const tagsCheck = normalizeTags(req.body?.tags);
  if (!tagsCheck.ok) {
    res.status(400).json({ error: tagsCheck.error });
    return;
  }

  const rawFolderId = req.body?.folderId;
  const folderId =
    typeof rawFolderId === 'string' && rawFolderId.trim().length > 0 && rawFolderId !== 'root'
      ? rawFolderId.trim()
      : null;

  if (folderId) {
    const folder = queryOne<FolderRow>(`SELECT * FROM folders WHERE id = ?`, folderId);
    if (!folder) {
      res.status(404).json({ error: 'Target notes folder not found' });
      return;
    }
    if (folder.scope !== 'notes') {
      res.status(400).json({ error: 'Target folder must belong to notes scope' });
      return;
    }
  }

  const isPinned =
    req.body?.isPinned === true || req.body?.isPinned === 'true' || req.body?.isPinned === 1
      ? 1
      : 0;

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  withTransaction(() => {
    execute(
      `INSERT INTO notes (
         id, folder_id, title, description, content_md, category, tags_json, is_pinned, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      folderId,
      title,
      description,
      contentMd,
      category,
      JSON.stringify(tagsCheck.value),
      isPinned,
      now,
      now
    );
    logActivity('NOTE_CREATE', 'note', id, title, `Category: ${category}`);
  });

  const created = queryOne<NoteRow>(`SELECT * FROM notes WHERE id = ?`, id)!;
  res.status(201).json({ note: mapNote(created, buildFolderLookup()) });
});

notesRouter.patch('/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<NoteRow>(`SELECT * FROM notes WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'Note not found' });
    return;
  }

  let nextTitle = existing.title;
  if (req.body?.title !== undefined) {
    if (
      typeof req.body.title !== 'string' ||
      req.body.title.trim().length === 0 ||
      req.body.title.trim().length > 200
    ) {
      res.status(400).json({ error: 'Note title must be between 1 and 200 characters' });
      return;
    }
    nextTitle = req.body.title.trim();
  }

  const nextDescription =
    req.body?.description !== undefined
      ? typeof req.body.description === 'string'
        ? req.body.description
        : existing.description
      : existing.description;

  const nextContentMd =
    req.body?.contentMd !== undefined
      ? typeof req.body.contentMd === 'string'
        ? req.body.contentMd
        : existing.content_md
      : existing.content_md;

  let nextCategory = existing.category;
  if (req.body?.category !== undefined) {
    nextCategory =
      typeof req.body.category === 'string' && req.body.category.trim().length > 0
        ? req.body.category.trim().slice(0, 80)
        : 'General';
  }

  let nextTags = parseTagsJson(existing.tags_json);
  if (req.body?.tags !== undefined) {
    const tagsCheck = normalizeTags(req.body.tags);
    if (!tagsCheck.ok) {
      res.status(400).json({ error: tagsCheck.error });
      return;
    }
    nextTags = tagsCheck.value;
  }

  let nextFolderId = existing.folder_id;
  if (req.body?.folderId !== undefined) {
    const raw = req.body.folderId;
    nextFolderId =
      typeof raw === 'string' && raw.trim().length > 0 && raw !== 'root' ? raw.trim() : null;
    if (nextFolderId) {
      const folder = queryOne<FolderRow>(`SELECT * FROM folders WHERE id = ?`, nextFolderId);
      if (!folder) {
        res.status(404).json({ error: 'Target notes folder not found' });
        return;
      }
      if (folder.scope !== 'notes') {
        res.status(400).json({ error: 'Target folder must belong to notes scope' });
        return;
      }
    }
  }

  let nextPinned = existing.is_pinned;
  if (req.body?.isPinned !== undefined) {
    nextPinned =
      req.body.isPinned === true || req.body.isPinned === 'true' || req.body.isPinned === 1
        ? 1
        : 0;
  }

  const now = new Date().toISOString();
  withTransaction(() => {
    execute(
      `UPDATE notes
       SET folder_id = ?, title = ?, description = ?, content_md = ?, category = ?, tags_json = ?, is_pinned = ?, updated_at = ?
       WHERE id = ?`,
      nextFolderId,
      nextTitle,
      nextDescription,
      nextContentMd,
      nextCategory,
      JSON.stringify(nextTags),
      nextPinned,
      now,
      id
    );
    logActivity('NOTE_UPDATE', 'note', id, nextTitle, 'Updated note');
  });

  const updated = queryOne<NoteRow>(`SELECT * FROM notes WHERE id = ?`, id)!;
  res.json({ note: mapNote(updated, buildFolderLookup()) });
});

notesRouter.delete('/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<NoteRow>(`SELECT * FROM notes WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'Note not found' });
    return;
  }

  withTransaction(() => {
    execute(`DELETE FROM notes WHERE id = ?`, id);
    logActivity('NOTE_DELETE', 'note', id, existing.title, 'Deleted note');
  });

  res.json({ ok: true });
});
