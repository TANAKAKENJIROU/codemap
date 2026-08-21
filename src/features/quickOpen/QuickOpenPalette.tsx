import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { useAnalysisStore } from '../../store/analysisStore';
import { rankQuickOpen } from '../../utils/quickOpen';
import { splitHighlightParts } from '../../utils/searchHighlight';

interface QuickOpenPaletteProps {
  onClose: () => void;
}

/** VS Code-style Ctrl+P: search filename or path; Enter opens/checks the file. */
export const QuickOpenPalette: React.FC<QuickOpenPaletteProps> = ({ onClose }) => {
  const { files, openFile } = useAnalysisStore();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => rankQuickOpen(files, query), [files, query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  const choose = async (path: string) => {
    onClose();
    await openFile(path);
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-start justify-center pt-[12vh] bg-black/45"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-[min(920px,96vw)] rounded-lg border border-gray-700 bg-gray-900 shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-800">
          <Search size={14} className="text-gray-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
                return;
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex((i) => Math.min(hits.length - 1, i + 1));
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
                return;
              }
              if (e.key === 'Enter' && hits[index]) {
                e.preventDefault();
                void choose(hits[index].path);
              }
            }}
            placeholder="Search file name or path (e.g. src/util helper)"
            className="flex-1 bg-transparent text-sm text-white placeholder-gray-500 outline-none py-1"
          />
          <kbd className="text-[10px] text-gray-500 border border-gray-700 rounded px-1">Esc</kbd>
        </div>
        <div className="max-h-[50vh] overflow-y-auto py-1">
          {hits.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-gray-500">
              {files.length ? 'No matching file' : 'Open a folder first'}
            </p>
          ) : (
            hits.map((hit, i) => (
              <button
                key={hit.path}
                type="button"
                title={hit.path}
                onMouseEnter={() => setIndex(i)}
                onClick={() => void choose(hit.path)}
                className={`w-full flex items-center gap-3 px-3 py-1.5 text-left ${
                  i === index ? 'bg-blue-600/40' : 'hover:bg-gray-800'
                }`}
              >
                <span className="shrink-0 max-w-[32%] truncate text-[13px] text-white font-medium" title={hit.name}>
                  {splitHighlightParts(hit.name, query).map((part, idx) =>
                    part.hit ? (
                      <mark key={idx} className="cm-search-keyword bg-transparent">
                        {part.text}
                      </mark>
                    ) : (
                      <span key={idx}>{part.text}</span>
                    ),
                  )}
                </span>
                <span
                  className="min-w-0 flex-1 truncate text-[11px] text-gray-500 text-left"
                  title={hit.path}
                  // Prefer showing the end of long paths (folder + leaf) when truncated.
                  style={{ direction: 'rtl', unicodeBidi: 'plaintext' }}
                >
                  <span style={{ direction: 'ltr', unicodeBidi: 'plaintext' }}>
                    {splitHighlightParts(hit.dir, query).map((part, idx) =>
                      part.hit ? (
                        <mark key={idx} className="cm-search-keyword bg-transparent">
                          {part.text}
                        </mark>
                      ) : (
                        <span key={idx}>{part.text}</span>
                      ),
                    )}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default QuickOpenPalette;
