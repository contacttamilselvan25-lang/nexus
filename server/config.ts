import fs from 'node:fs';
import path from 'node:path';

function findProjectRoot(): string {
  const candidates = [
    path.resolve(__dirname, '..', '..'),
    path.resolve(__dirname, '..'),
    process.cwd(),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
  }
  return process.cwd();
}

export const APP_NAME = 'NEXUS';
export const APP_VERSION = '1.0.0';
export const HOST = '127.0.0.1';
export const PROJECT_ROOT = findProjectRoot();
export const CLIENT_DIST_DIR = path.join(PROJECT_ROOT, 'dist', 'client');

export function getPort(): number {
  const parsed = Number(process.env.PORT || 3000);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
    return parsed;
  }
  return 3000;
}

export function getDataDir(): string {
  return process.env.NEXUS_DATA_DIR
    ? path.resolve(process.env.NEXUS_DATA_DIR)
    : path.join(PROJECT_ROOT, 'data');
}

export function getPaths() {
  const dataDir = getDataDir();
  const storageRoot = path.join(dataDir, 'storage');
  return {
    dataDir,
    dbPath: path.join(dataDir, 'nexus.db'),
    storageRoot,
    filesStorageDir: path.join(storageRoot, 'files'),
    tmpDir: path.join(dataDir, 'tmp'),
    pidFile: path.join(dataDir, 'nexus.pid'),
  };
}

export function ensureDataDirs(): ReturnType<typeof getPaths> {
  const paths = getPaths();
  fs.mkdirSync(paths.dataDir, { recursive: true });
  fs.mkdirSync(paths.storageRoot, { recursive: true });
  fs.mkdirSync(paths.filesStorageDir, { recursive: true });
  fs.mkdirSync(paths.tmpDir, { recursive: true });
  return paths;
}

export function getMaxFileSizeBytes(): number {
  const raw = Number(process.env.NEXUS_MAX_FILE_BYTES);
  if (Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  return 100 * 1024 * 1024;
}

export const MAX_FILES_PER_UPLOAD = 20;
export const MAX_BACKUP_SIZE_BYTES = 500 * 1024 * 1024;
export const MAX_BACKUP_ENTRIES = 10_000;
export const MAX_BACKUP_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;

export const SESSION_COOKIE_NAME = 'nexus_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const KNOWLEDGE_CATEGORIES = [
  'Academic Documents',
  'Research Papers',
  'Pharmaceutical References',
  'Study Materials',
  'Personal Documents',
  'Technical Documentation',
  'Images & Media',
] as const;

export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number];

export interface AllowedFileTypeSpec {
  ext: string;
  mimeType: string;
  previewable: boolean;
  isText: boolean;
}

export const ALLOWED_FILE_TYPES: Record<string, AllowedFileTypeSpec> = {
  PDF: { ext: 'PDF', mimeType: 'application/pdf', previewable: true, isText: false },
  DOCX: {
    ext: 'DOCX',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    previewable: false,
    isText: false,
  },
  DOC: { ext: 'DOC', mimeType: 'application/msword', previewable: false, isText: false },
  XLSX: {
    ext: 'XLSX',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    previewable: false,
    isText: false,
  },
  PPTX: {
    ext: 'PPTX',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    previewable: false,
    isText: false,
  },
  TXT: { ext: 'TXT', mimeType: 'text/plain; charset=utf-8', previewable: true, isText: true },
  MD: { ext: 'MD', mimeType: 'text/markdown; charset=utf-8', previewable: true, isText: true },
  CSV: { ext: 'CSV', mimeType: 'text/csv; charset=utf-8', previewable: true, isText: true },
  PNG: { ext: 'PNG', mimeType: 'image/png', previewable: true, isText: false },
  JPG: { ext: 'JPG', mimeType: 'image/jpeg', previewable: true, isText: false },
  JPEG: { ext: 'JPEG', mimeType: 'image/jpeg', previewable: true, isText: false },
  MP4: { ext: 'MP4', mimeType: 'video/mp4', previewable: true, isText: false },
  ZIP: { ext: 'ZIP', mimeType: 'application/zip', previewable: false, isText: false },
};

export const STORAGE_GROUPS: Array<{ group: string; extGroup: string[] }> = [
  { group: 'Documents', extGroup: ['PDF', 'DOCX', 'DOC'] },
  { group: 'Spreadsheets & Data', extGroup: ['XLSX', 'CSV'] },
  { group: 'Presentations', extGroup: ['PPTX'] },
  { group: 'Text & Markdown', extGroup: ['TXT', 'MD'] },
  { group: 'Images & Video', extGroup: ['PNG', 'JPG', 'JPEG', 'MP4'] },
  { group: 'Archives', extGroup: ['ZIP'] },
];

export const THEMES = ['dark', 'midnight', 'light'] as const;
export const PROJECT_STATUSES = ['Planning', 'Active', 'On Hold', 'Completed'] as const;
export const TASK_PRIORITIES = ['Low', 'Medium', 'High'] as const;
export const FOLDER_SCOPES = ['files', 'notes', 'knowledge'] as const;
