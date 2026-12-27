import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { EmptyState } from '../components/common/EmptyState';
import { LoadingSkeleton } from '../components/common/LoadingSkeleton';
import { useToast } from '../context/ToastContext';
import type { ActivityLog } from '../types/nexus';
import { formatDateTime, formatRelativeTime } from '../utils/format';

const ENTITY_TYPES = [
  'All',
  'file',
  'folder',
  'note',
  'project',
  'task',
  'backup',
  'settings',
  'auth',
];

export const ActivityView: React.FC = () => {
  const { showToast } = useToast();
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [entityType, setEntityType] = useState('All');
  const [loading, setLoading] = useState(true);

  const loadActivity = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.activity.list({
        limit: 100,
        entityType: entityType !== 'All' ? entityType : undefined,
      });
      setActivities(res.activities);
    } catch (err) {
      showToast('Failed to load activity', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [entityType, showToast]);

  useEffect(() => {
    void loadActivity();
  }, [loadActivity]);

  return (
    <div className="space-y-5" data-testid="activity-view">
      <div className="nexus-glass rounded-nexus p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {ENTITY_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setEntityType(type)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                entityType === type
                  ? 'bg-[var(--accent-soft)] text-accent border border-[var(--border-glow)]'
                  : 'text-text-secondary hover:text-text-primary hover:bg-elevated border border-transparent'
              }`}
            >
              {type}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadActivity()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] text-text-secondary hover:text-text-primary hover:bg-elevated"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : activities.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No activity logs yet"
          description="File uploads, note edits, project updates, and backup operations appear here chronologically."
        />
      ) : (
        <div className="nexus-glass rounded-nexus overflow-hidden">
          <div className="divide-y divide-[var(--border-subtle)]">
            {activities.map((item) => (
              <div
                key={item.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-elevated/35 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-[var(--accent-soft)] border border-[var(--border-glow)] font-mono text-[10px] font-semibold text-accent">
                      {item.actionType}
                    </span>
                    <span className="text-sm font-medium text-text-primary truncate">
                      {item.entityName}
                    </span>
                  </div>
                  {item.details && (
                    <p className="mt-1 text-xs text-text-secondary">{item.details}</p>
                  )}
                </div>

                <div className="shrink-0 text-left sm:text-right">
                  <div className="text-xs font-mono text-text-secondary">
                    {formatRelativeTime(item.createdAt)}
                  </div>
                  <div className="text-[11px] font-mono text-text-muted">
                    {formatDateTime(item.createdAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
