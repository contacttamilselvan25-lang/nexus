import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  compact = false,
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center rounded-nexus border border-dashed border-[var(--border-strong)] bg-base/40 ${
        compact ? 'px-4 py-8' : 'px-6 py-12'
      }`}
    >
      <div className="p-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--border-glow)] text-accent mb-3.5">
        <Icon className="w-6 h-6" />
      </div>
      <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
      <p className="mt-1 text-xs text-text-secondary max-w-sm leading-relaxed">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 px-4 py-2 text-xs rounded-lg nexus-btn-primary"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};
