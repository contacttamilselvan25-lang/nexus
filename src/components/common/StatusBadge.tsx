import React from 'react';
import { CheckCircle2, Clock, PauseCircle, Sparkles } from 'lucide-react';
import type { ProjectStatus, TaskPriority } from '../../types/nexus';

export const ProjectStatusBadge: React.FC<{ status: ProjectStatus }> = ({ status }) => {
  const styles: Record<ProjectStatus, { cls: string; Icon: React.FC<{ className?: string }> }> = {
    Planning: {
      cls: 'bg-info/10 text-info border-info/30',
      Icon: Clock,
    },
    Active: {
      cls: 'bg-[var(--accent-soft)] text-accent border-[var(--border-glow)]',
      Icon: Sparkles,
    },
    'On Hold': {
      cls: 'bg-warning/10 text-warning border-warning/30',
      Icon: PauseCircle,
    },
    Completed: {
      cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-400/35',
      Icon: CheckCircle2,
    },
  };

  const { cls, Icon } = styles[status] ?? styles.Planning;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${cls}`}
    >
      <Icon className="w-3 h-3" />
      {status}
    </span>
  );
};

export const PriorityBadge: React.FC<{ priority: TaskPriority }> = ({ priority }) => {
  const clsMap: Record<TaskPriority, string> = {
    Low: 'bg-elevated text-text-secondary border-[var(--border-subtle)]',
    Medium: 'bg-warning/10 text-warning border-warning/30',
    High: 'bg-danger/10 text-danger border-danger/30',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border ${clsMap[priority]}`}
    >
      {priority}
    </span>
  );
};

export const FormatBadge: React.FC<{ ext: string }> = ({ ext }) => {
  const upper = ext.toUpperCase();
  let cls = 'bg-elevated text-text-secondary border-[var(--border-subtle)]';
  if (upper === 'PDF') cls = 'bg-danger/10 text-danger border-danger/30';
  else if (['DOCX', 'DOC', 'PPTX'].includes(upper)) cls = 'bg-info/10 text-info border-info/30';
  else if (['XLSX', 'CSV'].includes(upper))
    cls = 'bg-[var(--accent-soft)] text-accent border-[var(--border-glow)]';
  else if (['MD', 'TXT'].includes(upper))
    cls = 'bg-purple-500/10 text-purple-300 border-purple-400/30';
  else if (['PNG', 'JPG', 'JPEG', 'MP4'].includes(upper))
    cls = 'bg-warning/10 text-warning border-warning/30';

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${cls}`}
    >
      {upper}
    </span>
  );
};
