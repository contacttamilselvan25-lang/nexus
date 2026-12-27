import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Edit3,
  Eye,
  FolderKanban,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { EmptyState } from '../components/common/EmptyState';
import { LoadingSkeleton } from '../components/common/LoadingSkeleton';
import { MarkdownRenderer } from '../components/common/MarkdownRenderer';
import { Modal } from '../components/common/Modal';
import { PriorityBadge, ProjectStatusBadge } from '../components/common/StatusBadge';
import { useToast } from '../context/ToastContext';
import type {
  NavigationTarget,
  ProjectStatus,
  ProjectTask,
  ProjectWithProgress,
  TaskPriority,
} from '../types/nexus';
import { formatDateShort } from '../utils/format';

interface ProjectsViewProps {
  navTarget?: NavigationTarget | null;
  onConsumeTarget?: () => void;
}

const STATUS_OPTIONS: ('All' | ProjectStatus)[] = [
  'All',
  'Planning',
  'Active',
  'On Hold',
  'Completed',
];

const PROJECT_STATUSES: ProjectStatus[] = ['Planning', 'Active', 'On Hold', 'Completed'];
const TASK_PRIORITIES: TaskPriority[] = ['Low', 'Medium', 'High'];

export const ProjectsView: React.FC<ProjectsViewProps> = ({ navTarget, onConsumeTarget }) => {
  const { showToast } = useToast();
  const [projects, setProjects] = useState<ProjectWithProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'All' | ProjectStatus>('All');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Create / Edit Project Modal
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectWithProgress | null>(null);
  const [projName, setProjName] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projStatus, setProjStatus] = useState<ProjectStatus>('Planning');
  const [projDeadline, setProjDeadline] = useState('');
  const [projCategory, setProjCategory] = useState('Research');
  const [projError, setProjError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectWithProgress | null>(null);
  const [busy, setBusy] = useState(false);

  // Task creation state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('Medium');
  const [taskDueDate, setTaskDueDate] = useState('');

  // Workspace notes state (projectId-keyed debounced auto-save)
  const [notesDraft, setNotesDraft] = useState<{ projectId: string; text: string } | null>(null);
  const [notesSaveState, setNotesSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [notesPreview, setNotesPreview] = useState(false);
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<{ projectId: string; text: string } | null>(null);
  const activeProjectIdRef = useRef<string | null>(null);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.projects.list({
        status: statusFilter !== 'All' ? statusFilter : undefined,
        search: search.trim() || undefined,
      });
      setProjects(res.projects);
    } catch (err) {
      showToast('Failed to load projects', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, showToast, statusFilter]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const flushNotesPayload = useCallback(async (payload: { projectId: string; text: string }) => {
    setNotesSaveState('saving');
    try {
      const res = await api.projects.update(payload.projectId, {
        workspaceNotesMd: payload.text,
      });
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      if (activeProjectIdRef.current === payload.projectId) {
        setNotesSaveState('saved');
      }
    } catch {
      if (activeProjectIdRef.current === payload.projectId) {
        setNotesSaveState('error');
      }
    }
  }, []);

  const flushPendingNotes = useCallback(async () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) {
      await flushNotesPayload(pending);
    }
  }, [flushNotesPayload]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending) {
        void api.projects.update(pending.projectId, { workspaceNotesMd: pending.text });
      }
    };
  }, []);

  const selectProject = useCallback(
    async (project: ProjectWithProgress) => {
      if (activeProjectIdRef.current === project.id) return;
      await flushPendingNotes();
      activeProjectIdRef.current = project.id;
      setSelectedId(project.id);
      setNotesDraft({ projectId: project.id, text: project.workspaceNotesMd });
      setNotesSaveState('saved');
    },
    [flushPendingNotes],
  );

  useEffect(() => {
    if (!selectedId && projects.length > 0 && (!navTarget || navTarget.view !== 'projects')) {
      const first = projects[0];
      activeProjectIdRef.current = first.id;
      setSelectedId(first.id);
      setNotesDraft({ projectId: first.id, text: first.workspaceNotesMd });
      setNotesSaveState('saved');
    }
  }, [navTarget, projects, selectedId]);

  const openCreateModal = useCallback(() => {
    setEditingProject(null);
    setProjName('');
    setProjDesc('');
    setProjStatus('Planning');
    setProjDeadline('');
    setProjCategory('Research');
    setProjError(null);
    setProjectModalOpen(true);
  }, []);

  const openEditModal = (project: ProjectWithProgress) => {
    setEditingProject(project);
    setProjName(project.name);
    setProjDesc(project.description);
    setProjStatus(project.status);
    setProjDeadline(project.deadline ?? '');
    setProjCategory(project.category);
    setProjError(null);
    setProjectModalOpen(true);
  };

  useEffect(() => {
    if (!navTarget || navTarget.view !== 'projects') return;
    if (navTarget.action === 'new-project') {
      openCreateModal();
    } else if (navTarget.projectId) {
      api.projects
        .get(navTarget.projectId)
        .then((res) => selectProject(res.project))
        .catch(() => {});
    }
    onConsumeTarget?.();
  }, [navTarget, onConsumeTarget, openCreateModal, selectProject]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedId) ?? null,
    [projects, selectedId],
  );

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projName.trim()) {
      setProjError('Project name is required.');
      return;
    }
    setBusy(true);
    setProjError(null);
    try {
      const payload = {
        name: projName.trim(),
        description: projDesc.trim(),
        status: projStatus,
        deadline: projDeadline.trim() ? projDeadline.trim() : null,
        category: projCategory.trim() || 'Research',
      };
      if (editingProject) {
        const res = await api.projects.update(editingProject.id, payload);
        setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
        showToast('Project updated', 'success');
      } else {
        await flushPendingNotes();
        const res = await api.projects.create(payload);
        setProjects((prev) => [res.project, ...prev]);
        activeProjectIdRef.current = res.project.id;
        setSelectedId(res.project.id);
        setNotesDraft({ projectId: res.project.id, text: res.project.workspaceNotesMd });
        setNotesSaveState('saved');
        showToast('Project created', 'success');
      }
      setProjectModalOpen(false);
    } catch (err) {
      setProjError(err instanceof Error ? err.message : 'Failed to save project');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      if (timerRef.current !== null && pendingRef.current?.projectId === deleteTarget.id) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        pendingRef.current = null;
      }
      await api.projects.remove(deleteTarget.id);
      const remaining = projects.filter((p) => p.id !== deleteTarget.id);
      setProjects(remaining);
      if (selectedId === deleteTarget.id) {
        const next = remaining[0] ?? null;
        activeProjectIdRef.current = next?.id ?? null;
        setSelectedId(next?.id ?? null);
        setNotesDraft(next ? { projectId: next.id, text: next.workspaceNotesMd } : null);
      }
      setDeleteTarget(null);
      showToast('Project deleted', 'info');
    } catch (err) {
      showToast('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !taskTitle.trim()) return;
    try {
      const res = await api.projects.addTask(selectedProject.id, {
        title: taskTitle.trim(),
        priority: taskPriority,
        dueDate: taskDueDate.trim() ? taskDueDate.trim() : null,
      });
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      setTaskTitle('');
      setTaskDueDate('');
      showToast('Task added', 'success');
    } catch (err) {
      showToast('Could not add task', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleToggleTask = async (task: ProjectTask) => {
    if (!selectedProject) return;
    try {
      const res = await api.projects.updateTask(selectedProject.id, task.id, {
        isCompleted: !task.isCompleted,
      });
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
    } catch (err) {
      showToast('Could not update task', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDeleteTask = async (task: ProjectTask) => {
    if (!selectedProject) return;
    try {
      const res = await api.projects.removeTask(selectedProject.id, task.id);
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      showToast('Task removed', 'info');
    } catch (err) {
      showToast('Could not remove task', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleWorkspaceNotesChange = (text: string) => {
    if (!selectedProject) return;
    const payload = { projectId: selectedProject.id, text };
    setNotesDraft(payload);
    pendingRef.current = payload;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setNotesSaveState('saving');
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const latest = pendingRef.current;
      if (latest && latest.projectId === payload.projectId) {
        pendingRef.current = null;
        void flushNotesPayload(latest);
      }
    }, 800);
  };

  return (
    <div className="space-y-5" data-testid="projects-view">
      {/* Top Filters & Create Button */}
      <div className="nexus-glass rounded-nexus p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {STATUS_OPTIONS.map((status) => (
            <button
              key={status}
              type="button"
              data-testid={`project-filter-${status}`}
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                statusFilter === status
                  ? 'bg-[var(--accent-soft)] text-accent border border-[var(--border-glow)]'
                  : 'text-text-secondary hover:text-text-primary hover:bg-elevated border border-transparent'
              }`}
            >
              {status}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects..."
              aria-label="Search projects"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs nexus-input"
            />
          </div>
          <button
            type="button"
            data-testid="project-create-btn"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs nexus-btn-primary shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New project</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Project Cards Column */}
        <section className="xl:col-span-5 space-y-3">
          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : projects.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              title="No projects found"
              description="Create a project to track milestones, research tasks, deadlines, and workspace documentation."
              actionLabel="New project"
              onAction={openCreateModal}
            />
          ) : (
            projects.map((project) => {
              const active = project.id === selectedId;
              return (
                <button
                  key={project.id}
                  type="button"
                  data-testid={`project-card-${project.id}`}
                  onClick={() => void selectProject(project)}
                  className={`w-full text-left p-4 rounded-nexus border transition-all ${
                    active
                      ? 'nexus-glass-elevated border-[var(--border-glow)] shadow-glow'
                      : 'nexus-glass hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-semibold text-text-primary truncate">
                        {project.name}
                      </h3>
                      <p className="mt-1 text-xs text-text-secondary line-clamp-2">
                        {project.description || 'No description provided.'}
                      </p>
                    </div>
                    <ProjectStatusBadge status={project.status} />
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-3 text-[11px] text-text-muted font-mono">
                    <span>{project.category}</span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {project.deadline ? formatDateShort(project.deadline) : 'No deadline'}
                    </span>
                  </div>

                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-text-secondary">
                        Tasks: {project.completedTasks}/{project.totalTasks}
                      </span>
                      <span className="font-mono text-accent">{project.progressPercent}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-base border border-[var(--border-subtle)] overflow-hidden">
                      <div
                        className="h-full bg-accent transition-all"
                        style={{ width: `${project.progressPercent}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </section>

        {/* Research Project Workspace */}
        <section className="xl:col-span-7">
          {!selectedProject ? (
            <EmptyState
              icon={FolderKanban}
              title="Select a project workspace"
              description="Choose a project from the list or create a new one to manage tasks and research notes."
              actionLabel="New project"
              onAction={openCreateModal}
            />
          ) : (
            <div
              data-testid="project-workspace"
              className="nexus-glass rounded-nexus p-5 space-y-6"
            >
              {/* Workspace Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="font-display text-lg font-bold text-text-primary">
                      {selectedProject.name}
                    </h2>
                    <ProjectStatusBadge status={selectedProject.status} />
                  </div>
                  {selectedProject.description && (
                    <p className="mt-1.5 text-xs sm:text-sm text-text-secondary">
                      {selectedProject.description}
                    </p>
                  )}
                  <div className="mt-2 flex items-center gap-4 text-xs font-mono text-text-muted">
                    <span>Category: {selectedProject.category}</span>
                    <span>
                      Deadline:{' '}
                      {selectedProject.deadline
                        ? formatDateShort(selectedProject.deadline)
                        : 'Open'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="project-edit-btn"
                    onClick={() => openEditModal(selectedProject)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] text-text-secondary hover:text-text-primary hover:bg-elevated"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    data-testid="project-delete-btn"
                    onClick={() => setDeleteTarget(selectedProject)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] text-text-secondary hover:text-danger hover:border-danger/40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              {/* Task Progress & Add Task */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <h3 className="font-display text-sm font-semibold text-text-primary">
                    Tasks & Milestones
                  </h3>
                  <span className="font-mono text-accent" data-testid="project-progress-label">
                    {selectedProject.completedTasks}/{selectedProject.totalTasks} completed (
                    {selectedProject.progressPercent}%)
                  </span>
                </div>

                <div className="h-2 rounded-full bg-base border border-[var(--border-subtle)] overflow-hidden">
                  <div
                    className="h-full bg-accent transition-all"
                    style={{ width: `${selectedProject.progressPercent}%` }}
                  />
                </div>

                <form onSubmit={handleAddTask} className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    data-testid="task-title-input"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Add a research task or milestone..."
                    aria-label="New task title"
                    className="flex-1 px-3 py-2 rounded-lg text-xs nexus-input"
                  />
                  <select
                    aria-label="Task priority"
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                    className="px-2.5 py-2 rounded-lg text-xs nexus-input"
                  >
                    {TASK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    aria-label="Task due date"
                    value={taskDueDate}
                    onChange={(e) => setTaskDueDate(e.target.value)}
                    className="px-2.5 py-2 rounded-lg text-xs nexus-input"
                  />
                  <button
                    type="submit"
                    data-testid="task-add-btn"
                    className="px-3.5 py-2 rounded-lg text-xs nexus-btn-primary shrink-0"
                  >
                    Add task
                  </button>
                </form>

                {selectedProject.tasks.length === 0 ? (
                  <p className="text-xs text-text-muted py-2">
                    No tasks added yet. Add your first milestone above.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {selectedProject.tasks.map((task) => (
                      <li
                        key={task.id}
                        data-testid={`task-item-${task.id}`}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-base/60 border border-[var(--border-subtle)]"
                      >
                        <button
                          type="button"
                          data-testid={`task-toggle-${task.id}`}
                          onClick={() => void handleToggleTask(task)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          {task.isCompleted ? (
                            <CheckCircle2 className="w-4 h-4 text-accent shrink-0" />
                          ) : (
                            <Circle className="w-4 h-4 text-text-muted shrink-0" />
                          )}
                          <span
                            className={`text-xs sm:text-sm truncate ${
                              task.isCompleted
                                ? 'line-through text-text-muted'
                                : 'text-text-primary'
                            }`}
                          >
                            {task.title}
                          </span>
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          {task.dueDate && (
                            <span className="hidden sm:inline font-mono text-[11px] text-text-muted">
                              {formatDateShort(task.dueDate)}
                            </span>
                          )}
                          <PriorityBadge priority={task.priority} />
                          <button
                            type="button"
                            onClick={() => void handleDeleteTask(task)}
                            aria-label={`Delete task ${task.title}`}
                            className="p-1 rounded text-text-muted hover:text-danger"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Research Project Workspace Notes */}
              <div className="space-y-2.5 pt-4 border-t border-[var(--border-subtle)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-text-primary">
                    Research Workspace Notes
                  </h3>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-text-secondary">
                      {notesSaveState === 'saved' && <Check className="w-3 h-3 text-accent" />}
                      {notesSaveState === 'saving'
                        ? 'Saving...'
                        : notesSaveState === 'error'
                          ? 'Save error'
                          : 'Saved'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotesPreview((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-text-secondary hover:text-text-primary"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{notesPreview ? 'Edit' : 'Preview'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="project-notes-save-btn"
                      onClick={() => void flushPendingNotes()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-accent border border-[var(--border-glow)]"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>

                {notesPreview ? (
                  <div className="p-4 rounded-xl bg-base/60 border border-[var(--border-subtle)] min-h-[180px]">
                    <MarkdownRenderer
                      content={notesDraft?.text ?? ''}
                      emptyPlaceholder="No workspace notes yet."
                    />
                  </div>
                ) : (
                  <textarea
                    data-testid="project-workspace-notes"
                    aria-label="Research workspace notes"
                    rows={8}
                    value={notesDraft?.projectId === selectedProject.id ? notesDraft.text : ''}
                    onChange={(e) => handleWorkspaceNotesChange(e.target.value)}
                    placeholder="Document hypotheses, assay findings, references, and experiment logs..."
                    className="w-full p-3.5 rounded-xl font-mono text-xs sm:text-sm nexus-input resize-y min-h-[180px]"
                  />
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Create / Edit Project Modal */}
      <Modal
        isOpen={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        title={editingProject ? 'Edit project' : 'Create research project'}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveProject} className="space-y-4">
          <div>
            <label htmlFor="proj-name" className="block text-xs font-medium text-text-secondary mb-1.5">
              Project name
            </label>
            <input
              id="proj-name"
              data-testid="project-name-input"
              type="text"
              value={projName}
              onChange={(e) => setProjName(e.target.value)}
              placeholder="e.g., Lipid Nanoparticle Formulation Study"
              autoFocus
              className="w-full px-3 py-2 rounded-lg text-sm nexus-input"
            />
          </div>

          <div>
            <label htmlFor="proj-desc" className="block text-xs font-medium text-text-secondary mb-1.5">
              Description
            </label>
            <textarea
              id="proj-desc"
              data-testid="project-desc-input"
              rows={3}
              value={projDesc}
              onChange={(e) => setProjDesc(e.target.value)}
              placeholder="Scope, goals, and key deliverables..."
              className="w-full px-3 py-2 rounded-lg text-xs nexus-input"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="proj-status" className="block text-xs font-medium text-text-secondary mb-1.5">
                Status
              </label>
              <select
                id="proj-status"
                data-testid="project-status-select"
                value={projStatus}
                onChange={(e) => setProjStatus(e.target.value as ProjectStatus)}
                className="w-full px-3 py-2 rounded-lg text-xs nexus-input"
              >
                {PROJECT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="proj-deadline" className="block text-xs font-medium text-text-secondary mb-1.5">
                Deadline
              </label>
              <input
                id="proj-deadline"
                data-testid="project-deadline-input"
                type="date"
                value={projDeadline}
                onChange={(e) => setProjDeadline(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-xs nexus-input"
              />
            </div>
          </div>

          <div>
            <label htmlFor="proj-category" className="block text-xs font-medium text-text-secondary mb-1.5">
              Category
            </label>
            <input
              id="proj-category"
              type="text"
              value={projCategory}
              onChange={(e) => setProjCategory(e.target.value)}
              placeholder="Research"
              className="w-full px-3 py-2 rounded-lg text-xs nexus-input"
            />
          </div>

          {projError && (
            <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2">
              {projError}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setProjectModalOpen(false)}
              className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-text-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="project-save-submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg text-xs nexus-btn-primary"
            >
              {busy ? 'Saving...' : editingProject ? 'Save changes' : 'Create project'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteProject}
        busy={busy}
        title="Delete project"
        confirmLabel="Delete project"
        message={`Delete project "${deleteTarget?.name ?? ''}" and all its tasks?`}
      />
    </div>
  );
};
