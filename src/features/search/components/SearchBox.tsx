import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Search, X, ChevronUp, ChevronDown } from 'lucide-react';
import { useDebounce } from '../../../shared/hooks/useDebounce';
import { useSearchStore } from '../../../store/searchStore';
import { useAnalysisStore, CodeFile } from '../../../store/analysisStore';
import { CodeBlock } from '../../../utils/codeExtractor';
import type { SearchMatch } from '../../../shared/types';
import { splitHighlightParts } from '../../../utils/searchHighlight';

const FONT = 'var(--font-ui)';

function collectBlocks(blocks: CodeBlock[]): CodeBlock[] {
  const out: CodeBlock[] = [];
  const walk = (list: CodeBlock[]) => {
    for (const b of list) {
      out.push(b);
      if (b.children?.length) walk(b.children);
    }
  };
  walk(blocks);
  return out;
}

function deepestBlockAtLine(blocks: CodeBlock[], line: number): CodeBlock | null {
  let best: CodeBlock | null = null;
  for (const b of collectBlocks(blocks)) {
    if (line >= b.startLine && line <= b.endLine) {
      if (
        !best ||
        b.endLine - b.startLine < best.endLine - best.startLine ||
        (b.endLine - b.startLine === best.endLine - best.startLine && b.startLine >= best.startLine)
      ) {
        best = b;
      }
    }
  }
  return best;
}

function searchInFile(file: CodeFile, query: string): SearchMatch[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  const matches: SearchMatch[] = [];
  const seenNodes = new Set<string>();
  const structure = file.codeStructure || [];
  const blocks = collectBlocks(structure);

  // Prefer line-order hits from source (top -> bottom), then fill from structure names
  const lines = file.content.split(/\r?\n/);
  lines.forEach((line, i) => {
    const lineNo = i + 1;
    const idx = line.toLowerCase().indexOf(q);
    if (idx < 0) return;
    const node = structure.length ? deepestBlockAtLine(structure, lineNo) : null;
    const nodeId = node?.id ? `${file.path}::${node.id}` : `${file.path}::L${lineNo}`;
    if (seenNodes.has(nodeId)) return;
    seenNodes.add(nodeId);
    matches.push({
      fileId: file.path,
      filePath: file.path,
      nodeId,
      lineNumber: lineNo,
      column: idx,
      text: line.trim().slice(0, 100),
      name: node?.name || `L${lineNo}`,
    });
  });

  for (const block of blocks) {
    const hay = `${block.name} ${block.signature || ''} ${block.comment || ''}`.toLowerCase();
    const nodeId = `${file.path}::${block.id}`;
    if (!hay.includes(q) || seenNodes.has(nodeId)) continue;
    seenNodes.add(nodeId);
    matches.push({
      fileId: file.path,
      filePath: file.path,
      nodeId,
      lineNumber: block.startLine,
      column: 0,
      text: block.signature || block.name,
      name: block.name,
    });
  }

  matches.sort((a, b) => a.lineNumber - b.lineNumber || (a.column || 0) - (b.column || 0));
  return matches;
}

interface SearchBoxProps {
  isOpen: boolean;
  onClose: () => void;
  /** Bumped on each Ctrl+F: focus the input and select all text for quick Ctrl+V. */
  focusSelectSignal?: number;
}

