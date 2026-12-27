import { ALLOWED_FILE_TYPES } from '../config.js';
import { queryAll } from '../db.js';

export interface UserProfileDto {
  displayName: string;
  roleTitle: string;
  bio: string;
  avatarColor: string;
}

export interface FolderDto {
  id: string;
  parentId: string | null;
  name: string;
  scope: 'files' | 'notes' | 'knowledge';
  category: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FileRecordDto {
  id: string;
  folderId: string | null;
  folderName: string | null;
  folderPath: string;
  name: string;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  category: string | null;
  isKnowledgeItem: boolean;
  previewable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NoteDto {
  id: string;
  folderId: string | null;
  folderName: string | null;
  title: string;
  description: string;
  contentMd: string;
  category: string;
  tags: string[];
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTaskDto {
  id: string;
  projectId: string;
  title: string;
  description: string;
  isCompleted: boolean;
  priority: 'Low' | 'Medium' | 'High';
  dueDate: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectWithProgressDto {
  id: string;
  name: string;
  description: string;
  status: 'Planning' | 'Active' | 'On Hold' | 'Completed';
  deadline: string | null;
  category: string;
  workspaceNotesMd: string;
  totalTasks: number;
  completedTasks: number;
  progressPercent: number;
  tasks: ProjectTaskDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLogDto {
  id: string;
  actionType: string;
  entityType: string;
  entityId: string | null;
  entityName: string;
  details: string;
  createdAt: string;
}

export interface AuthConfigRow {
  [key: string]: unknown;
  id: number;
  password_hash: string;
  display_name: string;
  role_title: string;
  bio: string;
  avatar_color: string;
  created_at: string;
  updated_at: string;
}

export interface FolderRow {
  [key: string]: unknown;
  id: string;
  parent_id: string | null;
  name: string;
  scope: 'files' | 'notes' | 'knowledge';
  category: string | null;
  created_at: string;
  updated_at: string;
}

export interface FileRow {
  [key: string]: unknown;
  id: string;
  folder_id: string | null;
  original_name: string;
  stored_name: string;
  disk_rel_path: string;
  ext: string;
  mime_type: string;
  size_bytes: number;
  category: string | null;
  is_knowledge_item: number;
  created_at: string;
  updated_at: string;
}

export interface NoteRow {
  [key: string]: unknown;
  id: string;
  folder_id: string | null;
  folder_name?: string | null;
  title: string;
  description: string;
  content_md: string;
  category: string;
  tags_json: string;
  is_pinned: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectRow {
  [key: string]: unknown;
  id: string;
  name: string;
  description: string;
  status: 'Planning' | 'Active' | 'On Hold' | 'Completed';
  deadline: string | null;
  category: string;
  workspace_notes_md: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectTaskRow {
  [key: string]: unknown;
  id: string;
  project_id: string;
  title: string;
  description: string;
  is_completed: number;
  priority: 'Low' | 'Medium' | 'High';
  due_date: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ActivityRow {
  [key: string]: unknown;
  id: string;
  action_type: string;
  entity_type: string;
  entity_id: string | null;
  entity_name: string;
  details: string;
  created_at: string;
}

export function mapUserProfile(row: AuthConfigRow): UserProfileDto {
  return {
    displayName: row.display_name,
    roleTitle: row.role_title,
    bio: row.bio,
    avatarColor: row.avatar_color,
  };
}

export function mapFolder(row: FolderRow): FolderDto {
  return {
    id: row.id,
    parentId: row.parent_id ?? null,
    name: row.name,
    scope: row.scope,
    category: row.category ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function buildFolderLookup(): Map<string, FolderRow> {
  const rows = queryAll<FolderRow>(`SELECT * FROM folders`);
  const map = new Map<string, FolderRow>();
  for (const r of rows) {
    map.set(r.id, r);
  }
  return map;
}

export function computeFolderLocation(
  folderId: string | null,
  folderMap: Map<string, FolderRow>,
  isKnowledgeItem: boolean,
  category: string | null
): { folderName: string | null; folderPath: string } {
  if (!folderId) {
    return {
      folderName: null,
      folderPath: isKnowledgeItem && category ? category : 'Root',
    };
  }
  const immediate = folderMap.get(folderId);
  if (!immediate) {
    return { folderName: null, folderPath: 'Root' };
  }
  const segments: string[] = [];
  const seen = new Set<string>();
  let curr: FolderRow | undefined = immediate;
  while (curr && !seen.has(curr.id)) {
    seen.add(curr.id);
    segments.unshift(curr.name);
    curr = curr.parent_id ? folderMap.get(curr.parent_id) : undefined;
  }
  if (isKnowledgeItem && category) {
    segments.unshift(category);
  }
  return {
    folderName: immediate.name,
    folderPath: segments.join(' / '),
  };
}

export function mapFile(row: FileRow, folderMap: Map<string, FolderRow>): FileRecordDto {
  const isKnowledge = row.is_knowledge_item === 1;
  const { folderName, folderPath } = computeFolderLocation(
    row.folder_id ?? null,
    folderMap,
    isKnowledge,
    row.category ?? null
  );
  const spec = ALLOWED_FILE_TYPES[row.ext];
  return {
    id: row.id,
    folderId: row.folder_id ?? null,
    folderName,
    folderPath,
    name: row.original_name,
    ext: row.ext,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    category: row.category ?? null,
    isKnowledgeItem: isKnowledge,
    previewable: spec ? spec.previewable : false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function parseTagsJson(tagsJson: string): string[] {
  try {
    const parsed = JSON.parse(tagsJson);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string');
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

export function mapNote(row: NoteRow, folderMap?: Map<string, FolderRow>): NoteDto {
  const folderName =
    row.folder_name !== undefined
      ? row.folder_name
      : row.folder_id && folderMap
      ? folderMap.get(row.folder_id)?.name ?? null
      : null;

  return {
    id: row.id,
    folderId: row.folder_id ?? null,
    folderName: folderName ?? null,
    title: row.title,
    description: row.description,
    contentMd: row.content_md,
    category: row.category,
    tags: parseTagsJson(row.tags_json),
    isPinned: row.is_pinned === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapTask(row: ProjectTaskRow): ProjectTaskDto {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description,
    isCompleted: row.is_completed === 1,
    priority: row.priority,
    dueDate: row.due_date ?? null,
    sortOrder: Number(row.sort_order),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapProjectWithTasks(
  row: ProjectRow,
  taskRows: ProjectTaskRow[]
): ProjectWithProgressDto {
  const tasks = taskRows.map(mapTask);
  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.isCompleted).length;
  const progressPercent =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    deadline: row.deadline ?? null,
    category: row.category,
    workspaceNotesMd: row.workspace_notes_md,
    totalTasks,
    completedTasks,
    progressPercent,
    tasks,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapActivity(row: ActivityRow): ActivityLogDto {
  return {
    id: row.id,
    actionType: row.action_type,
    entityType: row.entity_type,
    entityId: row.entity_id ?? null,
    entityName: row.entity_name,
    details: row.details,
    createdAt: row.created_at,
  };
}
