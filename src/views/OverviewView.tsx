import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  FilePlus,
  FileText,
  FolderKanban,
  HardDrive,
  Plus,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { EmptyState } from '../components/common/EmptyState';
import { LoadingSkeleton } from '../components/common/LoadingSkeleton';
import { FormatBadge, ProjectStatusBadge } from '../components/common/StatusBadge';
import { FilePreviewModal } from '../components/files/FilePreviewModal';
import { useAuth } from '../context/AuthContext';
import type { FileRecord, NavigationTarget, OverviewResponse } from '../types/nexus';
import { formatBytes, formatDateShort, formatRelativeTime } from '../utils/format';

interface OverviewViewProps {
  onNavigate: (target: NavigationTarget) => void;
}

const GROUP_COLORS = [
  'bg-accent',
  'bg-info',
  'bg-warning',
  'bg-purple-400',
  'bg-emerald-400',
  'bg-text-muted',
];

export const OverviewView: React.FC<OverviewViewProps> = ({ onNavigate }) => {
  const { profile } = useAuth();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<FileRecord | null>(null);
  const [now, setNow] = useState(() => new Date());

  const loadOverview = useCallback(async () => {
    try {
      setError(null);
      const res = await api.overview.get();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-32 rounded-nexus bg-elevated/60 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-nexus bg-elevated/60 animate-pulse" />
          ))}
        </div>
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <EmptyState
        icon={HardDrive}
        title="Unable to load overview"
        description={error ?? 'Dashboard metrics could not be retrieved from the local server.'}
        actionLabel="Retry"
        onAction={() => {
          setLoading(true);
          void loadOverview();
        }}
      />
    );
  }

  const totalStorage = Math.max(data.stats.totalStorageBytes, 1);

  return (
    <div className="space-y-6" data-testid="overview-view">
      {/* Welcome & Live Clock Banner */}
      <section className="nexus-glass rounded-nexus p-5 sm:p-6 border border-[var(--border-glow)] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div>
          <p className="font-mono text-xs text-accent">NEXUS LOCAL WORKSPACE</p>
          <h2 className="mt-1 font-display text-xl sm:text-2xl font-bold text-text-primary">
            Welcome back, {profile?.displayName ?? 'Operator'}
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-text-secondary max-w-2xl">
            All files, research notes, and project trackers are stored locally on this machine.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 shrink-0">
          <div className="px-4 py-2.5 rounded-xl bg-base/70 border border-[var(--border-subtle)]">
            <div className="font-mono text-sm font-semibold text-text-primary" data-testid="overview-live-time">
              {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
            <div className="text-[11px] text-text-secondary" data-testid="overview-live-date">
              {now.toLocaleDateString(undefined, {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="shortcut-upload-file"
              onClick={() => onNavigate({ view: 'files', action: 'upload' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs nexus-btn-primary"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload File</span>
            </button>
            <button
              type="button"
              data-testid="shortcut-new-note"
              onClick={() => onNavigate({ view: 'notes', action: 'new-note' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-elevated text-text-primary border border-[var(--border-subtle)] hover:border-[var(--border-glow)] transition-colors"
            >
              <FilePlus className="w-3.5 h-3.5 text-accent" />
              <span>New Note</span>
            </button>
            <button
              type="button"
              data-testid="shortcut-new-project"
              onClick={() => onNavigate({ view: 'projects', action: 'new-project' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-elevated text-text-primary border border-[var(--border-subtle)] hover:border-[var(--border-glow)] transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-accent" />
              <span>New Project</span>
            </button>
            <button
              type="button"
              data-testid="shortcut-knowledge"
              onClick={() => onNavigate({ view: 'knowledge' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-elevated text-text-primary border border-[var(--border-subtle)] hover:border-[var(--border-glow)] transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-accent" />
              <span>Knowledge Centre</span>
            </button>
          </div>
        </div>
      </section>

      {/* KPI Metrics */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-label="Workspace metrics">
        <button
          type="button"
          onClick={() => onNavigate({ view: 'files' })}
          className="text-left nexus-glass rounded-nexus p-5 hover:border-[var(--border-glow)] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Total Uploaded Files</span>
            <ArrowUpRight className="w-4 h-4 text-accent" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-text-primary" data-testid="kpi-total-files">
            {data.stats.totalFiles}
          </div>
          <div className="mt-1 text-[11px] text-text-muted">
            {data.stats.totalFolders} folders · {data.stats.knowledgeItems} in Knowledge Centre
          </div>
        </button>

        <div className="nexus-glass rounded-nexus p-5">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Total Storage Used</span>
            <HardDrive className="w-4 h-4 text-accent" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-text-primary" data-testid="kpi-total-storage">
            {formatBytes(data.stats.totalStorageBytes)}
          </div>
          <div className="mt-1 text-[11px] text-text-muted">Persisted in local disk vault</div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate({ view: 'notes' })}
          className="text-left nexus-glass rounded-nexus p-5 hover:border-[var(--border-glow)] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Total Notes Created</span>
            <FileText className="w-4 h-4 text-accent" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-text-primary" data-testid="kpi-total-notes">
            {data.stats.totalNotes}
          </div>
          <div className="mt-1 text-[11px] text-text-muted">Markdown research documentation</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ view: 'projects' })}
          className="text-left nexus-glass rounded-nexus p-5 hover:border-[var(--border-glow)] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Active Projects</span>
            <FolderKanban className="w-4 h-4 text-accent" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-text-primary" data-testid="kpi-active-projects">
            {data.stats.activeProjects}
          </div>
          <div className="mt-1 text-[11px] text-text-muted">
            {data.stats.totalProjects} total workspace projects
          </div>
        </button>
      </section>

      {/* Storage Visualization + Recent Projects */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 nexus-glass rounded-nexus p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-text-primary">
                Storage Usage Breakdown
              </h3>
              <span className="font-mono text-xs text-accent">
                {formatBytes(data.stats.totalStorageBytes)}
              </span>
            </div>

            <div className="mt-4 h-3.5 w-full rounded-full bg-base border border-[var(--border-subtle)] overflow-hidden flex">
              {data.stats.totalStorageBytes === 0 ? (
                <div className="w-full h-full bg-elevated" />
              ) : (
                data.storageByType.map((item, idx) => {
                  const pct = (item.bytes / totalStorage) * 100;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={item.group}
                      style={{ width: `${Math.max(pct, 2)}%` }}
                      className={`${GROUP_COLORS[idx % GROUP_COLORS.length]} h-full transition-all`}
                      title={`${item.group}: ${formatBytes(item.bytes)} (${item.count} files)`}
                    />
                  );
                })
              )}
            </div>

            <div className="mt-4 space-y-2.5">
              {data.storageByType.map((item, idx) => {
                const pct =
                  data.stats.totalStorageBytes > 0
                    ? Math.round((item.bytes / data.stats.totalStorageBytes) * 100)
                    : 0;
                return (
                  <div key={item.group} className="flex items-center justify-between text-xs gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-sm shrink-0 ${GROUP_COLORS[idx % GROUP_COLORS.length]}`}
                      />
                      <span className="text-text-primary truncate">{item.group}</span>
                      <span className="text-[11px] font-mono text-text-muted">({item.count})</span>
                    </div>
                    <div className="shrink-0 font-mono text-text-secondary">
                      {formatBytes(item.bytes)} · {pct}%
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs">
            <span className="text-text-muted">Formats: PDF, Office, MD, CSV, Media, ZIP</span>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'settings' })}
              className="text-accent hover:underline font-medium"
            >
              Manage backups
            </button>
          </div>
        </section>

        <section className="lg:col-span-7 nexus-glass rounded-nexus p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="font-display text-sm font-semibold text-text-primary">Recent Projects</h3>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'projects' })}
              className="text-xs text-accent hover:underline font-medium"
            >
              View all projects
            </button>
          </div>

          {data.recentProjects.length === 0 ? (
            <EmptyState
              compact
              icon={FolderKanban}
              title="No projects yet"
              description="Create a research project with tasks, deadlines, and workspace notes."
              actionLabel="Create project"
              onAction={() => onNavigate({ view: 'projects', action: 'new-project' })}
            />
          ) : (
            <div className="space-y-3">
              {data.recentProjects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => onNavigate({ view: 'projects', projectId: project.id })}
                  className="w-full text-left p-3.5 rounded-xl bg-base/60 border border-[var(--border-subtle)] hover:border-[var(--border-glow)] transition-colors"
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="font-medium text-sm text-text-primary truncate">
                      {project.name}
                    </div>
                    <ProjectStatusBadge status={project.status} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-4 text-xs text-text-secondary">
                    <span>
                      Tasks: {project.completedTasks}/{project.totalTasks} ({project.progressPercent}%)
                    </span>
                    <span className="font-mono text-[11px]">
                      {project.deadline ? `Due ${formatDateShort(project.deadline)}` : 'No deadline'}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-elevated overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: `${project.progressPercent}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recently Uploaded Documents + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 nexus-glass rounded-nexus p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="font-display text-sm font-semibold text-text-primary">
              Recently Uploaded Documents
            </h3>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'files' })}
              className="text-xs text-accent hover:underline font-medium"
            >
              Open My Files
            </button>
          </div>

          {data.recentFiles.length === 0 ? (
            <EmptyState
              compact
              icon={Upload}
              title="No uploaded files yet"
              description="Upload PDFs, datasets, presentations, notes, or media to store them safely."
              actionLabel="Upload files"
              onAction={() => onNavigate({ view: 'files', action: 'upload' })}
            />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {data.recentFiles.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setPreviewFile(file)}
                  className="w-full py-2.5 px-2 -mx-2 rounded-lg text-left hover:bg-elevated/60 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <FormatBadge ext={file.ext} />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-text-primary truncate">
                        {file.name}
                      </div>
                      <div className="text-[11px] text-text-muted truncate">
                        {file.folderPath} · {formatBytes(file.sizeBytes)}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] font-mono text-text-secondary">
                    {formatRelativeTime(file.createdAt)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 nexus-glass rounded-nexus p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="font-display text-sm font-semibold text-text-primary">
              Recent Activities
            </h3>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'activity' })}
              className="text-xs text-accent hover:underline font-medium"
            >
              Full log
            </button>
          </div>

          {data.recentActivity.length === 0 ? (
            <EmptyState
              compact
              icon={Activity}
              title="No activity recorded yet"
              description="Uploads, note edits, and project milestones appear here automatically."
            />
          ) : (
            <div className="space-y-3">
              {data.recentActivity.slice(0, 6).map((act) => (
                <div
                  key={act.id}
                  className="flex items-start justify-between gap-3 text-xs pb-2.5 border-b last:border-b-0 border-[var(--border-subtle)]"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-text-primary truncate">{act.entityName}</div>
                    <div className="mt-0.5 text-[11px] text-text-secondary truncate">
                      {act.actionType.replace(/_/g, ' ')} {act.details ? `· ${act.details}` : ''}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-text-muted">
                    {formatRelativeTime(act.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
    </div>
  );
};
