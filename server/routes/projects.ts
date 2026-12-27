import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { PROJECT_STATUSES, TASK_PRIORITIES } from '../config.js';
import { execute, queryAll, queryOne, withTransaction } from '../db.js';
import { logActivity } from '../utils/activity.js';
import {
  mapProjectWithTasks,
  mapTask,
  type ProjectRow,
  type ProjectTaskRow,
  type ProjectWithProgressDto,
} from '../utils/mappers.js';

export const projectsRouter = Router();

function normalizeOptionalDate(
  raw: unknown
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Date must be a string in YYYY-MM-DD format' };
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: true, value: null };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { ok: false, error: 'Date must be in YYYY-MM-DD format' };
  }
  return { ok: true, value: trimmed };
}

function loadProjectWithProgress(projectId: string): ProjectWithProgressDto | null {
  const project = queryOne<ProjectRow>(`SELECT * FROM projects WHERE id = ?`, projectId);
  if (!project) return null;
  const tasks = queryAll<ProjectTaskRow>(
    `SELECT * FROM project_tasks WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC`,
    projectId
  );
  return mapProjectWithTasks(project, tasks);
}

projectsRouter.get('/', (req: Request, res: Response) => {
  const { status, search } = req.query;
  const conditions: string[] = [];
  const params: string[] = [];

  if (typeof status === 'string' && status.trim().length > 0 && status !== 'All') {
    if (!(PROJECT_STATUSES as readonly string[]).includes(status)) {
      res.status(400).json({ error: 'Invalid project status filter' });
      return;
    }
    conditions.push('status = ?');
    params.push(status);
  }

  if (typeof search === 'string' && search.trim().length > 0) {
    const pattern = `%${search.trim()}%`;
    conditions.push(`(LOWER(name) LIKE LOWER(?) OR LOWER(description) LIKE LOWER(?))`);
    params.push(pattern, pattern);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const projectRows = queryAll<ProjectRow>(
    `SELECT * FROM projects ${whereClause} ORDER BY updated_at DESC, created_at DESC`,
    ...params
  );

  const taskRows = queryAll<ProjectTaskRow>(
    `SELECT * FROM project_tasks ORDER BY sort_order ASC, created_at ASC`
  );
  const tasksByProject = new Map<string, ProjectTaskRow[]>();
  for (const t of taskRows) {
    const list = tasksByProject.get(t.project_id) ?? [];
    list.push(t);
    tasksByProject.set(t.project_id, list);
  }

  const projects = projectRows.map((p) =>
    mapProjectWithTasks(p, tasksByProject.get(p.id) ?? [])
  );
  res.json({ projects });
});

projectsRouter.get('/:id', (req: Request, res: Response) => {
  const project = loadProjectWithProgress(String(req.params.id));
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  res.json({ project });
});

projectsRouter.post('/', (req: Request, res: Response) => {
  const rawName = req.body?.name;
  if (typeof rawName !== 'string' || rawName.trim().length === 0 || rawName.trim().length > 200) {
    res.status(400).json({ error: 'Project name must be between 1 and 200 characters' });
    return;
  }
  const name = rawName.trim();

  const status = req.body?.status !== undefined ? req.body.status : 'Planning';
  if (typeof status !== 'string' || !(PROJECT_STATUSES as readonly string[]).includes(status)) {
    res.status(400).json({ error: 'Invalid project status' });
    return;
  }

  const deadlineCheck = normalizeOptionalDate(req.body?.deadline);
  if (!deadlineCheck.ok) {
    res.status(400).json({ error: deadlineCheck.error });
    return;
  }

  const description = typeof req.body?.description === 'string' ? req.body.description : '';
  const workspaceNotesMd =
    typeof req.body?.workspaceNotesMd === 'string' ? req.body.workspaceNotesMd : '';
  const category =
    typeof req.body?.category === 'string' && req.body.category.trim().length > 0
      ? req.body.category.trim().slice(0, 80)
      : 'Research';

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  withTransaction(() => {
    execute(
      `INSERT INTO projects (
         id, name, description, status, deadline, category, workspace_notes_md, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      name,
      description,
      status,
      deadlineCheck.value,
      category,
      workspaceNotesMd,
      now,
      now
    );
    logActivity('PROJECT_CREATE', 'project', id, name, `Status: ${status}`);
  });

  res.status(201).json({ project: loadProjectWithProgress(id)! });
});

projectsRouter.patch('/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<ProjectRow>(`SELECT * FROM projects WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  let nextName = existing.name;
  if (req.body?.name !== undefined) {
    if (
      typeof req.body.name !== 'string' ||
      req.body.name.trim().length === 0 ||
      req.body.name.trim().length > 200
    ) {
      res.status(400).json({ error: 'Project name must be between 1 and 200 characters' });
      return;
    }
    nextName = req.body.name.trim();
  }

  let nextStatus = existing.status;
  if (req.body?.status !== undefined) {
    if (
      typeof req.body.status !== 'string' ||
      !(PROJECT_STATUSES as readonly string[]).includes(req.body.status)
    ) {
      res.status(400).json({ error: 'Invalid project status' });
      return;
    }
    nextStatus = req.body.status as ProjectRow['status'];
  }

  let nextDeadline = existing.deadline;
  if (req.body?.deadline !== undefined) {
    const check = normalizeOptionalDate(req.body.deadline);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    nextDeadline = check.value;
  }

  const nextDescription =
    req.body?.description !== undefined && typeof req.body.description === 'string'
      ? req.body.description
      : existing.description;

  const nextWorkspaceNotesMd =
    req.body?.workspaceNotesMd !== undefined && typeof req.body.workspaceNotesMd === 'string'
      ? req.body.workspaceNotesMd
      : existing.workspace_notes_md;

  const nextCategory =
    req.body?.category !== undefined &&
    typeof req.body.category === 'string' &&
    req.body.category.trim().length > 0
      ? req.body.category.trim().slice(0, 80)
      : existing.category;

  const now = new Date().toISOString();
  withTransaction(() => {
    execute(
      `UPDATE projects
       SET name = ?, description = ?, status = ?, deadline = ?, category = ?, workspace_notes_md = ?, updated_at = ?
       WHERE id = ?`,
      nextName,
      nextDescription,
      nextStatus,
      nextDeadline,
      nextCategory,
      nextWorkspaceNotesMd,
      now,
      id
    );
    logActivity('PROJECT_UPDATE', 'project', id, nextName, `Status: ${nextStatus}`);
  });

  res.json({ project: loadProjectWithProgress(id)! });
});

projectsRouter.delete('/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<ProjectRow>(`SELECT * FROM projects WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  withTransaction(() => {
    execute(`DELETE FROM projects WHERE id = ?`, id);
    logActivity('PROJECT_DELETE', 'project', id, existing.name, 'Deleted project');
  });

  res.json({ ok: true });
});

projectsRouter.post('/:id/tasks', (req: Request, res: Response) => {
  const projectId = String(req.params.id);
  const project = queryOne<ProjectRow>(`SELECT * FROM projects WHERE id = ?`, projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  const rawTitle = req.body?.title;
  if (typeof rawTitle !== 'string' || rawTitle.trim().length === 0 || rawTitle.trim().length > 200) {
    res.status(400).json({ error: 'Task title must be between 1 and 200 characters' });
    return;
  }
  const title = rawTitle.trim();

  const priority = req.body?.priority !== undefined ? req.body.priority : 'Medium';
  if (typeof priority !== 'string' || !(TASK_PRIORITIES as readonly string[]).includes(priority)) {
    res.status(400).json({ error: 'Invalid task priority' });
    return;
  }

  const dueDateCheck = normalizeOptionalDate(req.body?.dueDate);
  if (!dueDateCheck.ok) {
    res.status(400).json({ error: dueDateCheck.error });
    return;
  }

  const description = typeof req.body?.description === 'string' ? req.body.description : '';
  const maxOrderRow = queryOne<{ max_order: number | null }>(
    `SELECT MAX(sort_order) AS max_order FROM project_tasks WHERE project_id = ?`,
    projectId
  );
  const sortOrder = maxOrderRow && maxOrderRow.max_order !== null ? Number(maxOrderRow.max_order) + 1 : 0;

  const taskId = crypto.randomUUID();
  const now = new Date().toISOString();

  withTransaction(() => {
    execute(
      `INSERT INTO project_tasks (
         id, project_id, title, description, is_completed, priority, due_date, sort_order, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
      taskId,
      projectId,
      title,
      description,
      priority,
      dueDateCheck.value,
      sortOrder,
      now,
      now
    );
    execute(`UPDATE projects SET updated_at = ? WHERE id = ?`, now, projectId);
    logActivity('TASK_CREATE', 'task', taskId, title, `Project: ${project.name}`);
  });

  const taskRow = queryOne<ProjectTaskRow>(
    `SELECT * FROM project_tasks WHERE id = ? AND project_id = ?`,
    taskId,
    projectId
  )!;
  res.status(201).json({
    task: mapTask(taskRow),
    project: loadProjectWithProgress(projectId)!,
  });
});

projectsRouter.patch('/:projectId/tasks/:taskId', (req: Request, res: Response) => {
  const projectId = String(req.params.projectId);
  const taskId = String(req.params.taskId);
  const existing = queryOne<ProjectTaskRow>(
    `SELECT * FROM project_tasks WHERE id = ? AND project_id = ?`,
    taskId,
    projectId
  );
  if (!existing) {
    res.status(404).json({ error: 'Task not found in this project' });
    return;
  }

  let nextTitle = existing.title;
  if (req.body?.title !== undefined) {
    if (
      typeof req.body.title !== 'string' ||
      req.body.title.trim().length === 0 ||
      req.body.title.trim().length > 200
    ) {
      res.status(400).json({ error: 'Task title must be between 1 and 200 characters' });
      return;
    }
    nextTitle = req.body.title.trim();
  }

  let nextPriority = existing.priority;
  if (req.body?.priority !== undefined) {
    if (
      typeof req.body.priority !== 'string' ||
      !(TASK_PRIORITIES as readonly string[]).includes(req.body.priority)
    ) {
      res.status(400).json({ error: 'Invalid task priority' });
      return;
    }
    nextPriority = req.body.priority as ProjectTaskRow['priority'];
  }

  let nextDueDate = existing.due_date;
  if (req.body?.dueDate !== undefined) {
    const check = normalizeOptionalDate(req.body.dueDate);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    nextDueDate = check.value;
  }

  const nextDescription =
    req.body?.description !== undefined && typeof req.body.description === 'string'
      ? req.body.description
      : existing.description;

  let nextCompleted = existing.is_completed;
  if (req.body?.isCompleted !== undefined) {
    nextCompleted =
      req.body.isCompleted === true || req.body.isCompleted === 'true' || req.body.isCompleted === 1
        ? 1
        : 0;
  }

  const nextSortOrder =
    typeof req.body?.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)
      ? Math.floor(req.body.sortOrder)
      : existing.sort_order;

  const now = new Date().toISOString();
  withTransaction(() => {
    execute(
      `UPDATE project_tasks
       SET title = ?, description = ?, is_completed = ?, priority = ?, due_date = ?, sort_order = ?, updated_at = ?
       WHERE id = ? AND project_id = ?`,
      nextTitle,
      nextDescription,
      nextCompleted,
      nextPriority,
      nextDueDate,
      nextSortOrder,
      now,
      taskId,
      projectId
    );
    execute(`UPDATE projects SET updated_at = ? WHERE id = ?`, now, projectId);
    const action = nextCompleted !== existing.is_completed ? 'TASK_TOGGLE' : 'TASK_UPDATE';
    logActivity(
      action,
      'task',
      taskId,
      nextTitle,
      nextCompleted === 1 ? 'Marked completed' : 'Marked active'
    );
  });

  const updated = queryOne<ProjectTaskRow>(
    `SELECT * FROM project_tasks WHERE id = ? AND project_id = ?`,
    taskId,
    projectId
  )!;
  res.json({
    task: mapTask(updated),
    project: loadProjectWithProgress(projectId)!,
  });
});

projectsRouter.delete('/:projectId/tasks/:taskId', (req: Request, res: Response) => {
  const projectId = String(req.params.projectId);
  const taskId = String(req.params.taskId);
  const existing = queryOne<ProjectTaskRow>(
    `SELECT * FROM project_tasks WHERE id = ? AND project_id = ?`,
    taskId,
    projectId
  );
  if (!existing) {
    res.status(404).json({ error: 'Task not found in this project' });
    return;
  }

  const now = new Date().toISOString();
  withTransaction(() => {
    execute(`DELETE FROM project_tasks WHERE id = ? AND project_id = ?`, taskId, projectId);
    execute(`UPDATE projects SET updated_at = ? WHERE id = ?`, now, projectId);
    logActivity('TASK_DELETE', 'task', taskId, existing.title, 'Deleted task');
  });

  res.json({
    ok: true,
    project: loadProjectWithProgress(projectId)!,
  });
});
