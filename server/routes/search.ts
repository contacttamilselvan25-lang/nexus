import { Router, type Request, type Response } from 'express';
import { queryAll } from '../db.js';
import {
  buildFolderLookup,
  computeFolderLocation,
  type FileRow,
  type FolderRow,
  type NoteRow,
  type ProjectRow,
} from '../utils/mappers.js';

export const searchRouter = Router();

export interface SearchHit {
  view: 'files' | 'knowledge' | 'notes' | 'projects';
  id: string;
  title: string;
  subtitle: string;
  scope?: string;
  category?: string | null;
  folderId?: string | null;
  projectId?: string;
  isKnowledgeItem?: boolean;
}

searchRouter.get('/', (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) {
    res.json({
      query: '',
      results: {
        files: [],
        folders: [],
        notes: [],
        projects: [],
        tasks: [],
      },
    });
    return;
  }

  const pattern = `%${q}%`;
  const folderMap = buildFolderLookup();

  const fileRows = queryAll<FileRow>(
    `SELECT * FROM files
     WHERE LOWER(original_name) LIKE LOWER(?) OR LOWER(COALESCE(category, '')) LIKE LOWER(?)
     ORDER BY updated_at DESC LIMIT 25`,
    pattern,
    pattern
  );

  const files: SearchHit[] = fileRows.map((row) => {
    const isKnowledge = row.is_knowledge_item === 1;
    const { folderPath } = computeFolderLocation(
      row.folder_id ?? null,
      folderMap,
      isKnowledge,
      row.category ?? null
    );
    return {
      view: isKnowledge ? 'knowledge' : 'files',
      id: row.id,
      title: row.original_name,
      subtitle: `${row.ext} • ${folderPath}`,
      scope: isKnowledge ? 'knowledge' : 'files',
      category: row.category ?? null,
      folderId: row.folder_id ?? null,
      isKnowledgeItem: isKnowledge,
    };
  });

  const folderRows = queryAll<FolderRow>(
    `SELECT * FROM folders
     WHERE LOWER(name) LIKE LOWER(?) OR LOWER(COALESCE(category, '')) LIKE LOWER(?)
     ORDER BY LOWER(name) ASC LIMIT 25`,
    pattern,
    pattern
  );

  const folders: SearchHit[] = folderRows.map((row) => ({
    view: row.scope === 'knowledge' ? 'knowledge' : row.scope === 'notes' ? 'notes' : 'files',
    id: row.id,
    title: row.name,
    subtitle: `Folder • ${row.scope}${row.category ? ` / ${row.category}` : ''}`,
    scope: row.scope,
    category: row.category ?? null,
    folderId: row.id,
  }));

  const noteRows = queryAll<NoteRow>(
    `SELECT * FROM notes
     WHERE LOWER(title) LIKE LOWER(?)
        OR LOWER(description) LIKE LOWER(?)
        OR LOWER(content_md) LIKE LOWER(?)
        OR LOWER(tags_json) LIKE LOWER(?)
     ORDER BY is_pinned DESC, updated_at DESC LIMIT 25`,
    pattern,
    pattern,
    pattern,
    pattern
  );

  const notes: SearchHit[] = noteRows.map((row) => ({
    view: 'notes',
    id: row.id,
    title: row.title,
    subtitle: `${row.category}${row.description ? ` — ${row.description.slice(0, 60)}` : ''}`,
    category: row.category,
    folderId: row.folder_id ?? null,
  }));

  const projectRows = queryAll<ProjectRow>(
    `SELECT * FROM projects
     WHERE LOWER(name) LIKE LOWER(?)
        OR LOWER(description) LIKE LOWER(?)
        OR LOWER(category) LIKE LOWER(?)
     ORDER BY updated_at DESC LIMIT 25`,
    pattern,
    pattern,
    pattern
  );

  const projects: SearchHit[] = projectRows.map((row) => ({
    view: 'projects',
    id: row.id,
    title: row.name,
    subtitle: `${row.status} • ${row.category}`,
    category: row.category,
    projectId: row.id,
  }));

  interface TaskJoinRow {
    [key: string]: unknown;
    id: string;
    project_id: string;
    title: string;
    priority: string;
    is_completed: number;
    project_name: string;
  }

  const taskRows = queryAll<TaskJoinRow>(
    `SELECT t.id, t.project_id, t.title, t.priority, t.is_completed, p.name AS project_name
     FROM project_tasks t
     JOIN projects p ON p.id = t.project_id
     WHERE LOWER(t.title) LIKE LOWER(?) OR LOWER(t.description) LIKE LOWER(?)
     ORDER BY t.updated_at DESC LIMIT 25`,
    pattern,
    pattern
  );

  const tasks: SearchHit[] = taskRows.map((row) => ({
    view: 'projects',
    id: row.id,
    title: row.title,
    subtitle: `Task in ${row.project_name} • ${row.priority}${row.is_completed === 1 ? ' (Done)' : ''}`,
    projectId: row.project_id,
  }));

  res.json({
    query: q,
    results: {
      files,
      folders,
      notes,
      projects,
      tasks,
    },
  });
});
