import { DatabaseSync, backup as sqliteBackup, type SQLInputValue } from 'node:sqlite';
import { ensureDataDirs } from './config.js';

export const REQUIRED_TABLES = [
  'auth_config',
  'sessions',
  'folders',
  'files',
  'notes',
  'projects',
  'project_tasks',
  'activity_logs',
  'settings',
] as const;

let dbInstance: DatabaseSync | null = null;
let currentDbPath: string | null = null;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS auth_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT 'Operator',
  role_title TEXT NOT NULL DEFAULT 'Workspace Owner',
  bio TEXT NOT NULL DEFAULT '',
  avatar_color TEXT NOT NULL DEFAULT '#00ff88',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('files', 'notes', 'knowledge')),
  category TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_folders_scope_parent ON folders(scope, parent_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_folders_unique_sibling
  ON folders(scope, COALESCE(category, ''), COALESCE(parent_id, ''), LOWER(name));

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  disk_rel_path TEXT NOT NULL UNIQUE,
  ext TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  category TEXT,
  is_knowledge_item INTEGER NOT NULL DEFAULT 0 CHECK (is_knowledge_item IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_files_folder ON files(folder_id);
CREATE INDEX IF NOT EXISTS idx_files_knowledge ON files(is_knowledge_item, category);
CREATE INDEX IF NOT EXISTS idx_files_ext ON files(ext);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  content_md TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_pinned_updated ON notes(is_pinned DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Planning' CHECK (status IN ('Planning', 'Active', 'On Hold', 'Completed')),
  deadline TEXT,
  category TEXT NOT NULL DEFAULT 'Research',
  workspace_notes_md TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_completed INTEGER NOT NULL DEFAULT 0 CHECK (is_completed IN (0, 1)),
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High')),
  due_date TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_project ON project_tasks(project_id, sort_order, created_at);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  action_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  entity_name TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

function openAndInitDb(): DatabaseSync {
  const { dbPath } = ensureDataDirs();
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);

  const now = new Date().toISOString();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('theme', 'dark', ?)`).run(now);

  currentDbPath = dbPath;
  return db;
}

export function getDb(): DatabaseSync {
  const { dbPath } = ensureDataDirs();
  if (dbInstance && currentDbPath !== dbPath) {
    closeDb();
  }
  if (!dbInstance) {
    dbInstance = openAndInitDb();
  }
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    try {
      dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore checkpoint errors if already closing/corrupted
    }
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
    dbInstance = null;
    currentDbPath = null;
  }
}

export function reopenDb(): DatabaseSync {
  closeDb();
  return getDb();
}

export async function backupDatabaseTo(destPath: string): Promise<number> {
  const db = getDb();
  return sqliteBackup(db, destPath);
}

export function normalizeRow<T extends Record<string, unknown>>(row: unknown): T | undefined {
  if (!row || typeof row !== 'object') {
    return undefined;
  }
  return { ...(row as Record<string, unknown>) } as T;
}

export function queryOne<T extends Record<string, unknown>>(
  sql: string,
  ...params: SQLInputValue[]
): T | undefined {
  const row = getDb().prepare(sql).get(...params);
  return normalizeRow<T>(row);
}

export function queryAll<T extends Record<string, unknown>>(
  sql: string,
  ...params: SQLInputValue[]
): T[] {
  const rows = getDb().prepare(sql).all(...params);
  const out: T[] = [];
  for (const row of rows) {
    const norm = normalizeRow<T>(row);
    if (norm) out.push(norm);
  }
  return out;
}

export function execute(
  sql: string,
  ...params: SQLInputValue[]
): { changes: number | bigint; lastInsertRowid: number | bigint } {
  return getDb().prepare(sql).run(...params);
}

export function withTransaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}

export function isSqliteUniqueError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; errcode?: number; message?: string };
  if (e.errcode === 2067 || e.errcode === 1555) return true;
  if (typeof e.message === 'string' && e.message.includes('UNIQUE constraint failed')) {
    return true;
  }
  return false;
}
