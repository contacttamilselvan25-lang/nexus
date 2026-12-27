import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  File as FileIcon,
  FolderInput,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { EmptyState } from '../components/common/EmptyState';
import { LoadingSkeleton } from '../components/common/LoadingSkeleton';
import { Modal } from '../components/common/Modal';
import { FormatBadge } from '../components/common/StatusBadge';
import { FilePreviewModal } from '../components/files/FilePreviewModal';
import { FolderTree } from '../components/files/FolderTree';
import { UploadDropzone } from '../components/files/UploadDropzone';
import { useToast } from '../context/ToastContext';
import {
  ALLOWED_FILE_EXTENSIONS,
  KNOWLEDGE_CATEGORIES,
  type FileRecord,
  type Folder,
  type NavigationTarget,
} from '../types/nexus';
import { formatBytes, formatDateTime } from '../utils/format';

interface FilesViewProps {
  navTarget?: NavigationTarget | null;
  onConsumeTarget?: () => void;
}

export const FilesView: React.FC<FilesViewProps> = ({ navTarget, onConsumeTarget }) => {
  const { showToast } = useToast();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  const [scopeMode, setScopeMode] = useState<'files' | 'all'>('files');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [extFilter, setExtFilter] = useState<string>('All');
  const [sortField, setSortField] = useState<'date' | 'size' | 'name'>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const [previewFile, setPreviewFile] = useState<FileRecord | null>(null);
  const [renameTarget, setRenameTarget] = useState<FileRecord | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [moveTarget, setMoveTarget] = useState<FileRecord | null>(null);
  const [moveFolderId, setMoveFolderId] = useState<string>('');
  const [moveCategory, setMoveCategory] = useState<string>('');
  const [deleteTarget, setDeleteTarget] = useState<FileRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const loadFolders = useCallback(async () => {
    const res = await api.folders.list({ scope: 'files' });
    setFolders(res.folders);
  }, []);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.files.list({
        scope: scopeMode,
        folderId: selectedFolderId ?? (search || extFilter !== 'All' ? 'all' : 'root'),
        search: search.trim() || undefined,
        ext: extFilter !== 'All' ? extFilter : undefined,
        sort: sortField,
        order: sortOrder,
      });
      setFiles(res.files);
      setTotalBytes(res.totalBytes);
    } catch (err) {
      showToast('Failed to load files', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [extFilter, scopeMode, search, selectedFolderId, showToast, sortField, sortOrder]);

  useEffect(() => {
    void loadFolders().catch(() => {});
  }, [loadFolders]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  useEffect(() => {
    if (!navTarget || navTarget.view !== 'files') return;
    if (navTarget.folderId !== undefined) {
      setSelectedFolderId(navTarget.folderId ?? null);
    }
    if (navTarget.itemId && navTarget.openPreview) {
      api.files
        .list({ scope: 'all', folderId: 'all' })
        .then((res) => {
          const found = res.files.find((f) => f.id === navTarget.itemId);
          if (found) {
            if (found.isKnowledgeItem) setScopeMode('all');
            setPreviewFile(found);
          }
        })
        .catch(() => {});
    }
    onConsumeTarget?.();
  }, [navTarget, onConsumeTarget]);

  const breadcrumbs = useMemo(() => {
    const map = new Map(folders.map((f) => [f.id, f]));
    const trail: Folder[] = [];
    let currentId = selectedFolderId;
    const seen = new Set<string>();
    while (currentId && map.has(currentId) && !seen.has(currentId)) {
      seen.add(currentId);
      const folder = map.get(currentId)!;
      trail.unshift(folder);
      currentId = folder.parentId;
    }
    return trail;
  }, [folders, selectedFolderId]);

  const handleUpload = async (uploadList: File[]) => {
    setUploading(true);
    try {
      const res = await api.files.upload({
        files: uploadList,
        folderId: selectedFolderId,
        isKnowledgeItem: false,
      });
      showToast(
        `Uploaded ${res.files.length} file${res.files.length === 1 ? '' : 's'}`,
        'success',
      );
      await loadFiles();
    } catch (err) {
      showToast('Upload failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  };

  const handleCreateFolder = async (name: string, parentId: string | null) => {
    const res = await api.folders.create({ name, scope: 'files', parentId });
    await loadFolders();
    setSelectedFolderId(res.folder.id);
    showToast('Folder created', 'success', res.folder.name);
  };

  const handleRenameFolder = async (id: string, name: string) => {
    await api.folders.update(id, { name });
    await loadFolders();
    await loadFiles();
    showToast('Folder renamed', 'success');
  };

  const handleDeleteFolder = async (id: string) => {
    const res = await api.folders.remove(id);
    if (selectedFolderId && res.deletedFolderIds.includes(selectedFolderId)) {
      setSelectedFolderId(null);
    }
    await loadFolders();
    await loadFiles();
    showToast('Folder deleted', 'info', `${res.deletedFileCount} file(s) removed`);
  };

  const handleRenameFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    if (!renameValue.trim()) {
      setRenameError('File name is required.');
      return;
    }
    setBusy(true);
    setRenameError(null);
    try {
      await api.files.update(renameTarget.id, { name: renameValue.trim() });
      setRenameTarget(null);
      showToast('File renamed', 'success');
      await loadFiles();
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : 'Rename failed');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTarget) return;
    setBusy(true);
    try {
      if (moveCategory) {
        await api.files.update(moveTarget.id, {
          isKnowledgeItem: true,
          category: moveCategory,
          folderId: null,
        });
        showToast('Moved to Knowledge Centre', 'success', moveCategory);
      } else {
        await api.files.update(moveTarget.id, {
          isKnowledgeItem: false,
          category: null,
          folderId: moveFolderId || null,
        });
        showToast('File moved', 'success');
      }
      setMoveTarget(null);
      await loadFiles();
    } catch (err) {
      showToast('Move failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFile = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.files.remove(deleteTarget.id);
      if (previewFile?.id === deleteTarget.id) setPreviewFile(null);
      setDeleteTarget(null);
      showToast('File deleted', 'info');
      await loadFiles();
    } catch (err) {
      showToast('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const activeFolderName =
    breadcrumbs.length > 0 ? breadcrumbs[breadcrumbs.length - 1].name : 'My Files Root';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6" data-testid="files-view">
      {/* Left Folder Rail */}
      <aside className="lg:col-span-3 space-y-4">
        <FolderTree
          folders={folders}
          selectedFolderId={selectedFolderId}
          onSelectFolder={setSelectedFolderId}
          scope="files"
          rootLabel="All Root Files"
          onCreateFolder={handleCreateFolder}
          onRenameFolder={handleRenameFolder}
          onDeleteFolder={handleDeleteFolder}
        />

        <div className="nexus-glass rounded-nexus p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-text-secondary">Visible items</span>
            <span className="font-mono font-semibold text-text-primary">{files.length}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-secondary">Total size</span>
            <span className="font-mono font-semibold text-accent">{formatBytes(totalBytes)}</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <section className="lg:col-span-9 space-y-4 min-w-0">
        {/* Breadcrumbs + Scope Toggle */}
        <div className="nexus-glass rounded-nexus px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Folder breadcrumbs" className="flex items-center gap-1.5 text-xs flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedFolderId(null)}
              className={`font-medium transition-colors ${
                selectedFolderId === null ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              My Files
            </button>
            {breadcrumbs.map((crumb) => (
              <React.Fragment key={crumb.id}>
                <ChevronRight className="w-3.5 h-3.5 text-text-muted" />
                <button
                  type="button"
                  onClick={() => setSelectedFolderId(crumb.id)}
                  className={`font-medium transition-colors ${
                    crumb.id === selectedFolderId
                      ? 'text-accent'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {crumb.name}
                </button>
              </React.Fragment>
            ))}
          </nav>

          <div className="inline-flex rounded-lg bg-base p-0.5 border border-[var(--border-subtle)] text-xs">
            <button
              type="button"
              data-testid="files-scope-files"
              onClick={() => setScopeMode('files')}
              className={`px-3 py-1 rounded-md font-medium transition-colors ${
                scopeMode === 'files'
                  ? 'bg-[var(--accent-soft)] text-accent'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              My Files
            </button>
            <button
              type="button"
              data-testid="files-scope-toggle"
              onClick={() => setScopeMode('all')}
              className={`px-3 py-1 rounded-md font-medium transition-colors ${
                scopeMode === 'all'
                  ? 'bg-[var(--accent-soft)] text-accent'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              All Files
            </button>
          </div>
        </div>

        <UploadDropzone
          onUpload={handleUpload}
          uploading={uploading}
          targetLabel={activeFolderName}
        />

        {/* Search, Filter & Sort Toolbar */}
        <div className="nexus-glass rounded-nexus p-3.5 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-testid="files-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter files by name..."
              aria-label="Filter files by name"
              className="w-full pl-9 pr-3 py-2 rounded-lg text-xs sm:text-sm nexus-input"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="Filter by file type"
              data-testid="files-ext-filter"
              value={extFilter}
              onChange={(e) => setExtFilter(e.target.value)}
              className="px-3 py-2 rounded-lg text-xs nexus-input"
            >
              <option value="All">All formats</option>
              {ALLOWED_FILE_EXTENSIONS.map((ext) => (
                <option key={ext} value={ext}>
                  {ext}
                </option>
              ))}
            </select>

            <select
              aria-label="Sort files by"
              data-testid="files-sort-field"
              value={sortField}
              onChange={(e) => setSortField(e.target.value as 'date' | 'size' | 'name')}
              className="px-3 py-2 rounded-lg text-xs nexus-input"
            >
              <option value="date">Sort: Date</option>
              <option value="name">Sort: Name</option>
              <option value="size">Sort: Size</option>
            </select>

            <button
              type="button"
              data-testid="files-sort-order"
              onClick={() => setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}
              aria-label={`Sort order: ${sortOrder === 'asc' ? 'Ascending' : 'Descending'}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs border border-[var(--border-subtle)] bg-base text-text-secondary hover:text-text-primary"
            >
              <ArrowDownUp className="w-3.5 h-3.5" />
              <span className="font-mono uppercase">{sortOrder}</span>
            </button>
          </div>
        </div>

        {/* File Table */}
        {loading ? (
          <LoadingSkeleton rows={5} />
        ) : files.length === 0 ? (
          <EmptyState
            icon={FileIcon}
            title="No files in this view"
            description="Drop files above or select files from your computer to store them in NEXUS."
          />
        ) : (
          <div className="nexus-glass rounded-nexus overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] font-mono text-text-muted bg-base/50">
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-3">Format</th>
                    <th className="py-3 px-3">Size</th>
                    <th className="py-3 px-3 hidden md:table-cell">Location</th>
                    <th className="py-3 px-3 hidden sm:table-cell">Uploaded</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                  {files.map((file) => (
                    <tr
                      key={file.id}
                      data-testid={`file-row-${file.id}`}
                      className="hover:bg-elevated/40 transition-colors"
                    >
                      <td className="py-3 px-4 max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => setPreviewFile(file)}
                          className="font-medium text-text-primary hover:text-accent text-left truncate block w-full"
                          title={file.name}
                        >
                          {file.name}
                        </button>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <FormatBadge ext={file.ext} />
                      </td>
                      <td className="py-3 px-3 font-mono text-text-secondary whitespace-nowrap">
                        {formatBytes(file.sizeBytes)}
                      </td>
                      <td className="py-3 px-3 text-text-secondary hidden md:table-cell max-w-[180px] truncate">
                        {file.folderPath}
                      </td>
                      <td className="py-3 px-3 text-text-muted hidden sm:table-cell whitespace-nowrap">
                        {formatDateTime(file.createdAt)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            title="Preview or inspect"
                            aria-label={`Preview ${file.name}`}
                            data-testid={`file-preview-btn-${file.id}`}
                            onClick={() => setPreviewFile(file)}
                            className="p-1.5 rounded-lg text-text-secondary hover:text-accent hover:bg-elevated"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <a
                            href={api.files.downloadUrl(file.id)}
                            download={file.name}
                            title="Download file"
                            aria-label={`Download ${file.name}`}
                            className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-elevated"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                          <button
                            type="button"
                            title="Move or categorize"
                            aria-label={`Move ${file.name}`}
                            onClick={() => {
                              setMoveTarget(file);
                              setMoveFolderId(file.folderId ?? '');
                              setMoveCategory(file.category ?? '');
                            }}
                            className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-elevated"
                          >
                            <FolderInput className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Rename file"
                            aria-label={`Rename ${file.name}`}
                            data-testid={`file-rename-btn-${file.id}`}
                            onClick={() => {
                              setRenameTarget(file);
                              setRenameValue(file.name);
                              setRenameError(null);
                            }}
                            className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-elevated"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Delete file"
                            aria-label={`Delete ${file.name}`}
                            data-testid={`file-delete-btn-${file.id}`}
                            onClick={() => setDeleteTarget(file)}
                            className="p-1.5 rounded-lg text-text-secondary hover:text-danger hover:bg-elevated"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />

      {/* Rename File Modal */}
      <Modal
        isOpen={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename file"
        subtitle={
          renameTarget
            ? `Extension .${renameTarget.ext.toLowerCase()} is preserved automatically.`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRenameFileSubmit} className="space-y-4">
          <div>
            <label htmlFor="rename-file-input" className="block text-xs font-medium text-text-secondary mb-1.5">
              File name
            </label>
            <input
              id="rename-file-input"
              data-testid="rename-file-input"
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              autoFocus
              className="w-full px-3 py-2 rounded-lg text-sm nexus-input"
            />
          </div>
          {renameError && (
            <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2">
              {renameError}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRenameTarget(null)}
              className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-text-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="rename-file-submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg text-xs nexus-btn-primary"
            >
              {busy ? 'Saving...' : 'Save name'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Move / Categorize Modal */}
      <Modal
        isOpen={Boolean(moveTarget)}
        onClose={() => setMoveTarget(null)}
        title="Move or categorize file"
        subtitle={moveTarget?.name}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleMoveFileSubmit} className="space-y-4">
          <div>
            <label htmlFor="move-folder-select" className="block text-xs font-medium text-text-secondary mb-1.5">
              My Files folder
            </label>
            <select
              id="move-folder-select"
              value={moveFolderId}
              disabled={Boolean(moveCategory)}
              onChange={(e) => setMoveFolderId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg text-sm nexus-input disabled:opacity-50"
            >
              <option value="">My Files (Root)</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="move-category-select" className="block text-xs font-medium text-text-secondary mb-1.5">
              Or assign to Knowledge Centre category
            </label>
            <select
              id="move-category-select"
              value={moveCategory}
              onChange={(e) => setMoveCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-lg text-sm nexus-input"
            >
              <option value="">Keep in My Files</option>
              {KNOWLEDGE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMoveTarget(null)}
              className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-text-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg text-xs nexus-btn-primary">
              {busy ? 'Moving...' : 'Apply move'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteFile}
        busy={busy}
        title="Delete file"
        confirmLabel="Delete file"
        message={`Permanently delete "${deleteTarget?.name ?? ''}" from local storage?`}
      />
    </div>
  );
};
