import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { NexusTheme } from '../types/nexus';

interface ThemeContextValue {
  theme: NexusTheme;
  setTheme: (theme: NexusTheme) => void;
}

const STORAGE_KEY = 'nexus-theme-preference';

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

function isValidTheme(val: unknown): val is NexusTheme {
  return val === 'dark' || val === 'midnight' || val === 'light';
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<NexusTheme>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (isValidTheme(saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return 'dark';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const setTheme = useCallback((next: NexusTheme) => {
    if (isValidTheme(next)) {
      setThemeState(next);
    }
  }, []);

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
