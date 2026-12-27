export type NexusView =
  | 'overview'
  | 'files'
  | 'notes'
  | 'projects'
  | 'knowledge'
  | 'activity'
  | 'settings';

export type NexusTheme = 'dark' | 'midnight' | 'light';

export type FolderScope = 'files' | 'notes' | 'knowledge';

export type ProjectStatus = 'Planning' | 'Active' | 'On Hold' | 'Completed';

export type TaskPriority = 'Low' | 'Medium' | 'High';

export const ALLOWED_FILE_EXTENSIONS = [
  'PDF',
  'DOCX',
  'DOC',
  'XLSX',
  'PPTX',
  'TXT',
  'MD',
  'CSV',
  'PNG',
  'JPG',
  'JPEG',
  'MP4',
  'ZIP',
] as const;

export const PREVIEWABLE_EXTENSIONS = [
  'PDF',
  'TXT',
  'MD',
  'CSV',
  'PNG',
  'JPG',
  'JPEG',
  'MP4',
] as const;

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

export interface UserProfile {
  displayName: string;
  roleTitle: string;
  bio: string;
  avatarColor: string;
}

export interface AuthStatusResponse {
  initialized: boolean;
  authenticated: boolean;
  profile: UserProfile | null;
}

export interface Folder {
  id: string;
  parentId: string | null;
  name: string;
  scope: FolderScope;
  category: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FileRecord {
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

export interface Note {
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

export interface ProjectTask {
  id: string;
  projectId: string;
  title: string;
  description: string;
  isCompleted: boolean;
  priority: TaskPriority;
  dueDate: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectWithProgress {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  deadline: string | null;
  category: string;
  workspaceNotesMd: string;
  totalTasks: number;
  completedTasks: number;
  progressPercent: number;
  tasks: ProjectTask[];
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLog {
  id: string;
  actionType: string;
  entityType: string;
  entityId: string | null;
  entityName: string;
  details: string;
  createdAt: string;
}

export interface StorageByTypeItem {
  group: string;
  extGroup: string[];
  bytes: number;
  count: number;
}

export interface OverviewResponse {
  stats: {
    totalFiles: number;
    totalFolders: number;
    totalStorageBytes: number;
    totalNotes: number;
    totalProjects: number;
    activeProjects: number;
    knowledgeItems: number;
  };
  storageByType: StorageByTypeItem[];
  recentFiles: FileRecord[];
  recentNotes: Note[];
  recentProjects: ProjectWithProgress[];
  recentActivity: ActivityLog[];
}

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

export interface SearchResponse {
  query: string;
  results: {
    files: SearchHit[];
    folders: SearchHit[];
    notes: SearchHit[];
    projects: SearchHit[];
    tasks: SearchHit[];
  };
}

export interface SettingsResponse {
  profile: UserProfile;
  theme: NexusTheme;
  storage: {
    totalBytes: number;
    fileCount: number;
    noteCount: number;
    projectCount: number;
    folderCount: number;
    byCategory: {
      category: string;
      bytes: number;
      count: number;
    }[];
  };
  appInfo: {
    name: string;
    version: string;
    host: string;
    port: number;
    dataDir: string;
  };
}

export interface BackupImportResponse {
  ok: boolean;
  requiresRelogin: boolean;
  counts: Record<string, number>;
}

export interface NavigationTarget {
  view: NexusView;
  itemId?: string;
  folderId?: string | null;
  category?: string | null;
  projectId?: string;
  openPreview?: boolean;
  action?: 'upload' | 'new-note' | 'new-project';
}
