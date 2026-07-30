import { useEffect, useCallback } from 'react';

interface UseSearchHotkeyProps {
  onToggleSearch: () => void;
  onCloseSearch?: () => void;
  enabled?: boolean;
}

/** Ctrl/Cmd+F toggles search; Escape closes when open. */
export function useSearchHotkey({
  onToggleSearch,
  onCloseSearch,
  enabled = true,
}: UseSearchHotkeyProps) {
  const handle = useCallback(
    (e: KeyboardEvent) => {
      if (!enabled) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        onToggleSearch();
        return;
      }
      if (e.key === 'Escape') {
        onCloseSearch?.();
      }
    },
    [enabled, onToggleSearch, onCloseSearch],
  );

  useEffect(() => {
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [handle]);
}
