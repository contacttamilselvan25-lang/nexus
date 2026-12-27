import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Columns2,
  Eye,
  FilePlus,
  FileText,
  Pin,
  PinOff,
  Save,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { EmptyState } from '../components/common/EmptyState';
import { LoadingSkeleton } from '../components/common/LoadingSkeleton';
import { MarkdownRenderer } from '../components/common/MarkdownRenderer';
import { FolderTree } from '../components/files/FolderTree';
import { useToast } from '../context/ToastContext';
import type { Folder, NavigationTarget, Note } from '../types/nexus';
import { formatRelativeTime } from '../utils/format';

interface NotesViewProps {
  navTarget?: NavigationTarget | null;
  onConsumeTarget?: () => void;
}

interface NoteDraft {
  noteId: string;
  title: string;
  description: string;
  category: string;
  tagsText: string;
  folderId: string | null;
  contentMd: string;
}

type EditorMode = 'write' | 'split' | 'preview';

const NOTE_CATEGORIES = [
  'General',
  'Research',
  'Academic',
  'Pharmaceutical',
  'Literature Review',
  'Protocol',
  'Meeting',
];

function toDraft(note: Note): NoteDraft {
  return {
    noteId: note.id,
    title: note.title,
    description: note.description,
    category: note.category,
    tagsText: note.tags.join(', '),
    folderId: note.folderId,
    contentMd: note.contentMd,
  };
}

