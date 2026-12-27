import React, { useCallback, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { FirstRunSetup } from './components/auth/FirstRunSetup';
import { LoginScreen } from './components/auth/LoginScreen';
import { NexusLogo } from './components/common/NexusLogo';
import { ToastContainer } from './components/common/ToastContainer';
import { AppShell } from './components/layout/AppShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import type { NavigationTarget, NexusView } from './types/nexus';
import { ActivityView } from './views/ActivityView';
import { FilesView } from './views/FilesView';
import { KnowledgeView } from './views/KnowledgeView';
import { NotesView } from './views/NotesView';
import { OverviewView } from './views/OverviewView';
import { ProjectsView } from './views/ProjectsView';
import { SettingsView } from './views/SettingsView';

const WorkspaceRouter: React.FC = () => {
  const { loading, initialized, authenticated, error, refreshStatus } = useAuth();
  const [activeView, setActiveView] = useState<NexusView>('overview');
  const [navTarget, setNavTarget] = useState<NavigationTarget | null>(null);

  const handleNavigate = useCallback((target: NavigationTarget) => {
    setActiveView(target.view);
    setNavTarget(target);
  }, []);

  const consumeTarget = useCallback(() => {
    setNavTarget(null);
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen nexus-grid-bg flex flex-col items-center justify-center gap-4 p-6">
        <NexusLogo size={42} subtitle="CONNECTING TO LOCAL VAULT" />
        <div className="w-44 h-1 rounded-full bg-elevated overflow-hidden">
          <div className="h-full w-1/2 bg-accent animate-pulse rounded-full" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen nexus-grid-bg flex items-center justify-center p-6">
        <div className="max-w-md w-full nexus-glass-elevated rounded-nexus p-6 text-center space-y-4">
          <NexusLogo size={38} className="justify-center" />
          <h1 className="font-display text-lg font-bold text-text-primary">
            Local Server Unavailable
          </h1>
          <p className="text-xs text-text-secondary leading-relaxed">{error}</p>
          <button
            type="button"
            onClick={() => void refreshStatus()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs nexus-btn-primary"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry connection</span>
          </button>
        </div>
      </div>
    );
  }

  if (!initialized) {
    return <FirstRunSetup />;
  }

  if (!authenticated) {
    return <LoginScreen />;
  }

  return (
    <AppShell activeView={activeView} onSelectView={setActiveView} onNavigate={handleNavigate}>
      {activeView === 'overview' && <OverviewView onNavigate={handleNavigate} />}
      {activeView === 'files' && (
        <FilesView navTarget={navTarget} onConsumeTarget={consumeTarget} />
      )}
      {activeView === 'notes' && (
        <NotesView navTarget={navTarget} onConsumeTarget={consumeTarget} />
      )}
      {activeView === 'projects' && (
        <ProjectsView navTarget={navTarget} onConsumeTarget={consumeTarget} />
      )}
      {activeView === 'knowledge' && (
        <KnowledgeView navTarget={navTarget} onConsumeTarget={consumeTarget} />
      )}
      {activeView === 'activity' && <ActivityView />}
      {activeView === 'settings' && <SettingsView />}
    </AppShell>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <WorkspaceRouter />
          <ToastContainer />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
};

export default App;
