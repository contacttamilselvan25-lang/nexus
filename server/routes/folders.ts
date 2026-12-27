import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router, type Request, type Response } from 'express';
import { FOLDER_SCOPES, KNOWLEDGE_CATEGORIES } from '../config.js';
import { execute, isSqliteUniqueError, queryAll, queryOne, withTransaction } from '../db.js';
import { resolveSafeStoragePath } from '../security.js';
import { logActivity } from '../utils/activity.js';
import { mapFolder, type FolderRow } from '../utils/mappers.js';

export const foldersRouter = Router();

function isValidScope(scope: unknown): scope is 'files' | 'notes' | 'knowledge' {
  return typeof scope === 'string' && (FOLDER_SCOPES as readonly string[]).includes(scope);
}

function isValidKnowledgeCategory(category: unknown): category is string {
  return (
    typeof category === 'string' &&
    (KNOWLEDGE_CATEGORIES as readonly string[]).includes(category)
  );
}

function validateFolderName(name: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof name !== 'string') {
    return { ok: false, error: 'Folder name is required' };
  }
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 120) {
    return { ok: false, error: 'Folder name must be between 1 and 120 characters' };
  }
  if (/[\x00-\x1f\x7f\\/]/.test(trimmed) || trimmed === '.' || trimmed === '..') {
    return { ok: false, error: 'Folder name contains invalid characters' };
  }
  return { ok: true, value: trimmed };
}

