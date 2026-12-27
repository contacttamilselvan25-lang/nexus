import type {
  ActivityLog,
  AuthStatusResponse,
  BackupImportResponse,
  FileRecord,
  Folder,
  FolderScope,
  NexusTheme,
  Note,
  OverviewResponse,
  ProjectStatus,
  ProjectTask,
  ProjectWithProgress,
  SearchResponse,
  SettingsResponse,
  TaskPriority,
  UserProfile,
} from '../types/nexus';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    unauthorizedHandler?.();
  }

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let details: unknown;
    if (contentType.includes('application/json')) {
      try {
        const data = (await res.json()) as { error?: string; details?: unknown };
        if (data.error) message = data.error;
        details = data.details;
      } catch {
        // Ignore JSON parse fallback
      }
    } else {
      const text = await res.text().catch(() => '');
      if (text) message = text;
    }
    throw new ApiError(res.status, message, details);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }

  return undefined as T;
}

export const api = {
  auth: {
    status: () => request<AuthStatusResponse>('/api/auth/status'),
    setup: (payload: { password: string; displayName?: string }) =>
      request<{ ok: boolean; profile: UserProfile }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    login: (password: string) =>
      request<{ ok: boolean; profile: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ password }),
      }),
    logout: () =>
      request<{ ok: boolean }>('/api/auth/logout', {
        method: 'POST',
      }),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ ok: boolean }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
  },

  overview: {
    get: () => request<OverviewResponse>('/api/overview'),
  },

  folders: {
    list: (params: { scope: FolderScope; category?: string | null; parentId?: string | null }) => {
      const sp = new URLSearchParams({ scope: params.scope });
      if (params.category) sp.set('category', params.category);
      if (params.parentId !== undefined && params.parentId !== null) {
        sp.set('parentId', params.parentId);
      }
      return request<{ folders: Folder[] }>(`/api/folders?${sp.toString()}`);
    },
    create: (payload: {
      name: string;
      scope: FolderScope;
      parentId?: string | null;
      category?: string | null;
    }) =>
      request<{ folder: Folder }>('/api/folders', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      payload: { name?: string; parentId?: string | null; category?: string | null },
    ) =>
      request<{ folder: Folder }>(`/api/folders/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    remove: (id: string) =>
      request<{ ok: boolean; deletedFolderIds: string[]; deletedFileCount: number }>(
        `/api/folders/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
      ),
  },

  files: {
    list: (params?: {
      folderId?: string | null;
      search?: string;
      ext?: string;
      category?: string;
      scope?: 'all' | 'files' | 'knowledge';
      sort?: 'date' | 'size' | 'name';
      order?: 'asc' | 'desc';
    }) => {
      const sp = new URLSearchParams();
      if (params?.folderId) sp.set('folderId', params.folderId);
      if (params?.search) sp.set('search', params.search);
      if (params?.ext && params.ext !== 'All') sp.set('ext', params.ext);
      if (params?.category) sp.set('category', params.category);
      if (params?.scope) sp.set('scope', params.scope);
      if (params?.sort) sp.set('sort', params.sort);
      if (params?.order) sp.set('order', params.order);
      const qs = sp.toString();
      return request<{ files: FileRecord[]; totalBytes: number }>(
        `/api/files${qs ? `?${qs}` : ''}`,
      );
    },
    upload: (params: {
      files: File[];
      folderId?: string | null;
      category?: string | null;
      isKnowledgeItem?: boolean;
    }) => {
      const form = new FormData();
      for (const file of params.files) {
        form.append('files', file);
      }
      if (params.folderId) form.append('folderId', params.folderId);
      if (params.category) form.append('category', params.category);
      if (params.isKnowledgeItem !== undefined) {
        form.append('isKnowledgeItem', params.isKnowledgeItem ? 'true' : 'false');
      }
      return request<{ files: FileRecord[] }>('/api/files/upload', {
        method: 'POST',
        body: form,
      });
    },
    update: (
      id: string,
      payload: {
        name?: string;
        folderId?: string | null;
        category?: string | null;
        isKnowledgeItem?: boolean;
      },
    ) =>
      request<{ file: FileRecord }>(`/api/files/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/files/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    downloadUrl: (id: string) => `/api/files/${encodeURIComponent(id)}/download`,
    previewUrl: (id: string) => `/api/files/${encodeURIComponent(id)}/preview`,
    fetchPreviewText: async (id: string): Promise<string> => {
      const res = await fetch(`/api/files/${encodeURIComponent(id)}/preview`, {
        credentials: 'include',
      });
      if (res.status === 401) {
        unauthorizedHandler?.();
      }
      if (!res.ok) {
        let message = `Preview failed (${res.status})`;
        try {
          const err = (await res.json()) as { error?: string };
          if (err.error) message = err.error;
        } catch {
          // ignore
        }
        throw new ApiError(res.status, message);
      }
      return res.text();
    },
  },

  notes: {
    list: (params?: {
      folderId?: string | null;
      search?: string;
      category?: string;
      tag?: string;
      pinnedOnly?: boolean;
    }) => {
      const sp = new URLSearchParams();
      if (params?.folderId) sp.set('folderId', params.folderId);
      if (params?.search) sp.set('search', params.search);
      if (params?.category && params.category !== 'All') sp.set('category', params.category);
      if (params?.tag && params.tag !== 'All') sp.set('tag', params.tag);
      if (params?.pinnedOnly) sp.set('pinnedOnly', 'true');
      const qs = sp.toString();
      return request<{ notes: Note[] }>(`/api/notes${qs ? `?${qs}` : ''}`);
    },
    get: (id: string) => request<{ note: Note }>(`/api/notes/${encodeURIComponent(id)}`),
    create: (payload: {
      title: string;
      description?: string;
      contentMd?: string;
      folderId?: string | null;
      category?: string;
      tags?: string[];
      isPinned?: boolean;
    }) =>
      request<{ note: Note }>('/api/notes', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      payload: {
        title?: string;
        description?: string;
        contentMd?: string;
        folderId?: string | null;
        category?: string;
        tags?: string[];
        isPinned?: boolean;
      },
    ) =>
      request<{ note: Note }>(`/api/notes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/notes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },

  projects: {
    list: (params?: { status?: ProjectStatus | 'All'; search?: string }) => {
      const sp = new URLSearchParams();
      if (params?.status && params.status !== 'All') sp.set('status', params.status);
      if (params?.search) sp.set('search', params.search);
      const qs = sp.toString();
      return request<{ projects: ProjectWithProgress[] }>(`/api/projects${qs ? `?${qs}` : ''}`);
    },
    get: (id: string) =>
      request<{ project: ProjectWithProgress }>(`/api/projects/${encodeURIComponent(id)}`),
    create: (payload: {
      name: string;
      description?: string;
      status?: ProjectStatus;
      deadline?: string | null;
      category?: string;
      workspaceNotesMd?: string;
    }) =>
      request<{ project: ProjectWithProgress }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      payload: {
        name?: string;
        description?: string;
        status?: ProjectStatus;
        deadline?: string | null;
        category?: string;
        workspaceNotesMd?: string;
      },
    ) =>
      request<{ project: ProjectWithProgress }>(`/api/projects/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    addTask: (
      projectId: string,
      payload: {
        title: string;
        description?: string;
        priority?: TaskPriority;
        dueDate?: string | null;
      },
    ) =>
      request<{ task: ProjectTask; project: ProjectWithProgress }>(
        `/api/projects/${encodeURIComponent(projectId)}/tasks`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      ),
    updateTask: (
      projectId: string,
      taskId: string,
      payload: {
        title?: string;
        description?: string;
        isCompleted?: boolean;
        priority?: TaskPriority;
        dueDate?: string | null;
        sortOrder?: number;
      },
    ) =>
      request<{ task: ProjectTask; project: ProjectWithProgress }>(
        `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
      ),
    removeTask: (projectId: string, taskId: string) =>
      request<{ ok: boolean; project: ProjectWithProgress }>(
        `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
        {
          method: 'DELETE',
        },
      ),
  },

  activity: {
    list: (params?: { limit?: number; entityType?: string }) => {
      const sp = new URLSearchParams();
      if (params?.limit) sp.set('limit', String(params.limit));
      if (params?.entityType && params.entityType !== 'All') {
        sp.set('entityType', params.entityType);
      }
      const qs = sp.toString();
      return request<{ activities: ActivityLog[] }>(`/api/activity${qs ? `?${qs}` : ''}`);
    },
  },

  search: {
    query: (q: string) =>
      request<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}`),
  },

  settings: {
    get: () => request<SettingsResponse>('/api/settings'),
    update: (payload: {
      displayName?: string;
      roleTitle?: string;
      bio?: string;
      avatarColor?: string;
      theme?: NexusTheme;
    }) =>
      request<{ settings: SettingsResponse | { profile?: UserProfile; theme?: NexusTheme } }>(
        '/api/settings',
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
      ),
  },

  backup: {
    exportUrl: () => '/api/backup/export',
    import: (file: File) => {
      const form = new FormData();
      form.append('backup', file);
      return request<BackupImportResponse>('/api/backup/import', {
        method: 'POST',
        body: form,
      });
    },
  },
};