function parseTags(tagsText: string): string[] {
  return Array.from(
    new Set(
      tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
}

export const NotesView: React.FC<NotesViewProps> = ({ navTarget, onConsumeTarget }) => {
  const { showToast } = useToast();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [tagFilter, setTagFilter] = useState('All');
  const [pinnedOnly, setPinnedOnly] = useState(false);

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [draft, setDraft] = useState<NoteDraft | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>('split');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [deleteTarget, setDeleteTarget] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);

  // Refs for noteId-keyed debounced auto-save without stale closures or cross-note leaks
  const timerRef = useRef<number | null>(null);
  const pendingDraftRef = useRef<NoteDraft | null>(null);
  const activeNoteIdRef = useRef<string | null>(null);

  const loadFolders = useCallback(async () => {
    const res = await api.folders.list({ scope: 'notes' });
    setFolders(res.folders);
  }, []);

  const loadNotes = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.notes.list({
        folderId: selectedFolderId ?? undefined,
        search: search.trim() || undefined,
        category: categoryFilter !== 'All' ? categoryFilter : undefined,
        tag: tagFilter !== 'All' ? tagFilter : undefined,
        pinnedOnly: pinnedOnly || undefined,
      });
      setNotes(res.notes);
    } catch (err) {
      showToast('Failed to load notes', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, pinnedOnly, search, selectedFolderId, showToast, tagFilter]);

  useEffect(() => {
    void loadFolders().catch(() => {});
  }, [loadFolders]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  const flushDraft = useCallback(async (payload: NoteDraft) => {
    if (!payload.title.trim()) return;
    setSaveState('saving');
    try {
      const res = await api.notes.update(payload.noteId, {
        title: payload.title.trim(),
        description: payload.description,
        category: payload.category.trim() || 'General',
        tags: parseTags(payload.tagsText),
        folderId: payload.folderId,
        contentMd: payload.contentMd,
      });
      setNotes((prev) =>
        prev
          .map((n) => (n.id === res.note.id ? res.note : n))
          .sort((a, b) => {
            if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
            return b.updatedAt.localeCompare(a.updatedAt);
          }),
      );
      if (activeNoteIdRef.current === payload.noteId) {
        setSaveState('saved');
      }
    } catch {
      if (activeNoteIdRef.current === payload.noteId) {
        setSaveState('error');
      }
    }
  }, []);

  const flushPendingSave = useCallback(async () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingDraftRef.current;
    pendingDraftRef.current = null;
    if (pending) {
      await flushDraft(pending);
    }
  }, [flushDraft]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      const pending = pendingDraftRef.current;
      pendingDraftRef.current = null;
      if (pending && pending.title.trim()) {
        void api.notes.update(pending.noteId, {
          title: pending.title.trim(),
          description: pending.description,
          category: pending.category.trim() || 'General',
          tags: parseTags(pending.tagsText),
          folderId: pending.folderId,
          contentMd: pending.contentMd,
        });
      }
    };
  }, []);

  const selectNote = useCallback(
    async (note: Note) => {
      if (activeNoteIdRef.current === note.id) return;
      await flushPendingSave();
      activeNoteIdRef.current = note.id;
      setSelectedNoteId(note.id);
      setDraft(toDraft(note));
      setSaveState('saved');
    },
    [flushPendingSave],
  );

  // Select first note automatically when list loads if none selected
  useEffect(() => {
    if (!selectedNoteId && notes.length > 0 && (!navTarget || navTarget.view !== 'notes')) {
      const first = notes[0];
      activeNoteIdRef.current = first.id;
      setSelectedNoteId(first.id);
      setDraft(toDraft(first));
      setSaveState('saved');
    }
  }, [navTarget, notes, selectedNoteId]);

  const handleCreateNote = useCallback(async () => {
    await flushPendingSave();
    setBusy(true);
    try {
      const res = await api.notes.create({
        title: 'Untitled Research Note',
        description: '',
        contentMd: '# Research Notes\n\nStart writing in Markdown...',
        folderId: selectedFolderId,
        category: categoryFilter !== 'All' ? categoryFilter : 'Research',
        tags: [],
      });
      setNotes((prev) => [res.note, ...prev]);
      activeNoteIdRef.current = res.note.id;
      setSelectedNoteId(res.note.id);
      setDraft(toDraft(res.note));
      setSaveState('saved');
      showToast('Note created', 'success');
    } catch (err) {
      showToast('Could not create note', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }, [categoryFilter, flushPendingSave, selectedFolderId, showToast]);

  useEffect(() => {
    if (!navTarget || navTarget.view !== 'notes') return;
    if (navTarget.folderId !== undefined) {
      setSelectedFolderId(navTarget.folderId ?? null);
    }
    if (navTarget.action === 'new-note') {
      void handleCreateNote();
    } else if (navTarget.itemId) {
      api.notes
        .get(navTarget.itemId)
        .then((res) => selectNote(res.note))
        .catch(() => {});
    }
    onConsumeTarget?.();
  }, [handleCreateNote, navTarget, onConsumeTarget, selectNote]);

  const updateDraftField = <K extends keyof NoteDraft>(field: K, value: NoteDraft[K]) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const updated: NoteDraft = { ...prev, [field]: value };
      pendingDraftRef.current = updated;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      setSaveState('saving');
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const payload = pendingDraftRef.current;
        if (payload && payload.noteId === updated.noteId) {
          pendingDraftRef.current = null;
          void flushDraft(payload);
        }
      }, 800);
      return updated;
    });
  };

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) ?? null,
    [notes, selectedNoteId],
  );

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const n of notes) {
      for (const t of n.tags) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [notes]);

  const recentlyEdited = useMemo(
    () => [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4),
    [notes],
  );

  const handleTogglePin = async (note: Note) => {
    try {
      const res = await api.notes.update(note.id, { isPinned: !note.isPinned });
      setNotes((prev) =>
        prev
          .map((n) => (n.id === res.note.id ? res.note : n))
          .sort((a, b) => {
            if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
            return b.updatedAt.localeCompare(a.updatedAt);
          }),
      );
      showToast(res.note.isPinned ? 'Note pinned' : 'Note unpinned', 'info');
    } catch (err) {
      showToast('Failed to update pin', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDeleteNote = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      if (timerRef.current !== null && pendingDraftRef.current?.noteId === deleteTarget.id) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        pendingDraftRef.current = null;
      }
      await api.notes.remove(deleteTarget.id);
      const remaining = notes.filter((n) => n.id !== deleteTarget.id);
      setNotes(remaining);
      if (selectedNoteId === deleteTarget.id) {
        const next = remaining[0] ?? null;
        activeNoteIdRef.current = next?.id ?? null;
        setSelectedNoteId(next?.id ?? null);
        setDraft(next ? toDraft(next) : null);
      }
      setDeleteTarget(null);
      showToast('Note deleted', 'info');
    } catch (err) {
      showToast('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateFolder = async (name: string, parentId: string | null) => {
    const res = await api.folders.create({ name, scope: 'notes', parentId });
    await loadFolders();
    setSelectedFolderId(res.folder.id);
    showToast('Folder created', 'success', res.folder.name);
  };

  const handleRenameFolder = async (id: string, name: string) => {
    await api.folders.update(id, { name });
    await loadFolders();
    await loadNotes();
    showToast('Folder renamed', 'success');
  };

  const handleDeleteFolder = async (id: string) => {
    const res = await api.folders.remove(id);
    if (selectedFolderId && res.deletedFolderIds.includes(selectedFolderId)) {
      setSelectedFolderId(null);
    }
    await loadFolders();
    await loadNotes();
    showToast('Folder deleted', 'info', 'Notes inside remain safely unfiled.');
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5" data-testid="notes-view">
      {/* Folders & Recently Edited */}
      <aside className="xl:col-span-3 space-y-4">
        <FolderTree
          folders={folders}
          selectedFolderId={selectedFolderId}
          onSelectFolder={(id) => {
            void flushPendingSave();
            setSelectedFolderId(id);
          }}
          scope="notes"
          rootLabel="All Notes"
          onCreateFolder={handleCreateFolder}
          onRenameFolder={handleRenameFolder}
          onDeleteFolder={handleDeleteFolder}
        />

        <div className="nexus-glass rounded-nexus p-3.5 space-y-2.5">
          <div className="text-xs font-display font-semibold text-text-primary">
            Recently Edited
          </div>
          {recentlyEdited.length === 0 ? (
            <p className="text-xs text-text-muted">No recent edits.</p>
          ) : (
            <div className="space-y-1.5">
              {recentlyEdited.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => void selectNote(n)}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-elevated/70 transition-colors"
                >
                  <div className="font-medium text-text-primary truncate">{n.title}</div>
                  <div className="text-[10px] font-mono text-text-muted">
                    {formatRelativeTime(n.updatedAt)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Note List & Filters */}
      <section className="xl:col-span-3 space-y-3">
        <div className="nexus-glass rounded-nexus p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-text-primary">Notes</h2>
            <button
              type="button"
              data-testid="note-create-btn"
              disabled={busy}
              onClick={() => void handleCreateNote()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs nexus-btn-primary"
            >
              <FilePlus className="w-3.5 h-3.5" />
              <span>New note</span>
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-testid="notes-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notes..."
              aria-label="Search notes"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs nexus-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg text-xs nexus-input"
            >
              <option value="All">All categories</option>
              {NOTE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by tag"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg text-xs nexus-input"
            >
              <option value="All">All tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-text-secondary cursor-pointer select-none">
            <input
              type="checkbox"
              checked={pinnedOnly}
              onChange={(e) => setPinnedOnly(e.target.checked)}
              className="accent-[var(--accent)] rounded"
            />
            <span>Pinned notes only</span>
          </label>
        </div>

        <div className="space-y-2 max-h-[64vh] overflow-y-auto pr-0.5">
          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : notes.length === 0 ? (
            <EmptyState
              compact
              icon={FileText}
              title="No matching notes"
              description="Create a new academic or research note with Markdown formatting."
              actionLabel="New note"
              onAction={() => void handleCreateNote()}
            />
          ) : (
            notes.map((note) => {
              const active = note.id === selectedNoteId;
              return (
                <button
                  key={note.id}
                  type="button"
                  data-testid={`note-list-item-${note.id}`}
                  onClick={() => void selectNote(note)}
                  className={`w-full text-left p-3.5 rounded-nexus border transition-all ${
                    active
                      ? 'nexus-glass-elevated border-[var(--border-glow)] shadow-glow'
                      : 'nexus-glass hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-xs sm:text-sm text-text-primary line-clamp-1">
                      {note.title}
                    </div>
                    {note.isPinned && <Pin className="w-3.5 h-3.5 text-accent shrink-0" />}
                  </div>
                  {note.description && (
                    <p className="mt-1 text-[11px] text-text-secondary line-clamp-2">
                      {note.description}
                    </p>
                  )}
                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] font-mono text-text-muted">
                    <span>{note.category}</span>
                    <span>{formatRelativeTime(note.updatedAt)}</span>
                  </div>
                  {note.tags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {note.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="px-1.5 py-0.5 rounded bg-base border border-[var(--border-subtle)] text-[10px] font-mono text-text-secondary"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Markdown Note Editor */}
      <section className="xl:col-span-6">
        {!draft || !selectedNote ? (
          <EmptyState
            icon={FileText}
            title="Select or create a note"
            description="Write long-form academic notes, literature summaries, and lab protocols with live Markdown preview."
            actionLabel="Create first note"
            onAction={() => void handleCreateNote()}
          />
        ) : (
          <div className="nexus-glass rounded-nexus p-4 sm:p-5 space-y-4">
            {/* Top Editor Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2 text-xs">
                <span
                  data-testid="note-save-status"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[11px] border ${
                    saveState === 'saving'
                      ? 'bg-warning/10 text-warning border-warning/30'
                      : saveState === 'error'
                        ? 'bg-danger/10 text-danger border-danger/30'
                        : 'bg-[var(--accent-soft)] text-accent border-[var(--border-glow)]'
                  }`}
                >
                  {saveState === 'saved' && <Check className="w-3 h-3" />}
                  {saveState === 'saving'
                    ? 'Saving...'
                    : saveState === 'error'
                      ? 'Save error'
                      : 'Saved'}
                </span>
                <button
                  type="button"
                  data-testid="note-manual-save"
                  onClick={() => void flushPendingSave()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-text-secondary hover:text-text-primary hover:bg-elevated"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <div className="inline-flex rounded-lg bg-base p-0.5 border border-[var(--border-subtle)] text-xs">
                  <button
                    type="button"
                    onClick={() => setEditorMode('write')}
                    className={`px-2.5 py-1 rounded-md ${
                      editorMode === 'write'
                        ? 'bg-[var(--accent-soft)] text-accent'
                        : 'text-text-secondary'
                    }`}
                  >
                    Write
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorMode('split')}
                    className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-md ${
                      editorMode === 'split'
                        ? 'bg-[var(--accent-soft)] text-accent'
                        : 'text-text-secondary'
                    }`}
                  >
                    <Columns2 className="w-3 h-3" />
                    Split
                  </button>
                  <button
                    type="button"
                    data-testid="note-preview-tab"
                    onClick={() => setEditorMode('preview')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md ${
                      editorMode === 'preview'
                        ? 'bg-[var(--accent-soft)] text-accent'
                        : 'text-text-secondary'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    Preview
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="note-pin-btn"
                  onClick={() => void handleTogglePin(selectedNote)}
                  title={selectedNote.isPinned ? 'Unpin note' : 'Pin note'}
                  aria-label={selectedNote.isPinned ? 'Unpin note' : 'Pin note'}
                  className={`p-2 rounded-lg border transition-colors ${
                    selectedNote.isPinned
                      ? 'bg-[var(--accent-soft)] border-[var(--border-glow)] text-accent'
                      : 'border-[var(--border-subtle)] text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {selectedNote.isPinned ? (
                    <PinOff className="w-4 h-4" />
                  ) : (
                    <Pin className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  data-testid="note-delete-btn"
                  onClick={() => setDeleteTarget(selectedNote)}
                  title="Delete note"
                  aria-label="Delete note"
                  className="p-2 rounded-lg border border-[var(--border-subtle)] text-text-secondary hover:text-danger hover:border-danger/40"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Metadata Fields */}
            <div className="space-y-3">
              <input
                type="text"
                data-testid="note-title-input"
                aria-label="Note title"
                value={draft.title}
                onChange={(e) => updateDraftField('title', e.target.value)}
                placeholder="Note title..."
                className="w-full px-3 py-2 rounded-lg font-display text-base font-semibold nexus-input"
              />
              <input
                type="text"
                data-testid="note-description-input"
                aria-label="Note description"
                value={draft.description}
                onChange={(e) => updateDraftField('description', e.target.value)}
                placeholder="Short summary or abstract..."
                className="w-full px-3 py-1.5 rounded-lg text-xs nexus-input"
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  aria-label="Note category"
                  value={draft.category}
                  onChange={(e) => updateDraftField('category', e.target.value)}
                  className="px-3 py-1.5 rounded-lg text-xs nexus-input"
                >
                  {NOTE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Note folder"
                  value={draft.folderId ?? ''}
                  onChange={(e) => updateDraftField('folderId', e.target.value || null)}
                  className="px-3 py-1.5 rounded-lg text-xs nexus-input"
                >
                  <option value="">Unfiled (Root)</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>

                <div className="relative">
                  <Tag className="w-3.5 h-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    data-testid="note-tags-input"
                    aria-label="Note tags"
                    value={draft.tagsText}
                    onChange={(e) => updateDraftField('tagsText', e.target.value)}
                    placeholder="tags, comma, separated"
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg text-xs nexus-input"
                  />
                </div>
              </div>
            </div>

            {/* Markdown Editor / Preview Pane */}
            <div
              className={`grid gap-4 ${
                editorMode === 'split' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {editorMode !== 'preview' && (
                <textarea
                  data-testid="note-content-input"
                  aria-label="Markdown content"
                  value={draft.contentMd}
                  onChange={(e) => updateDraftField('contentMd', e.target.value)}
                  rows={16}
                  placeholder="# Heading&#10;&#10;Write your research note in Markdown..."
                  className="w-full p-3.5 rounded-xl font-mono text-xs sm:text-sm nexus-input resize-y min-h-[340px]"
                />
              )}

              {editorMode !== 'write' && (
                <div
                  data-testid="note-markdown-preview"
                  className="p-4 rounded-xl bg-base/60 border border-[var(--border-subtle)] min-h-[340px] max-h-[520px] overflow-y-auto"
                >
                  <MarkdownRenderer
                    content={draft.contentMd}
                    emptyPlaceholder="Markdown preview will appear here as you type."
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteNote}
        busy={busy}
        title="Delete note"
        confirmLabel="Delete note"
        message={`Permanently delete note "${deleteTarget?.title ?? ''}"?`}
      />
    </div>
  );
};
