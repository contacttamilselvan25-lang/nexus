import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Edit3,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  Trash2,
} from 'lucide-react';
import type { Folder, FolderScope } from '../../types/nexus';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { Modal } from '../common/Modal';

interface FolderTreeProps {
  folders: Folder[];
  selectedFolderId: string | null;
  onSelectFolder: (folderId: string | null) => void;
  scope: FolderScope;
  category?: string | null;
  rootLabel?: string;
  onCreateFolder: (name: string, parentId: string | null) => Promise<void>;
  onRenameFolder: (id: string, name: string) => Promise<void>;
  onDeleteFolder: (id: string) => Promise<void>;
}

export const FolderTree: React.FC<FolderTreeProps> = ({
  folders,
  selectedFolderId,
  onSelectFolder,
  scope,
  rootLabel = 'Root',
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [createOpen, setCreateOpen] = useState(false);
  const [createParentId, setCreateParentId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [renameTarget, setRenameTarget] = useState<Folder | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Folder | null>(null);
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const childrenMap = useMemo(() => {
    const map = new Map<string | null, Folder[]>();
    for (const folder of folders) {
      const key = folder.parentId ?? null;
      const list = map.get(key) ?? [];
      list.push(folder);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return map;
  }, [folders]);

  const openCreateModal = (parentId: string | null) => {
    setCreateParentId(parentId);
    setNewName('');
    setModalError(null);
    setCreateOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setModalError('Folder name is required.');
      return;
    }
    setBusy(true);
    setModalError(null);
    try {
      await onCreateFolder(trimmed, createParentId);
      if (createParentId) {
        setExpanded((prev) => ({ ...prev, [createParentId]: true }));
      }
      setCreateOpen(false);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to create folder');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setModalError('Folder name is required.');
      return;
    }
    setBusy(true);
    setModalError(null);
    try {
      await onRenameFolder(renameTarget.id, trimmed);
      setRenameTarget(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to rename folder');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await onDeleteFolder(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const renderNodes = (parentId: string | null, depth: number): React.ReactNode => {
    const items = childrenMap.get(parentId) ?? [];
    if (items.length === 0) return null;

    return items.map((folder) => {
      const hasChildren = (childrenMap.get(folder.id)?.length ?? 0) > 0;
      const isExpanded = expanded[folder.id] ?? true;
      const isSelected = selectedFolderId === folder.id;

      return (
        <div key={folder.id}>
          <div
            className={`group flex items-center gap-1 rounded-lg pr-1.5 py-1 transition-colors ${
              isSelected
                ? 'bg-[var(--accent-soft)] text-accent border border-[var(--border-glow)]'
                : 'text-text-secondary hover:text-text-primary hover:bg-elevated/60 border border-transparent'
            }`}
            style={{ paddingLeft: `${depth * 14 + 6}px` }}
          >
            <button
              type="button"
              onClick={() => setExpanded((prev) => ({ ...prev, [folder.id]: !isExpanded }))}
              aria-label={isExpanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
              className={`p-0.5 rounded hover:bg-elevated ${hasChildren ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              data-testid={`folder-item-${folder.id}`}
              onClick={() => onSelectFolder(folder.id)}
              className="flex-1 min-w-0 flex items-center gap-2 py-1 text-left text-xs font-medium"
            >
              {isSelected ? (
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-accent" />
              ) : (
                <FolderIcon className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{folder.name}</span>
            </button>

            <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                title="New subfolder"
                aria-label={`New subfolder inside ${folder.name}`}
                onClick={() => openCreateModal(folder.id)}
                className="p-1 rounded hover:bg-elevated text-text-muted hover:text-accent"
              >
                <FolderPlus className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="Rename folder"
                aria-label={`Rename ${folder.name}`}
                onClick={() => {
                  setRenameTarget(folder);
                  setRenameValue(folder.name);
                  setModalError(null);
                }}
                className="p-1 rounded hover:bg-elevated text-text-muted hover:text-text-primary"
              >
                <Edit3 className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="Delete folder"
                aria-label={`Delete ${folder.name}`}
                onClick={() => setDeleteTarget(folder)}
                className="p-1 rounded hover:bg-elevated text-text-muted hover:text-danger"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
          {hasChildren && isExpanded && renderNodes(folder.id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="nexus-glass rounded-nexus p-3.5 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
        <span className="text-xs font-display font-semibold tracking-wide text-text-primary">
          Folders
        </span>
        <button
          type="button"
          data-testid={`folder-create-btn-${scope}`}
          onClick={() => openCreateModal(selectedFolderId)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[var(--accent-soft)] text-accent border border-[var(--border-glow)] hover:brightness-110 transition-all"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>New</span>
        </button>
      </div>

      <div className="space-y-0.5 max-h-[340px] overflow-y-auto pr-0.5">
        <button
          type="button"
          data-testid={`folder-root-${scope}`}
          onClick={() => onSelectFolder(null)}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
            selectedFolderId === null
              ? 'bg-[var(--accent-soft)] text-accent border border-[var(--border-glow)]'
              : 'text-text-secondary hover:text-text-primary hover:bg-elevated/60 border border-transparent'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{rootLabel}</span>
        </button>

        {renderNodes(null, 0)}
      </div>

      {/* Create folder modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create folder"
        subtitle={
          createParentId
            ? `Inside "${folders.find((f) => f.id === createParentId)?.name ?? 'Folder'}"`
            : `Top-level in ${rootLabel}`
        }
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div>
            <label htmlFor="new-folder-name" className="block text-xs font-medium text-text-secondary mb-1.5">
              Folder name
            </label>
            <input
              id="new-folder-name"
              data-testid="folder-name-input"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Clinical Trials 2026"
              autoFocus
              className="w-full px-3 py-2 rounded-lg text-sm nexus-input"
            />
          </div>
          {modalError && (
            <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2">
              {modalError}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-text-secondary hover:text-text-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="folder-create-submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg text-xs nexus-btn-primary"
            >
              {busy ? 'Creating...' : 'Create folder'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Rename folder modal */}
      <Modal
        isOpen={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename folder"
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleRenameSubmit} className="space-y-4">
          <div>
            <label htmlFor="rename-folder-input" className="block text-xs font-medium text-text-secondary mb-1.5">
              New folder name
            </label>
            <input
              id="rename-folder-input"
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              autoFocus
              className="w-full px-3 py-2 rounded-lg text-sm nexus-input"
            />
          </div>
          {modalError && (
            <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2">
              {modalError}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRenameTarget(null)}
              className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-text-secondary hover:text-text-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg text-xs nexus-btn-primary"
            >
              {busy ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete folder confirm */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        busy={busy}
        title="Delete folder"
        confirmLabel="Delete folder"
        message={
          scope === 'notes'
            ? `Delete folder "${deleteTarget?.name ?? ''}" and any subfolders? Contained notes will stay intact and become unfiled.`
            : `Delete folder "${deleteTarget?.name ?? ''}" and all subfolders and files inside it? This removes those files from local storage.`
        }
      />
    </div>
  );
};
