import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, setUnauthorizedHandler } from '../api/client';
import type { UserProfile } from '../types/nexus';
import { useTheme } from './ThemeContext';

interface AuthContextValue {
  loading: boolean;
  initialized: boolean;
  authenticated: boolean;
  profile: UserProfile | null;
  error: string | null;
  refreshStatus: () => Promise<void>;
  setupWorkspace: (password: string, displayName?: string) => Promise<void>;
  login: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  setProfile: (profile: UserProfile) => void;
  forceRelogin: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setTheme } = useTheme();
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [profile, setProfileState] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const syncThemeFromServer = useCallback(async () => {
    try {
      const settings = await api.settings.get();
      if (settings.theme) {
        setTheme(settings.theme);
      }
    } catch {
      // Keep local theme preference if settings fetch fails
    }
  }, [setTheme]);

  const refreshStatus = useCallback(async () => {
    try {
      setError(null);
      const status = await api.auth.status();
      setInitialized(status.initialized);
      setAuthenticated(status.authenticated);
      setProfileState(status.profile);
      if (status.authenticated) {
        void syncThemeFromServer();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach local NEXUS server');
    } finally {
      setLoading(false);
    }
  }, [syncThemeFromServer]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthenticated(false);
      setProfileState(null);
    });
    void refreshStatus();
    return () => setUnauthorizedHandler(null);
  }, [refreshStatus]);

  const setupWorkspace = useCallback(
    async (password: string, displayName?: string) => {
      const res = await api.auth.setup({ password, displayName });
      setInitialized(true);
      setAuthenticated(true);
      setProfileState(res.profile);
      void syncThemeFromServer();
    },
    [syncThemeFromServer],
  );

  const login = useCallback(
    async (password: string) => {
      const res = await api.auth.login(password);
      setInitialized(true);
      setAuthenticated(true);
      setProfileState(res.profile);
      void syncThemeFromServer();
    },
    [syncThemeFromServer],
  );

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } finally {
      setAuthenticated(false);
      setProfileState(null);
    }
  }, []);

  const setProfile = useCallback((nextProfile: UserProfile) => {
    setProfileState(nextProfile);
  }, []);

  const forceRelogin = useCallback(() => {
    setAuthenticated(false);
    setProfileState(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        loading,
        initialized,
        authenticated,
        profile,
        error,
        refreshStatus,
        setupWorkspace,
        login,
        logout,
        setProfile,
        forceRelogin,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