foldersRouter.get('/', (req: Request, res: Response) => {
  const { scope, category, parentId } = req.query;
  const conditions: string[] = [];
  const params: (string | null)[] = [];

  if (typeof scope === 'string' && scope.length > 0) {
    if (!isValidScope(scope)) {
      res.status(400).json({ error: 'Invalid folder scope' });
      return;
    }
    conditions.push('scope = ?');
    params.push(scope);
  }

  if (typeof category === 'string' && category.length > 0) {
    conditions.push('category = ?');
    params.push(category);
  }

  if (typeof parentId === 'string' && parentId.length > 0) {
    if (parentId === 'root' || parentId === 'null') {
      conditions.push('parent_id IS NULL');
    } else {
      conditions.push('parent_id = ?');
      params.push(parentId);
    }
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = queryAll<FolderRow>(
    `SELECT * FROM folders ${whereClause} ORDER BY LOWER(name) ASC, created_at ASC`,
    ...params
  );

  res.json({ folders: rows.map(mapFolder) });
});

foldersRouter.post('/', (req: Request, res: Response) => {
  const nameCheck = validateFolderName(req.body?.name);
  if (!nameCheck.ok) {
    res.status(400).json({ error: nameCheck.error });
    return;
  }

  const scope = req.body?.scope;
  if (!isValidScope(scope)) {
    res.status(400).json({ error: 'Folder scope must be files, notes, or knowledge' });
    return;
  }

  const rawParentId = req.body?.parentId;
  const parentId =
    typeof rawParentId === 'string' && rawParentId.trim().length > 0 ? rawParentId.trim() : null;

  let category: string | null = null;
  if (scope === 'knowledge') {
    if (!isValidKnowledgeCategory(req.body?.category)) {
      res.status(400).json({ error: 'Valid Knowledge Centre category is required' });
      return;
    }
    category = req.body.category;
  } else if (req.body?.category !== undefined && req.body?.category !== null && req.body?.category !== '') {
    res.status(400).json({ error: 'Category is only supported for knowledge folders' });
    return;
  }

  if (parentId) {
    const parent = queryOne<FolderRow>(`SELECT * FROM folders WHERE id = ?`, parentId);
    if (!parent) {
      res.status(404).json({ error: 'Parent folder not found' });
      return;
    }
    if (parent.scope !== scope) {
      res.status(400).json({ error: 'Parent folder scope mismatch' });
      return;
    }
    if (scope === 'knowledge' && parent.category !== category) {
      res.status(400).json({ error: 'Parent folder category mismatch' });
      return;
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    execute(
      `INSERT INTO folders (id, parent_id, name, scope, category, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      parentId,
      nameCheck.value,
      scope,
      category,
      now,
      now
    );
  } catch (err) {
    if (isSqliteUniqueError(err)) {
      res.status(409).json({ error: 'A folder with this name already exists in this location' });
      return;
    }
    throw err;
  }

  const created = queryOne<FolderRow>(`SELECT * FROM folders WHERE id = ?`, id)!;
  logActivity('FOLDER_CREATE', 'folder', id, created.name, `Scope: ${scope}`);
  res.status(201).json({ folder: mapFolder(created) });
});

foldersRouter.patch('/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<FolderRow>(`SELECT * FROM folders WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'Folder not found' });
    return;
  }

  let nextName = existing.name;
  if (req.body?.name !== undefined) {
    const nameCheck = validateFolderName(req.body.name);
    if (!nameCheck.ok) {
      res.status(400).json({ error: nameCheck.error });
      return;
    }
    nextName = nameCheck.value;
  }

  let nextCategory = existing.category;
  if (req.body?.category !== undefined) {
    if (existing.scope === 'knowledge') {
      if (!isValidKnowledgeCategory(req.body.category)) {
        res.status(400).json({ error: 'Valid Knowledge Centre category is required' });
        return;
      }
      nextCategory = req.body.category;
    } else if (req.body.category !== null && req.body.category !== '') {
      res.status(400).json({ error: 'Category is only supported for knowledge folders' });
      return;
    } else {
      nextCategory = null;
    }
  }

  let nextParentId = existing.parent_id;
  if (req.body?.parentId !== undefined) {
    const rawParent = req.body.parentId;
    nextParentId =
      typeof rawParent === 'string' && rawParent.trim().length > 0 ? rawParent.trim() : null;
  }

  if (nextParentId === id) {
    res.status(400).json({ error: 'Folder cannot be its own parent' });
    return;
  }

  if (nextParentId) {
    const parent = queryOne<FolderRow>(`SELECT * FROM folders WHERE id = ?`, nextParentId);
    if (!parent) {
      res.status(404).json({ error: 'Target parent folder not found' });
      return;
    }
    if (parent.scope !== existing.scope) {
      res.status(400).json({ error: 'Cannot move folder across different scopes' });
      return;
    }
    if (existing.scope === 'knowledge' && parent.category !== nextCategory) {
      res.status(400).json({ error: 'Cannot move folder into a different Knowledge Centre category' });
      return;
    }

    // Cycle check: walk ancestors from nextParentId up to root
    const visited = new Set<string>([id]);
    let cursor: string | null = nextParentId;
    while (cursor) {
      if (visited.has(cursor)) {
        res.status(400).json({ error: 'Cannot move a folder into its own descendant' });
        return;
      }
      visited.add(cursor);
      const anc: { parent_id: string | null } | undefined = queryOne<{ parent_id: string | null }>(
        `SELECT parent_id FROM folders WHERE id = ?`,
        cursor
      );
      cursor = anc?.parent_id ?? null;
    }
  }

  const now = new Date().toISOString();

  try {
    withTransaction(() => {
      execute(
        `UPDATE folders SET name = ?, parent_id = ?, category = ?, updated_at = ? WHERE id = ?`,
        nextName,
        nextParentId,
        nextCategory,
        now,
        id
      );

      if (existing.scope === 'knowledge' && nextCategory !== existing.category) {
        const descendants = queryAll<{ id: string }>(
          `WITH RECURSIVE subtree(id) AS (
             SELECT id FROM folders WHERE id = ?
             UNION ALL
             SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id
           )
           SELECT id FROM subtree`,
          id
        );
        const ids = descendants.map((d) => d.id);
        if (ids.length > 0) {
          const placeholders = ids.map(() => '?').join(', ');
          execute(
            `UPDATE folders SET category = ?, updated_at = ? WHERE id IN (${placeholders})`,
            nextCategory,
            now,
            ...ids
          );
          execute(
            `UPDATE files SET category = ?, updated_at = ? WHERE folder_id IN (${placeholders})`,
            nextCategory,
            now,
            ...ids
          );
        }
      }
    });
  } catch (err) {
    if (isSqliteUniqueError(err)) {
      res.status(409).json({ error: 'A folder with this name already exists in this location' });
      return;
    }
    throw err;
  }

  const updated = queryOne<FolderRow>(`SELECT * FROM folders WHERE id = ?`, id)!;
  logActivity('FOLDER_UPDATE', 'folder', id, updated.name, `Updated folder`);
  res.json({ folder: mapFolder(updated) });
});

foldersRouter.delete('/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<FolderRow>(`SELECT * FROM folders WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'Folder not found' });
    return;
  }

  const subtreeRows = queryAll<{ id: string }>(
    `WITH RECURSIVE subtree(id) AS (
       SELECT id FROM folders WHERE id = ?
       UNION ALL
       SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id
     )
     SELECT id FROM subtree`,
    id
  );
  const deletedFolderIds = subtreeRows.map((r) => r.id);

  let filesToDelete: Array<{ id: string; disk_rel_path: string }> = [];
  if (existing.scope !== 'notes' && deletedFolderIds.length > 0) {
    const placeholders = deletedFolderIds.map(() => '?').join(', ');
    filesToDelete = queryAll<{ id: string; disk_rel_path: string }>(
      `SELECT id, disk_rel_path FROM files WHERE folder_id IN (${placeholders})`,
      ...deletedFolderIds
    );
  }

  withTransaction(() => {
    execute(`DELETE FROM folders WHERE id = ?`, id);
    logActivity(
      'FOLDER_DELETE',
      'folder',
      id,
      existing.name,
      existing.scope === 'notes'
        ? `Deleted notes folder (${deletedFolderIds.length} folder(s), notes unfiled)`
        : `Deleted ${deletedFolderIds.length} folder(s) and ${filesToDelete.length} file(s)`
    );
  });

  for (const f of filesToDelete) {
    try {
      const resolved = resolveSafeStoragePath(f.disk_rel_path);
      if (fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    } catch {
      // ignore individual unlink failures after DB commit
    }
  }

  res.json({
    ok: true,
    deletedFolderIds,
    deletedFileCount: filesToDelete.length,
  });
});