/** Bottom-docked search: click result -> jump + highlight immediately */
export const SearchBox: React.FC<SearchBoxProps> = ({ isOpen, onClose, focusSelectSignal = 0 }) => {
  const [localQuery, setLocalQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const debounced = useDebounce(localQuery, 180);
  const { scope, matches, currentMatchIndex, setQuery, setScope, setMatches, setCurrentMatchIndex, clear } =
    useSearchStore();
  const { files, selectedFile, setSelectedNode, setSelectedFile } = useAnalysisStore();

  const runSearch = useCallback(
    (q: string, sc: 'current' | 'all') => {
      setQuery(q);
      if (!q.trim()) {
        setMatches([]);
        return;
      }
      const targets =
        sc === 'all'
          ? files.filter((f) => f.active)
          : selectedFile
            ? [selectedFile]
            : files.filter((f) => f.active);
      const all: SearchMatch[] = [];
      for (const f of targets) all.push(...searchInFile(f, q));
      // Top-to-bottom code order: file path, then line, then column
      all.sort((a, b) => {
        const fp = a.filePath.localeCompare(b.filePath);
        if (fp !== 0) return fp;
        if (a.lineNumber !== b.lineNumber) return a.lineNumber - b.lineNumber;
        return (a.column || 0) - (b.column || 0);
      });
      setMatches(all);
    },
    [files, selectedFile, setQuery, setMatches],
  );

  useEffect(() => {
    if (!isOpen) return;
    runSearch(debounced, scope);
  }, [debounced, scope, runSearch, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const el = inputRef.current;
    if (!el) return;
    // Defer so the input is mounted after Details expand / remount.
    const t = window.setTimeout(() => {
      el.focus();
      el.select();
    }, 0);
    return () => clearTimeout(t);
  }, [isOpen, focusSelectSignal]);

  const jump = useCallback(
    (index: number) => {
      if (index < 0 || index >= matches.length) return;
      setCurrentMatchIndex(index);
      const m = matches[index];
      const go = () => {
        const file = useAnalysisStore.getState().files.find((f) => f.path === m.filePath);
        const blocks = file?.codeStructure ? collectBlocks(file.codeStructure) : [];
        const rawId = m.nodeId.includes('::') ? m.nodeId.split('::').slice(1).join('::') : m.nodeId;
        const node = blocks.find((b) => b.id === rawId || b.id === m.nodeId);
        if (node) {
          const filePath = file?.path || m.filePath;
          setSelectedNode({ ...node, id: `${filePath}::${node.id}`, file: filePath });
        }
      };
      if (selectedFile?.path !== m.filePath) {
        const fileIdx = files.findIndex((f) => f.path === m.filePath);
        if (fileIdx >= 0) {
          void setSelectedFile(fileIdx).then(go);
          return;
        }
      }
      go();
    },
    [matches, selectedFile, files, setSelectedFile, setSelectedNode, setCurrentMatchIndex],
  );

  if (!isOpen) return null;

  return (
    <div
      className="h-full flex flex-col bg-gray-950/95 border-t border-gray-700"
      style={{ fontFamily: FONT }}
    >
      <div className="px-3 py-2 border-b border-gray-800 flex items-center gap-1.5">
        <Search size={14} className="text-blue-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={localQuery}
          onChange={(e) => setLocalQuery(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
              // let browser select all in the search input
              e.stopPropagation();
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              jump(e.shiftKey ? currentMatchIndex - 1 : currentMatchIndex + 1);
            }
          }}
          placeholder="Search functions / text... Enter = next"
          className="flex-1 min-w-0 px-2 py-1.5 bg-gray-800 border border-gray-700 rounded text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
          style={{ fontFamily: FONT }}
        />
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value as 'current' | 'all')}
          className="px-1.5 py-1 bg-gray-800 border border-gray-700 rounded text-gray-200 text-[10px]"
        >
          <option value="current">Current</option>
          <option value="all">All files</option>
        </select>
        {localQuery && (
          <button
            type="button"
            onClick={() => {
              setLocalQuery('');
              clear();
            }}
            className="p-1 hover:bg-gray-700 rounded"
          >
            <X size={14} className="text-gray-400" />
          </button>
        )}
        <button type="button" onClick={onClose} className="p-1 hover:bg-gray-700 rounded text-[10px] text-gray-400">
          Esc
        </button>
      </div>

      <div className="px-3 py-1 flex items-center justify-between text-[10px] text-gray-400 border-b border-gray-800/80">
        <span>
          {localQuery
            ? matches.length > 0
              ? `${currentMatchIndex + 1}/${matches.length} matches`
              : 'No matches'
            : 'Type to search across checked files'}
        </span>
        <div className="flex gap-0.5">
          <button type="button" onClick={() => jump(currentMatchIndex - 1)} disabled={currentMatchIndex <= 0} className="p-0.5 hover:bg-gray-700 disabled:opacity-40 rounded">
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            onClick={() => jump(currentMatchIndex + 1)}
            disabled={currentMatchIndex >= matches.length - 1}
            className="p-0.5 hover:bg-gray-700 disabled:opacity-40 rounded"
          >
            <ChevronDown size={14} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {matches.map((m, i) => (
          <button
            key={`${m.nodeId}-${m.lineNumber}-${i}`}
            type="button"
            title={m.filePath}
            onClick={() => jump(i)}
            className={`w-full text-left px-3 py-1.5 text-[11px] border-b border-gray-800/60 ${
              i === currentMatchIndex
                ? 'bg-amber-500/20 text-amber-100 ring-1 ring-inset ring-amber-400/60'
                : 'text-gray-300 hover:bg-gray-800'
            }`}
            style={{ fontFamily: FONT }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-blue-300 font-semibold truncate shrink-0 max-w-[40%]">
                {splitHighlightParts(m.name, localQuery).map((part, idx) =>
                  part.hit ? (
                    <mark key={idx} className="cm-search-keyword bg-transparent">
                      {part.text}
                    </mark>
                  ) : (
                    <span key={idx}>{part.text}</span>
                  ),
                )}
              </span>
              <span className="text-gray-500 shrink-0">L{m.lineNumber}</span>
              <span
                className="text-gray-600 truncate text-[10px] min-w-0 flex-1"
                title={m.filePath}
                style={{ direction: 'rtl', unicodeBidi: 'plaintext' }}
              >
                <span style={{ direction: 'ltr', unicodeBidi: 'plaintext' }}>
                  {splitHighlightParts(m.filePath, localQuery).map((part, idx) =>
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
            </div>
            <div className="text-gray-400 truncate text-[10px] mt-0.5">
              {splitHighlightParts(m.text, localQuery).map((part, idx) =>
                part.hit ? (
                  <mark key={idx} className="cm-search-keyword bg-transparent">
                    {part.text}
                  </mark>
                ) : (
                  <span key={idx}>{part.text}</span>
                ),
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};

export default SearchBox;
