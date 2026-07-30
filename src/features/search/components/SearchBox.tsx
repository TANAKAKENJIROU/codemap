import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Search, X, ChevronUp, ChevronDown } from 'lucide-react';
import { useDebounce } from '../../../shared/hooks/useDebounce';
import { useSearchStore } from '../../../store/searchStore';
import { useAnalysisStore } from '../../../store/analysisStore';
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

function searchInBlocks(blocks: CodeBlock[], filePath: string, query: string): SearchMatch[] {
  const matches: SearchMatch[] = [];
  const q = query.toLowerCase();
  if (!q) return matches;

  for (const block of collectBlocks(blocks)) {
    if (block.name.toLowerCase().includes(q) || block.signature?.toLowerCase().includes(q)) {
      matches.push({
        fileId: filePath,
        filePath,
        nodeId: block.id,
        lineNumber: block.startLine,
        column: 0,
        text: block.signature || block.name,
        name: block.name,
      });
    }
    if (block.body) {
      const lines = block.body.split('\n');
      lines.forEach((line, i) => {
        if (line.toLowerCase().includes(q)) {
          matches.push({
            fileId: filePath,
            filePath,
            nodeId: block.id,
            lineNumber: block.startLine + i,
            column: line.toLowerCase().indexOf(q),
            text: line.trim().slice(0, 80),
            name: block.name,
          });
        }
      });
    }
  }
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
  const debounced = useDebounce(localQuery, 250);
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
        sc === 'all' ? files.filter((f) => f.active) : selectedFile ? [selectedFile] : [];
      const all: SearchMatch[] = [];
      for (const f of targets) {
        if (f.codeStructure?.length) {
          all.push(...searchInBlocks(f.codeStructure, f.path, q));
        }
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

  const jump = (index: number) => {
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
    }, 50);
  };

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
          placeholder="Search code... (Esc to close)"
          className="flex-1 min-w-0 px-2 py-1.5 bg-gray-800 border border-gray-700 rounded text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
        />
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
        <button type="button" onClick={onClose} className="p-1 hover:bg-gray-700 rounded text-gray-400 text-[10px]">
          Esc
        </button>
      </div>

      {localQuery && (
        <div className="flex items-center justify-between text-[10px] text-gray-400">
          <span>
            {matches.length > 0 ? (
              <span className="text-emerald-400">
                {currentMatchIndex + 1}/{matches.length} matches found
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
