import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { NavigationTarget, NexusView } from '../../types/nexus';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

interface AppShellProps {
  activeView: NexusView;
  onSelectView: (view: NexusView) => void;
  onNavigate: (target: NavigationTarget) => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeView,
  onSelectView,
  onNavigate,
  children,
}) => {
  const { profile, logout } = useAuth();
  const { showToast } = useToast();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    showToast('Workspace locked', 'info');
  };

  return (
    <div className="min-h-screen h-screen flex nexus-grid-bg overflow-hidden">
      <Sidebar
        activeView={activeView}
        onSelectView={onSelectView}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        displayName={profile?.displayName}
        roleTitle={profile?.roleTitle}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full">
        <TopBar
          activeView={activeView}
          onOpenMobileMenu={() => setMobileOpen(true)}
          onNavigate={onNavigate}
          onLogout={() => void handleLogout()}
        />
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-7">
          <div className="max-w-[1440px] mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
};
