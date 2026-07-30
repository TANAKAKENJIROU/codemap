import { create } from 'zustand';
import type { SearchMatch } from '../shared/types';

interface SearchState {
  query: string;
  scope: 'current' | 'all';
  matches: SearchMatch[];
  currentMatchIndex: number;
  highlightedNodeIds: string[];
  setQuery: (query: string) => void;
  setScope: (scope: 'current' | 'all') => void;
  setMatches: (matches: SearchMatch[]) => void;
  setCurrentMatchIndex: (index: number) => void;
  clear: () => void;
}

export const useSearchStore = create<SearchState>((set) => ({
  query: '',
  scope: 'current',
  matches: [],
  currentMatchIndex: 0,
  highlightedNodeIds: [],
  setQuery: (query) => set({ query }),
  setScope: (scope) => set({ scope }),
  setMatches: (matches) =>
    set({
      matches,
      currentMatchIndex: 0,
      highlightedNodeIds: [...new Set(matches.map((m) => m.nodeId))],
    }),
  setCurrentMatchIndex: (index) => set({ currentMatchIndex: index }),
  clear: () => set({ query: '', matches: [], currentMatchIndex: 0, highlightedNodeIds: [] }),
}));
