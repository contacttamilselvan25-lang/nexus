import React, { useEffect, useState } from 'react';
import { LogOut, Menu } from 'lucide-react';
import type { NavigationTarget, NexusView } from '../../types/nexus';
import { GlobalSearch } from './GlobalSearch';
import { NAV_ITEMS } from './Sidebar';

interface TopBarProps {
  activeView: NexusView;
  onOpenMobileMenu: () => void;
  onNavigate: (target: NavigationTarget) => void;
  onLogout: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onOpenMobileMenu,
  onNavigate,
  onLogout,
}) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeView);

  const formattedClock = now.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <header className="h-16 shrink-0 nexus-glass border-b border-[var(--border-subtle)] px-4 sm:px-6 flex items-center justify-between gap-3 z-30">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          data-testid="mobile-menu-toggle"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 rounded-lg text-text-secondary hover:text-text-primary hover:bg-elevated border border-[var(--border-subtle)]"
        >
          <Menu className="w-5 h-5" />
        </button>
        <h1 className="font-display text-sm sm:text-base font-semibold tracking-wide text-text-primary truncate">
          {currentNav?.label ?? 'NEXUS'}
        </h1>
      </div>

      <GlobalSearch onNavigate={onNavigate} />

      <div className="flex items-center gap-2.5 shrink-0">
        <div
          className="hidden md:block px-3 py-1.5 rounded-lg bg-base/60 border border-[var(--border-subtle)] font-mono text-xs text-text-secondary"
          aria-label="Current local date and time"
        >
          {formattedClock}
        </div>
        <button
          type="button"
          data-testid="logout-button"
          onClick={onLogout}
          title="Lock workspace"
          aria-label="Lock workspace"
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border border-[var(--border-subtle)] text-text-secondary hover:text-text-primary hover:bg-elevated hover:border-[var(--border-strong)] transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span className="hidden sm:inline">Lock</span>
        </button>
      </div>
    </header>
  );
};
