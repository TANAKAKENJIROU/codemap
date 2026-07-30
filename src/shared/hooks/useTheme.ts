import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'dark' | 'light';

const KEY = 'codemap-theme';

export function applyTheme(mode: ThemeMode) {
  const root = document.documentElement;
  root.dataset.theme = mode;
  root.classList.toggle('theme-light', mode === 'light');
  root.classList.toggle('theme-dark', mode === 'dark');
  root.classList.toggle('dark', mode === 'dark');
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* ignore */
  }
  void window.electronAPI?.setWindowTheme?.(mode);
}

export function getStoredTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    /* ignore */
  }
  return 'dark';
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(() => getStoredTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onSetTheme) return;
    api.onSetTheme((mode) => {
      if (mode === 'light' || mode === 'dark') setThemeState(mode);
    });
  }, []);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    applyTheme(mode);
  }, []);

  return { theme, setTheme };
}
