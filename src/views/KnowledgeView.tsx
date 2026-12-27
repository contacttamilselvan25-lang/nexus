import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  Edit3,
  Eye,
  FileCode2,
  FlaskConical,
  GraduationCap,
  Image as ImageIcon,
  Library,
  Search,
  Trash2,
  UserCheck,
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
  type KnowledgeCategory,
  type NavigationTarget,
} from '../types/nexus';
import { formatBytes, formatDateTime } from '../utils/format';

interface KnowledgeViewProps {
  navTarget?: NavigationTarget | null;
  onConsumeTarget?: () => void;
}

const CATEGORY_ICONS: Record<KnowledgeCategory, React.FC<{ className?: string }>> = {
  'Academic Documents': GraduationCap,
  'Research Papers': BookOpen,
  'Pharmaceutical References': FlaskConical,
  'Study Materials': Library,
  'Personal Documents': UserCheck,
  'Technical Documentation': FileCode2,
  'Images & Media': ImageIcon,
};

export const KnowledgeView: React.FC<KnowledgeViewProps> = ({ navTarget, onConsumeTarget }) => {
  const { showToast } = useToast();
  const [selectedCategory, setSelectedCategory] = useState<KnowledgeCategory>(
    KNOWLEDGE_CATEGORIES[0],
  );
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [items, setItems] = useState<FileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  const [search, setSearch] = useState('');
  const [extFilter, setExtFilter] = useState('All');
  const [previewFile, setPreviewFile] = useState<FileRecord | null>(null);
  const [renameTarget, setRenameTarget] = useState<FileRecord | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FileRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const loadFolders = useCallback(async () => {
    const res = await api.folders.list({ scope: 'knowledge', category: selectedCategory });
    setFolders(res.folders);
  }, [selectedCategory]);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.files.list({
        scope: 'knowledge',
        category: selectedCategory,
        folderId: selectedFolderId ?? (search || extFilter !== 'All' ? 'all' : 'root'),
        search: search.trim() || undefined,
        ext: extFilter !== 'All' ? extFilter : undefined,
        sort: 'date',
        order: 'desc',
      });
      setItems(res.files);
    } catch (err) {
      showToast(
        'Failed to load knowledge items',
        'error',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  }, [extFilter, search, selectedCategory, selectedFolderId, showToast]);

  useEffect(() => {
    void loadFolders().catch(() => {});
  }, [loadFolders]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  useEffect(() => {
    if (!navTarget || navTarget.view !== 'knowledge') return;
    if (
      navTarget.category &&
      (KNOWLEDGE_CATEGORIES as readonly string[]).includes(navTarget.category)
    ) {
      setSelectedCategory(navTarget.category as KnowledgeCategory);
    }
    if (navTarget.folderId !== undefined) {
      setSelectedFolderId(navTarget.folderId ?? null);
    }
    if (navTarget.itemId && navTarget.openPreview) {
      api.files
        .list({ scope: 'knowledge', folderId: 'all' })
        .then((res) => {
          const found = res.files.find((f) => f.id === navTarget.itemId);
          if (found) setPreviewFile(found);
        })
        .catch(() => {});
    }
    onConsumeTarget?.();
  }, [navTarget, onConsumeTarget]);

  const handleSelectCategory = (cat: KnowledgeCategory) => {
    setSelectedCategory(cat);
    setSelectedFolderId(null);
  };

  const handleUpload = async (files: File[]) => {
    setUploading(true);
    try {
      const res = await api.files.upload({
        files,
        folderId: selectedFolderId,
        category: selectedCategory,
        isKnowledgeItem: true,
      });
      showToast(
        `Added ${res.files.length} item${res.files.length === 1 ? '' : 's'} to ${selectedCategory}`,
        'success',
      );
      await loadItems();
    } catch (err) {
      showToast('Upload failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  };

  const handleCreateFolder = async (name: string, parentId: string | null) => {
    const res = await api.folders.create({
      name,
      scope: 'knowledge',
      category: selectedCategory,
      parentId,
    });
    await loadFolders();
    setSelectedFolderId(res.folder.id);
    showToast('Knowledge folder created', 'success', res.folder.name);
  };

  const handleRenameFolder = async (id: string, name: string) => {
    await api.folders.update(id, { name });
    await loadFolders();
    await loadItems();
    showToast('Folder renamed', 'success');
  };

  const handleDeleteFolder = async (id: string) => {
    const res = await api.folders.remove(id);
    if (selectedFolderId && res.deletedFolderIds.includes(selectedFolderId)) {
      setSelectedFolderId(null);
    }
    await loadFolders();
    await loadItems();
    showToast('Folder deleted', 'info', `${res.deletedFileCount} file(s) removed`);
  };

  const handleRenameFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) {
      setRenameError('Name is required.');
      return;
    }
    setBusy(true);
    setRenameError(null);
    try {
      await api.files.update(renameTarget.id, { name: renameValue.trim() });
      setRenameTarget(null);
      showToast('Item renamed', 'success');
      await loadItems();
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : 'Rename failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRecategorize = async (file: FileRecord, nextCategory: KnowledgeCategory) => {
    try {
      await api.files.update(file.id, {
        isKnowledgeItem: true,
        category: nextCategory,
        folderId: null,
      });
      showToast('Moved category', 'success', nextCategory);
      await loadItems();
    } catch (err) {
      showToast('Move failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDeleteFile = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.files.remove(deleteTarget.id);
      if (previewFile?.id === deleteTarget.id) setPreviewFile(null);
      setDeleteTarget(null);
      showToast('Knowledge item deleted', 'info');
      await loadItems();
    } catch (err) {
      showToast('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="knowledge-view">
      {/* 7 Fixed Categories */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
        {KNOWLEDGE_CATEGORIES.map((category) => {
          const Icon = CATEGORY_ICONS[category];
          const active = selectedCategory === category;
          return (
            <button
              key={category}
              type="button"
              data-testid={`knowledge-cat-${category}`}
              onClick={() => handleSelectCategory(category)}
              className={`p-3 rounded-nexus border text-left transition-all flex items-center xl:flex-col xl:items-start gap-2.5 ${
                active
                  ? 'nexus-glass-elevated border-[var(--border-glow)] shadow-glow text-accent'
                  : 'nexus-glass text-text-secondary hover:text-text-primary hover:border-[var(--border-strong)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="text-xs font-medium leading-snug">{category}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <aside className="lg:col-span-3">
          <FolderTree
            folders={folders}
            selectedFolderId={selectedFolderId}
            onSelectFolder={setSelectedFolderId}
            scope="knowledge"
            category={selectedCategory}
            rootLabel={selectedCategory}
            onCreateFolder={handleCreateFolder}
            onRenameFolder={handleRenameFolder}
            onDeleteFolder={handleDeleteFolder}
          />
        </aside>

        <section className="lg:col-span-9 space-y-4 min-w-0">
          <UploadDropzone
            onUpload={handleUpload}
            uploading={uploading}
            targetLabel={
              selectedFolderId
                ? folders.find((f) => f.id === selectedFolderId)?.name ?? selectedCategory
                : selectedCategory
            }
          />

          <div className="nexus-glass rounded-nexus p-3.5 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search within ${selectedCategory}...`}
                aria-label="Search knowledge items"
                className="w-full pl-9 pr-3 py-2 rounded-lg text-xs sm:text-sm nexus-input"
              />
            </div>

            <select
              aria-label="Filter by format"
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
          </div>

          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title={`No items in ${selectedCategory}`}
              description="Upload reference papers, study guides, technical docs, or media directly into this category."
            />
          ) : (
            <div className="nexus-glass rounded-nexus overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[11px] font-mono text-text-muted bg-base/50">
                      <th className="py-3 px-4">Document</th>
                      <th className="py-3 px-3">Format</th>
                      <th className="py-3 px-3">Size</th>
                      <th className="py-3 px-3 hidden md:table-cell">Category</th>
                      <th className="py-3 px-3 hidden sm:table-cell">Uploaded</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                    {items.map((file) => (
                      <tr key={file.id} className="hover:bg-elevated/40 transition-colors">
                        <td className="py-3 px-4 max-w-[240px]">
                          <button
                            type="button"
                            onClick={() => setPreviewFile(file)}
                            className="font-medium text-text-primary hover:text-accent text-left truncate block w-full"
                          >
                            {file.name}
                          </button>
                          <div className="text-[11px] text-text-muted truncate">
                            {file.folderPath}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <FormatBadge ext={file.ext} />
                        </td>
                        <td className="py-3 px-3 font-mono text-text-secondary whitespace-nowrap">
                          {formatBytes(file.sizeBytes)}
                        </td>
                        <td className="py-3 px-3 hidden md:table-cell">
                          <select
                            aria-label={`Change category for ${file.name}`}
                            value={file.category ?? selectedCategory}
                            onChange={(e) =>
                              void handleRecategorize(file, e.target.value as KnowledgeCategory)
                            }
                            className="px-2 py-1 rounded text-[11px] nexus-input"
                          >
                            {KNOWLEDGE_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-3 text-text-muted hidden sm:table-cell whitespace-nowrap">
                          {formatDateTime(file.createdAt)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewFile(file)}
                              aria-label={`Preview ${file.name}`}
                              className="p-1.5 rounded-lg text-text-secondary hover:text-accent hover:bg-elevated"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <a
                              href={api.files.downloadUrl(file.id)}
                              download={file.name}
                              aria-label={`Download ${file.name}`}
                              className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-elevated"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                setRenameTarget(file);
                                setRenameValue(file.name);
                                setRenameError(null);
                              }}
                              aria-label={`Rename ${file.name}`}
                              className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-elevated"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(file)}
                              aria-label={`Delete ${file.name}`}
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
      </div>

      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />

      <Modal
        isOpen={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename item"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRenameFileSubmit} className="space-y-4">
          <input
            type="text"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            autoFocus
            className="w-full px-3 py-2 rounded-lg text-sm nexus-input"
          />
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
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg text-xs nexus-btn-primary">
              {busy ? 'Saving...' : 'Save name'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteFile}
        busy={busy}
        title="Delete knowledge item"
        confirmLabel="Delete item"
        message={`Permanently delete "${deleteTarget?.name ?? ''}"?`}
      />
    </div>
  );
};
