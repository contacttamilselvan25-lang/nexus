import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderKanban,
  FolderOpen,
  LayoutDashboard,
  Settings,
  X,
} from 'lucide-react';
import type { NexusView } from '../../types/nexus';
import { NexusLogo } from '../common/NexusLogo';

export interface NavItem {
  id: NexusView;
  label: string;
  icon: React.FC<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'files', label: 'My Files', icon: FolderOpen },
  { id: 'notes', label: 'My Notes', icon: FileText },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'knowledge', label: 'Knowledge Centre', icon: BookOpen },
  { id: 'activity', label: 'Recent Activity', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface SidebarProps {
  activeView: NexusView;
  onSelectView: (view: NexusView) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  displayName?: string;
  roleTitle?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  displayName = 'Operator',
  roleTitle = 'Workspace Owner',
}) => {
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, onCloseMobile]);

  const handleNavClick = (view: NexusView) => {
    onSelectView(view);
    onCloseMobile();
  };

  const navContent = (isCollapsed: boolean) => (
    <div className="flex flex-col h-full">
      <div
        className={`h-16 px-4 flex items-center border-b border-[var(--border-subtle)] ${
          isCollapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        <NexusLogo
          size={32}
          showWordmark={!isCollapsed}
          subtitle={isCollapsed ? undefined : 'LOCAL WORKSPACE'}
        />
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-elevated"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`nav-${item.id}`}
              onClick={() => handleNavClick(item.id)}
              title={isCollapsed ? item.label : undefined}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isCollapsed ? 'justify-center' : ''
              } ${
                active
                  ? 'bg-[var(--accent-soft)] text-accent border border-[var(--border-glow)] shadow-glow'
                  : 'text-text-secondary hover:text-text-primary hover:bg-elevated/70 border border-transparent'
              }`}
            >
              <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-accent' : ''}`} />
              {!isCollapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[var(--border-subtle)] space-y-2">
        {!isCollapsed && (
          <div className="px-3 py-2 rounded-xl bg-base/60 border border-[var(--border-subtle)]">
            <div className="text-xs font-semibold text-text-primary truncate">{displayName}</div>
            <div className="text-[11px] text-text-muted truncate">{roleTitle}</div>
          </div>
        )}
        <button
          type="button"
          data-testid="sidebar-toggle"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:flex w-full items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-elevated border border-[var(--border-subtle)] transition-colors"
        >
          {isCollapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <>
              <ChevronLeft className="w-4 h-4" />
              <span>Collapse sidebar</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop rail */}
      <aside
        data-testid="desktop-sidebar"
        className={`hidden lg:flex flex-col shrink-0 nexus-glass border-r border-[var(--border-subtle)] transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {navContent(collapsed)}
      </aside>

      {/* Mobile/Tablet drawer */}
      {mobileOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/65 backdrop-blur-xs"
              onClick={onCloseMobile}
              aria-hidden="true"
            />
            <aside
              data-testid="mobile-sidebar"
              className="relative z-10 w-64 max-w-[80vw] h-full nexus-glass-elevated border-r border-[var(--border-strong)]"
            >
              {navContent(false)}
            </aside>
          </div>,
          document.body,
        )}
    </>
  );
};
