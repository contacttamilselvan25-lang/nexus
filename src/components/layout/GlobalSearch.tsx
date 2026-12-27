import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckSquare,
  File,
  FileText,
  Folder,
  FolderKanban,
  Search,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import type { NavigationTarget, SearchHit, SearchResponse } from '../../types/nexus';

interface GlobalSearchProps {
  onNavigate: (target: NavigationTarget) => void;
}

export const GlobalSearch: React.FC<GlobalSearchProps> = ({ onNavigate }) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResponse['results'] | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.search.query(trimmed);
        if (!cancelled) {
          setResults(res.results);
          setOpen(true);
        }
      } catch {
        if (!cancelled) setResults(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const groups = useMemo(() => {
    if (!results) return [];
    return [
      { key: 'files', label: 'Files', items: results.files, Icon: File },
      { key: 'folders', label: 'Folders', items: results.folders, Icon: Folder },
      { key: 'notes', label: 'Notes', items: results.notes, Icon: FileText },
      { key: 'projects', label: 'Projects', items: results.projects, Icon: FolderKanban },
      { key: 'tasks', label: 'Tasks', items: results.tasks, Icon: CheckSquare },
    ].filter((g) => g.items.length > 0);
  }, [results]);

  const handleSelectHit = (groupKey: string, hit: SearchHit) => {
    setOpen(false);
    setQuery('');

    if (groupKey === 'files') {
      onNavigate({
        view: hit.isKnowledgeItem || hit.view === 'knowledge' ? 'knowledge' : 'files',
        itemId: hit.id,
        folderId: hit.folderId ?? null,
        category: hit.category ?? null,
        openPreview: true,
      });
    } else if (groupKey === 'folders') {
      const view =
        hit.scope === 'notes'
          ? 'notes'
          : hit.scope === 'knowledge' || hit.view === 'knowledge'
            ? 'knowledge'
            : 'files';
      onNavigate({
        view,
        folderId: hit.id,
        category: hit.category ?? null,
      });
    } else if (groupKey === 'notes') {
      onNavigate({
        view: 'notes',
        itemId: hit.id,
        folderId: hit.folderId ?? null,
      });
    } else if (groupKey === 'projects') {
      onNavigate({
        view: 'projects',
        projectId: hit.id,
      });
    } else if (groupKey === 'tasks') {
      onNavigate({
        view: 'projects',
        projectId: hit.projectId ?? hit.id,
        itemId: hit.id,
      });
    }
  };

  return (
    <div ref={containerRef} className="relative flex-1 max-w-md">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-text-muted absolute left-3 pointer-events-none" />
        <input
          ref={inputRef}
          type="search"
          data-testid="global-search-input"
          aria-label="Global search"
          value={query}
          onFocus={() => {
            if (query.trim()) setOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim()) setOpen(true);
          }}
          placeholder="Search files, folders, notes, projects, tasks..."
          className="w-full pl-9 pr-16 py-2 rounded-xl text-xs sm:text-sm nexus-input"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults(null);
              setOpen(false);
            }}
            aria-label="Clear search"
            className="absolute right-2.5 p-1 rounded text-text-muted hover:text-text-primary"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <kbd className="hidden sm:inline-block absolute right-2.5 px-1.5 py-0.5 rounded text-[10px] font-mono text-text-muted bg-elevated border border-[var(--border-subtle)]">
            Ctrl+K
          </kbd>
        )}
      </div>

      {open && query.trim().length > 0 && (
        <div
          data-testid="global-search-results"
          className="absolute left-0 right-0 mt-2 nexus-glass-elevated rounded-xl shadow-glass border border-[var(--border-strong)] max-h-[70vh] overflow-y-auto z-50"
        >
          {loading && (
            <div className="px-4 py-3 text-xs text-text-secondary">Searching workspace...</div>
          )}

          {!loading && groups.length === 0 && (
            <div className="px-4 py-5 text-center text-xs text-text-secondary">
              No matching files, folders, notes, projects, or tasks for "{query.trim()}".
            </div>
          )}

          {!loading &&
            groups.map((group) => {
              const Icon = group.Icon;
              return (
                <div key={group.key} className="py-1.5 border-b last:border-b-0 border-[var(--border-subtle)]">
                  <div className="px-3.5 py-1 flex items-center gap-1.5 text-[11px] font-mono text-text-muted">
                    <Icon className="w-3.5 h-3.5 text-accent" />
                    <span>{group.label}</span>
                  </div>
                  {group.items.map((hit) => (
                    <button
                      key={`${group.key}-${hit.id}`}
                      type="button"
                      data-testid={`search-hit-${group.key}-${hit.id}`}
                      onClick={() => handleSelectHit(group.key, hit)}
                      className="w-full px-3.5 py-2 text-left hover:bg-[var(--accent-soft)] transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-text-primary truncate">
                          {hit.title}
                        </div>
                        <div className="text-[11px] text-text-secondary truncate">
                          {hit.subtitle}
                        </div>
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-mono text-accent">
                        {hit.view === 'knowledge' && <BookOpen className="w-3 h-3" />}
                        {hit.view}
                      </span>
                    </button>
                  ))}
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
};
