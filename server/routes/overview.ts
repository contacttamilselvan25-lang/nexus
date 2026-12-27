import { Router, type Request, type Response } from 'express';
import { STORAGE_GROUPS } from '../config.js';
import { queryAll, queryOne } from '../db.js';
import {
  buildFolderLookup,
  mapActivity,
  mapFile,
  mapNote,
  mapProjectWithTasks,
  type ActivityRow,
  type FileRow,
  type NoteRow,
  type ProjectRow,
  type ProjectTaskRow,
} from '../utils/mappers.js';

export const overviewRouter = Router();

overviewRouter.get('/', (_req: Request, res: Response) => {
  const fileStats = queryOne<{ total_files: number; total_bytes: number; knowledge_items: number }>(
    `SELECT
       COUNT(*) AS total_files,
       COALESCE(SUM(size_bytes), 0) AS total_bytes,
       COALESCE(SUM(CASE WHEN is_knowledge_item = 1 THEN 1 ELSE 0 END), 0) AS knowledge_items
     FROM files`
  ) ?? { total_files: 0, total_bytes: 0, knowledge_items: 0 };

  const folderCount = queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM folders`)?.c ?? 0;
  const noteCount = queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM notes`)?.c ?? 0;
  const projectStats = queryOne<{ total_projects: number; active_projects: number }>(
    `SELECT
       COUNT(*) AS total_projects,
       COALESCE(SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END), 0) AS active_projects
     FROM projects`
  ) ?? { total_projects: 0, active_projects: 0 };

  const extRows = queryAll<{ ext: string; bytes: number; cnt: number }>(
    `SELECT ext, COALESCE(SUM(size_bytes), 0) AS bytes, COUNT(*) AS cnt FROM files GROUP BY ext`
  );
  const extMap = new Map<string, { bytes: number; count: number }>();
  for (const r of extRows) {
    extMap.set(r.ext, { bytes: Number(r.bytes), count: Number(r.cnt) });
  }

  const storageByType = STORAGE_GROUPS.map((grp) => {
    let bytes = 0;
    let count = 0;
    for (const ext of grp.extGroup) {
      const hit = extMap.get(ext);
      if (hit) {
        bytes += hit.bytes;
        count += hit.count;
      }
    }
    return {
      group: grp.group,
      extGroup: grp.extGroup,
      bytes,
      count,
    };
  });

  const folderMap = buildFolderLookup();

  const recentFileRows = queryAll<FileRow>(
    `SELECT * FROM files ORDER BY created_at DESC LIMIT 6`
  );
  const recentNoteRows = queryAll<NoteRow>(
    `SELECT * FROM notes ORDER BY updated_at DESC LIMIT 6`
  );
  const recentProjectRows = queryAll<ProjectRow>(
    `SELECT * FROM projects ORDER BY updated_at DESC LIMIT 6`
  );
  const recentActivityRows = queryAll<ActivityRow>(
    `SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 10`
  );

  const taskRows = queryAll<ProjectTaskRow>(
    `SELECT * FROM project_tasks ORDER BY sort_order ASC, created_at ASC`
  );
  const tasksByProject = new Map<string, ProjectTaskRow[]>();
  for (const t of taskRows) {
    const arr = tasksByProject.get(t.project_id) ?? [];
    arr.push(t);
    tasksByProject.set(t.project_id, arr);
  }

  res.json({
    stats: {
      totalFiles: Number(fileStats.total_files),
      totalFolders: Number(folderCount),
      totalStorageBytes: Number(fileStats.total_bytes),
      totalNotes: Number(noteCount),
      totalProjects: Number(projectStats.total_projects),
      activeProjects: Number(projectStats.active_projects),
      knowledgeItems: Number(fileStats.knowledge_items),
    },
    storageByType,
    recentFiles: recentFileRows.map((r) => mapFile(r, folderMap)),
    recentNotes: recentNoteRows.map((r) => mapNote(r, folderMap)),
    recentProjects: recentProjectRows.map((p) =>
      mapProjectWithTasks(p, tasksByProject.get(p.id) ?? [])
    ),
    recentActivity: recentActivityRows.map(mapActivity),
  });
});
