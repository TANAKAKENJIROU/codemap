import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Search, X, ChevronUp, ChevronDown } from 'lucide-react';
import { useDebounce } from '../../../shared/hooks/useDebounce';
import { useSearchStore } from '../../../store/searchStore';
import { useAnalysisStore, CodeFile } from '../../../store/analysisStore';
import { CodeBlock } from '../../../utils/codeExtractor';
import type { SearchMatch } from '../../../shared/types';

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

/** Deepest block covering a line (prefer leaf / control-flow over file). */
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

  // 1) Match function / node names & signatures ¨ one hit per node
  for (const block of blocks) {
    const hay = `${block.name} ${block.signature || ''} ${block.comment || ''}`.toLowerCase();
    if (hay.includes(q) && !seenNodes.has(block.id)) {
      seenNodes.add(block.id);
      matches.push({
        fileId: file.path,
        filePath: file.path,
        nodeId: block.id,
        lineNumber: block.startLine,
        column: 0,
        text: block.signature || block.name,
        name: block.name,
      });
    }
  }

  // 2) Scan full file text by line ¨ map to deepest covering node
  const lines = file.content.split(/\r?\n/);
  lines.forEach((line, i) => {
    const lineNo = i + 1;
    const idx = line.toLowerCase().indexOf(q);
    if (idx < 0) return;
    const node = structure.length ? deepestBlockAtLine(structure, lineNo) : null;
    const nodeId = node?.id || `line-${file.path}-${lineNo}`;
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

  return matches;
}

interface SearchBoxProps {
  isOpen: boolean;
  onClose: () => void;
  onJumpToNode?: (nodeId: string, filePath: string) => void;
}

export const SearchBox: React.FC<SearchBoxProps> = ({ isOpen, onClose, onJumpToNode }) => {
  const [localQuery, setLocalQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const debounced = useDebounce(localQuery, 200);
  const { scope, matches, currentMatchIndex, setQuery, setScope, setMatches, setCurrentMatchIndex, clear } =
    useSearchStore();
  const { files, selectedFile, setSelectedNode, setSelectedFile } = useAnalysisStore();
  const autoJumped = useRef('');

  const runSearch = useCallback(
    (q: string, sc: 'current' | 'all') => {
      setQuery(q);
      if (!q.trim()) {
        setMatches([]);
        autoJumped.current = '';
        return;
      }
      const targets =
        sc === 'all' ? files.filter((f) => f.active) : selectedFile ? [selectedFile] : files.filter((f) => f.active);
      const all: SearchMatch[] = [];
      for (const f of targets) {
        all.push(...searchInFile(f, q));
      }
      setMatches(all);
    },
    [files, selectedFile, setQuery, setMatches],
  );

  useEffect(() => {
    if (!isOpen) return;
    runSearch(debounced, scope);
  }, [debounced, scope, runSearch, isOpen]);

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isOpen]);

  const jump = useCallback(
    (index: number) => {
      if (index < 0 || index >= matches.length) return;
      setCurrentMatchIndex(index);
      const m = matches[index];
      if (selectedFile?.path !== m.filePath) {
        const fileIdx = files.findIndex((f) => f.path === m.filePath);
        if (fileIdx >= 0) void setSelectedFile(fileIdx);
      }
      setTimeout(() => {
        const file = useAnalysisStore.getState().files.find((f) => f.path === m.filePath);
        const blocks = file?.codeStructure ? collectBlocks(file.codeStructure) : [];
        const node = blocks.find((b) => b.id === m.nodeId);
        if (node) setSelectedNode(node);
        onJumpToNode?.(m.nodeId, m.filePath);
      }, 40);
    },
    [matches, selectedFile, files, setSelectedFile, setSelectedNode, setCurrentMatchIndex, onJumpToNode],
  );

  // Auto-jump to first match when query results arrive
  useEffect(() => {
    if (!isOpen || !debounced.trim() || matches.length === 0) return;
    const key = `${debounced}|${scope}|${matches[0].nodeId}`;
    if (autoJumped.current === key) return;
    autoJumped.current = key;
    jump(0);
  }, [matches, debounced, scope, isOpen, jump]);

  if (!isOpen) return null;

  return (
    <div className="px-3 py-2 border-b border-gray-700 space-y-2 shrink-0 bg-gray-900/80">
      <div className="flex items-center gap-1.5">
        <Search size={14} className="text-gray-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={localQuery}
          onChange={(e) => setLocalQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (e.shiftKey) jump(currentMatchIndex - 1);
              else jump(currentMatchIndex + 1);
            }
          }}
          placeholder="Search text / functionc (Enter next)"
          className="flex-1 min-w-0 px-2 py-1.5 bg-gray-800 border border-gray-700 rounded text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
        />
        {localQuery && (
          <button
            type="button"
            onClick={() => {
              setLocalQuery('');
              clear();
              autoJumped.current = '';
            }}
            className="p-1 hover:bg-gray-700 rounded"
          >
            <X size={14} className="text-gray-400" />
          </button>
        )}
        <button type="button" onClick={onClose} className="p-1 hover:bg-gray-700 rounded text-gray-400 text-[10px]">
          Esc
        </button>
      </div>

      {localQuery && (
        <div className="flex items-center justify-between text-[10px] text-gray-400">
          <span>
            {matches.length > 0 ? (
              <span className="text-emerald-400">
                {currentMatchIndex + 1}/{matches.length} nodes matched
              </span>
            ) : (
              <span className="text-amber-400">No matches</span>
            )}
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => jump(currentMatchIndex - 1)}
              disabled={currentMatchIndex <= 0}
              className="p-0.5 hover:bg-gray-700 disabled:opacity-40 rounded"
            >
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
      )}

      {matches.length > 0 && (
        <div className="max-h-28 overflow-y-auto space-y-0.5 border border-gray-800 rounded">
          {matches.slice(0, 40).map((m, i) => (
            <button
              key={`${m.nodeId}-${m.lineNumber}-${i}`}
              type="button"
              onClick={() => jump(i)}
              className={`w-full text-left px-2 py-1 text-[10px] font-mono truncate ${
                i === currentMatchIndex ? 'bg-blue-900/50 text-white' : 'text-gray-400 hover:bg-gray-800'
              }`}
            >
              <span className="text-blue-300">{m.name}</span>
              <span className="text-gray-600"> L{m.lineNumber}</span>
              <span className="text-gray-500"> ? {m.text}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 text-[10px]">
        <span className="text-gray-500">In:</span>
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value as 'current' | 'all')}
          className="px-1.5 py-0.5 bg-gray-800 border border-gray-700 rounded text-gray-200 text-[10px]"
        >
          <option value="current">Current file</option>
          <option value="all">All open files</option>
        </select>
      </div>
    </div>
  );
};

export default SearchBox;
