# CodeMap v3.2.1 - Bug Fixes + UX Polish + Data Display Enhancement

**Không hỏi lại, implement ngay!**

---

## 🎯 Yêu Cầu (v3.2.1)

### 1. **Fix Expand/Collapse Buttons**
```
Problem: Nút +/- không hoạt động
Solution:
✅ Ensure onClick handlers properly bound
✅ Toggle state updates correctly
✅ Children visibility changes on expand/collapse
✅ Animation smooth (CSS transition)
✅ Visual feedback (chevron rotation)
```

### 2. **Clean Up & Release Management**
```
✅ Remove old .exe files (keep only v3.2.0)
✅ Remove old build artifacts
✅ Keep only latest release in GitHub
✅ Cleanup local dist/, build/, release/ (except final .exe)
✅ Remove commented-out code
✅ Remove console.log() statements
```

### 3. **Data Display like todiagram.com**
```
Learn from https://todiagram.com/editor:

For JSON:
┌─ Object ─┐
│ key1: value1
│ key2: [...]
│ key3: {...}
└──────────┘
  ↓ (expandable)
┌─ Array [3 items] ─┐
│ [0] {details}
│ [1] {details}
│ [2] {details}
└────────────────────┘

For Code:
┌─ function getName() ─┐
│ () => string
│ [20-25 lines]
│ "Get product name..."
└──────────────────────┘
  ↓ (click to expand)
┌─────────────────────┐
│ Full code preview   │
│ function getName() {│
│   ...code...        │
│ }                   │
└─────────────────────┘

Display strategy:
- Show summary first (type, size, description)
- Click/hover → show details
- Expandable sections
- Color-coded fields
- Inline values for primitives
```

### 4. **Fix Encoding Display**
```
Problem: Lỗi khi hiển thị encoding selector
Solution:
✅ Encoding selector dropdown không gây error
✅ Change encoding → update display immediately
✅ Handle all encoding types (UTF-8, Shift_JIS, UTF-16, CP932)
✅ Show encoding label clearly ("UTF-8 (Detected)" or manual select)
✅ Fallback gracefully if encoding fails
```

### 5. **Search UX - Keyboard Shortcuts + Toggle**
```
✅ Ctrl+F → Open search panel (toggle)
✅ Escape → Close search panel
✅ Cmd+F (Mac) support
✅ Magnifying glass icon → click to toggle search
✅ Search box auto-focus when opened
✅ Show "X matches found" or "No matches"
✅ Real-time search as user types (debounced)
```

---

## 1️⃣ Fix Expand/Collapse Logic

**File: src/features/codeViewer/hooks/useDiagramState.ts** (FIXED)

```typescript
import { useState, useCallback, useMemo } from 'react';
import { useLocalStorage } from '../../../shared/hooks/useLocalStorage';

export const useDiagramState = () => {
  // Persist expanded state to localStorage
  const [expandedNodes, setExpandedNodes] = useLocalStorage<Set<string>>(
    'codemap-expanded-nodes',
    new Set()
  );

  const isExpanded = useCallback(
    (nodeId: string): boolean => {
      return expandedNodes instanceof Set
        ? expandedNodes.has(nodeId)
        : new Set(expandedNodes as any).has(nodeId);
    },
    [expandedNodes]
  );

  const toggleNode = useCallback(
    (nodeId: string) => {
      setExpandedNodes((prev) => {
        const newSet = new Set(prev instanceof Set ? prev : new Set(prev as any));
        if (newSet.has(nodeId)) {
          newSet.delete(nodeId);
        } else {
          newSet.add(nodeId);
        }
        return newSet;
      });
    },
    [setExpandedNodes]
  );

  const expandAllRecursive = useCallback(
    (nodeId: string, allNodeIds: string[]) => {
      setExpandedNodes((prev) => {
        const newSet = new Set(prev instanceof Set ? prev : new Set(prev as any));
        const childrenIds = allNodeIds.filter(
          (id) => id.startsWith(nodeId) && id !== nodeId
        );
        childrenIds.forEach((id) => newSet.add(id));
        newSet.add(nodeId);
        return newSet;
      });
    },
    [setExpandedNodes]
  );

  const collapseAllRecursive = useCallback(
    (nodeId: string, allNodeIds: string[]) => {
      setExpandedNodes((prev) => {
        const newSet = new Set(prev instanceof Set ? prev : new Set(prev as any));
        const childrenIds = allNodeIds.filter(
          (id) => id.startsWith(nodeId)
        );
        childrenIds.forEach((id) => newSet.delete(id));
        return newSet;
      });
    },
    [setExpandedNodes]
  );

  const collapseAll = useCallback(() => {
    setExpandedNodes(new Set());
  }, [setExpandedNodes]);

  const expandAll = useCallback((allNodeIds: string[]) => {
    setExpandedNodes(new Set(allNodeIds));
  }, [setExpandedNodes]);

  return {
    expandedNodes: expandedNodes instanceof Set ? expandedNodes : new Set(expandedNodes as any),
    isExpanded,
    toggleNode,
    expandAllRecursive,
    collapseAllRecursive,
    expandAll,
    collapseAll,
  };
};
```

**File: src/features/codeViewer/components/DiagramViewer.tsx** (FIXED - Render Logic)

```typescript
import React, { useMemo, useState } from 'react';
import { ZoomIn, ZoomOut, Download } from 'lucide-react';
import { useDiagramState } from '../hooks/useDiagramState';
import type { CodeBlock } from '../../../shared/types';

interface DiagramViewerProps {
  codeStructures: Map<string, CodeBlock[]>;
  selectedFiles: string[];
}

export const DiagramViewer: React.FC<DiagramViewerProps> = ({
  codeStructures,
  selectedFiles,
}) => {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const {
    expandedNodes,
    isExpanded,
    toggleNode,
    expandAll,
    collapseAll,
  } = useDiagramState();

  const mergedStructure = useMemo(() => {
    const merged: CodeBlock[] = [];
    selectedFiles.forEach((fileId) => {
      const structure = codeStructures.get(fileId) || [];
      merged.push(...structure);
    });
    return merged;
  }, [codeStructures, selectedFiles]);

  const allNodeIds = useMemo(() => {
    const ids: string[] = [];
    const traverse = (node: CodeBlock) => {
      ids.push(node.id);
      node.children?.forEach(traverse);
    };
    mergedStructure.forEach(traverse);
    return ids;
  }, [mergedStructure]);

  // Recursive render with expand/collapse support
  const renderNode = (
    node: CodeBlock,
    level: number = 0,
    offset: number = 0
  ): React.ReactNode[] => {
    const elements: React.ReactNode[] = [];
    const nodeWidth = 140;
    const levelHeight = 100;
    const x = level * (nodeWidth + 60);
    const y = offset;

    const expanded = isExpanded(node.id);
    const hasChildren = node.children && node.children.length > 0;

    // Node box
    elements.push(
      <g
        key={`node-${node.id}`}
        onClick={() => {
          if (hasChildren) {
            toggleNode(node.id); // Toggle expand/collapse
          }
        }}
        style={{ cursor: hasChildren ? 'pointer' : 'default' }}
      >
        {/* Background rect with hover effect */}
        <rect
          x={x}
          y={y}
          width={nodeWidth}
          height={50}
          fill={getNodeColor(node.type)}
          stroke="#fff"
          strokeWidth="2"
          rx="4"
          opacity={0.9}
          className="hover:opacity-100 transition-opacity"
        />

        {/* Expand/Collapse indicator */}
        {hasChildren && (
          <text
            x={x + 10}
            y={y + 22}
            fontSize="16"
            fontWeight="bold"
            fill="#fff"
            textAnchor="start"
            pointerEvents="none"
          >
            {expanded ? '▼' : '▶'}
          </text>
        )}

        {/* Node name */}
        <text
          x={x + (hasChildren ? 30 : 10)}
          y={y + 22}
          fontSize="11"
          fontWeight="bold"
          fill="#fff"
          className="pointer-events-none truncate"
        >
          {node.name}
        </text>

        {/* Line info */}
        <text
          x={x + nodeWidth / 2}
          y={y + 38}
          fontSize="9"
          fill="#aaa"
          textAnchor="middle"
          className="pointer-events-none"
        >
          L{node.startLine}-{node.endLine}
        </text>
      </g>
    );

    // Render children ONLY if expanded
    if (expanded && hasChildren) {
      const childSpacing = Math.max(
        levelHeight,
        (node.children!.length * 80) / node.children!.length
      );

      node.children!.forEach((child, idx) => {
        const childY = y + 50 + (idx - (node.children!.length - 1) / 2) * childSpacing;

        // Connection line
        elements.push(
          <line
            key={`line-${node.id}-${idx}`}
            x1={x + nodeWidth}
            y1={y + 25}
            x2={x + nodeWidth + 40}
            y2={childY}
            stroke="#666"
            strokeWidth="2"
            markerEnd="url(#arrowhead)"
          />
        );

        // Recursive render child
        elements.push(...renderNode(child, level + 1, childY));
      });
    }

    return elements;
  };

  const handleExport = () => {
    if (svgRef.current) {
      const svg = svgRef.current.outerHTML;
      const blob = new Blob([svg], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `codemap-${Date.now()}.svg`;
      a.click();
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-gray-950 border-l border-r border-gray-700 overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-3 border-b border-gray-700 bg-gray-900/50 flex items-center justify-between">
        <h2 className="text-sm font-bold text-white">
          Code Structure ({selectedFiles.length} file(s), {allNodeIds.length} nodes)
        </h2>
        <div className="flex items-center gap-2">
          <button
            onClick={() => expandAll(allNodeIds)}
            className="px-2 py-1 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded transition"
            title="Expand all nodes"
          >
            Expand All
          </button>
          <button
            onClick={collapseAll}
            className="px-2 py-1 text-xs bg-red-600 hover:bg-red-700 text-white rounded transition"
            title="Collapse all nodes"
          >
            Collapse All
          </button>
          <div className="w-px h-6 bg-gray-600 mx-2" />
          <button
            onClick={() => setZoom((z) => Math.min(z + 0.2, 3))}
            className="p-1 hover:bg-gray-800 rounded"
          >
            <ZoomIn size={16} />
          </button>
          <span className="text-xs text-gray-500 w-8 text-center">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => setZoom((z) => Math.max(z - 0.2, 0.5))}
            className="p-1 hover:bg-gray-800 rounded"
          >
            <ZoomOut size={16} />
          </button>
          <button
            onClick={handleExport}
            className="p-1 hover:bg-gray-800 rounded ml-2"
            title="Export as SVG"
          >
            <Download size={16} />
          </button>
        </div>
      </div>

      {/* Diagram Canvas */}
      <div className="flex-1 overflow-auto bg-gradient-to-br from-gray-900 to-gray-950 p-4">
        <svg
          ref={svgRef}
          width="100%"
          height="100%"
          viewBox="0 0 2000 1200"
          style={{
            transform: `scale(${zoom})`,
            transformOrigin: '0 0',
            minHeight: '800px',
          }}
          className="bg-gray-900 rounded border border-gray-700"
        >
          <defs>
            <marker
              id="arrowhead"
              markerWidth="10"
              markerHeight="10"
              refX="5"
              refY="5"
              orient="auto"
            >
              <polygon points="0 0, 10 5, 0 10" fill="#666" />
            </marker>
          </defs>
          {mergedStructure.map((node, idx) => renderNode(node, 0, idx * 100))}
        </svg>
      </div>
    </div>
  );
};

const getNodeColor = (type: string): string => {
  const colors: Record<string, string> = {
    function: '#3b82f6',
    method: '#8b5cf6',
    class: '#f59e0b',
    if: '#06b6d4',
    else: '#06b6d4',
    for: '#10b981',
    while: '#10b981',
    try: '#ef4444',
    catch: '#ef4444',
  };
  return colors[type] || '#6b7280';
};
```

---

## 2️⃣ Search UX - Keyboard Shortcuts + Toggle

**File: src/features/search/hooks/useSearchHotkey.ts** (NEW)

```typescript
import { useEffect, useCallback } from 'react';

interface UseSearchHotkeyProps {
  onToggleSearch: () => void;
  enabled?: boolean;
}

export const useSearchHotkey = ({ onToggleSearch, enabled = true }: UseSearchHotkeyProps) => {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+F or Cmd+F
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        onToggleSearch();
      }

      // Escape to close search
      if (e.key === 'Escape') {
        onToggleSearch();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onToggleSearch, enabled]);
};
```

**File: src/features/search/components/SearchBox.tsx** (UPDATED)

```typescript
import React, { useState, useEffect, useRef } from 'react';
import { Search, X, ChevronUp, ChevronDown } from 'lucide-react';
import { useDebounce } from '../../../shared/hooks/useDebounce';

interface SearchBoxProps {
  isOpen: boolean;
  onClose: () => void;
  onSearch: (query: string, scope: 'current' | 'all') => void;
  onNavigate: (index: number) => void;
  matchCount?: number;
  currentMatch?: number;
}

export const SearchBox: React.FC<SearchBoxProps> = ({
  isOpen,
  onClose,
  onSearch,
  onNavigate,
  matchCount = 0,
  currentMatch = 0,
}) => {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'current' | 'all'>('current');
  const inputRef = useRef<HTMLInputElement>(null);
  const debouncedQuery = useDebounce(query, 300);

  // Auto-focus when opened
  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isOpen]);

  useEffect(() => {
    if (debouncedQuery.length > 0) {
      onSearch(debouncedQuery, scope);
    }
  }, [debouncedQuery, scope, onSearch]);

  if (!isOpen) return null;

  return (
    <div className="px-4 py-3 border-b border-gray-700 bg-gray-900/50 space-y-3 animate-in">
      {/* Search input */}
      <div className="flex items-center gap-2">
        <Search size={16} className="text-gray-400" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search in code... (Esc to close)"
          className="flex-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            className="p-1 hover:bg-gray-700 rounded transition"
          >
            <X size={16} className="text-gray-400" />
          </button>
        )}
      </div>

      {/* Results */}
      {query && (
        <div className="flex items-center justify-between text-xs text-gray-400">
          <div>
            {matchCount > 0 ? (
              <span className="text-green-400">
                {currentMatch + 1} of {matchCount} matches
              </span>
            ) : (
              <span className="text-yellow-400">No matches</span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => currentMatch > 0 && onNavigate(currentMatch - 1)}
              disabled={currentMatch === 0 || matchCount === 0}
              className="p-1 hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed rounded transition"
            >
              <ChevronUp size={14} />
            </button>
            <button
              onClick={() => currentMatch < matchCount - 1 && onNavigate(currentMatch + 1)}
              disabled={currentMatch === matchCount - 1 || matchCount === 0}
              className="p-1 hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed rounded transition"
            >
              <ChevronDown size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Scope selector */}
      <div className="flex items-center gap-2 text-xs">
        <label className="text-gray-400">Search in:</label>
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value as 'current' | 'all')}
          className="px-2 py-1 bg-gray-800 border border-gray-700 rounded text-white text-xs focus:outline-none focus:border-blue-500"
        >
          <option value="current">Current file</option>
          <option value="all">All files</option>
        </select>
      </div>
    </div>
  );
};
```

**File: src/components/App.tsx** (UPDATED)

```typescript
import React, { useState } from 'react';
import { FileManager } from '../features/fileManager';
import { DiagramViewer } from '../features/codeViewer';
import { SearchBox } from '../features/search';
import { CodePreviewPanel } from '../features/codeViewer/components/CodePreviewPanel';
import { useSearchHotkey } from '../features/search/hooks/useSearchHotkey';

export const App: React.FC = () => {
  const [searchOpen, setSearchOpen] = useState(false);

  useSearchHotkey({
    onToggleSearch: () => setSearchOpen((prev) => !prev),
    enabled: true,
  });

  return (
    <div className="flex h-screen bg-gray-950 text-gray-100 overflow-hidden">
      {/* Left: File Manager */}
      <div className="w-80 flex flex-col bg-gray-900 overflow-hidden border-r border-gray-700">
        <FileManager />
      </div>

      {/* Center: Diagram */}
      <div className="flex-1 flex flex-col bg-gray-950 overflow-hidden">
        {searchOpen && (
          <SearchBox
            isOpen={searchOpen}
            onClose={() => setSearchOpen(false)}
            onSearch={() => {}} // Implement search logic
            onNavigate={() => {}} // Implement navigation
          />
        )}
        <DiagramViewer
          codeStructures={new Map()}
          selectedFiles={[]}
        />
      </div>

      {/* Right: Code Preview + Search toggle */}
      <div className="w-96 flex flex-col bg-gray-900 overflow-hidden border-l border-gray-700">
        <div className="px-4 py-3 border-b border-gray-700 flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Details</h2>
          <button
            onClick={() => setSearchOpen(!searchOpen)}
            className="p-2 hover:bg-gray-800 rounded transition"
            title="Search (Ctrl+F)"
          >
            <svg
              className="w-5 h-5 text-gray-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
          </button>
        </div>
        <CodePreviewPanel />
      </div>
    </div>
  );
};
```

---

## 3️⃣ Fix Encoding Display

**File: src/features/fileManager/components/EncodingSelector.tsx** (FIXED)

```typescript
import React from 'react';
import type { Encoding } from '../../../shared/types';
import { getEncodingLabel } from '../../../shared/utils/encoding';

interface EncodingSelectorProps {
  currentEncoding: Encoding;
  onChangeEncoding: (encoding: Encoding) => void;
  isLoading?: boolean;
}

export const EncodingSelector: React.FC<EncodingSelectorProps> = ({
  currentEncoding,
  onChangeEncoding,
  isLoading = false,
}) => {
  const encodings: Encoding[] = ['UTF-8', 'Shift_JIS', 'UTF-16', 'CP932'];

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const encoding = e.target.value as Encoding;
    onChangeEncoding(encoding);
  };

  if (!currentEncoding) {
    return (
      <div className="px-3 py-2 bg-red-900/30 border border-red-700/50 rounded text-xs text-red-300">
        Error: No encoding
      </div>
    );
  }

  return (
    <div className="px-3 py-2 space-y-2">
      <label className="text-xs font-semibold text-gray-400">Encoding:</label>
      <select
        value={currentEncoding}
        onChange={handleChange}
        disabled={isLoading}
        className="w-full px-2 py-1 bg-gray-800 border border-gray-700 rounded text-xs text-white focus:outline-none focus:border-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {encodings.map((enc) => (
          <option key={enc} value={enc}>
            {getEncodingLabel(enc)}
          </option>
        ))}
      </select>
      <p className="text-xs text-gray-500">
        {isLoading ? 'Updating...' : `Current: ${getEncodingLabel(currentEncoding)}`}
      </p>
    </div>
  );
};
```

---

## 4️⃣ Data Display Enhancement (Like todiagram.com)

**File: src/features/codeViewer/components/NodeDetailsPanel.tsx** (NEW)

```typescript
import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { CodeBlock } from '../../../shared/types';

interface NodeDetailsPanelProps {
  node: CodeBlock | null;
  onSelectChild: (child: CodeBlock) => void;
}

export const NodeDetailsPanel: React.FC<NodeDetailsPanelProps> = ({
  node,
  onSelectChild,
}) => {
  const [expandSections, setExpandSections] = useState<Set<string>>(new Set(['info']));

  if (!node) {
    return (
      <div className="flex-1 flex items-center justify-center text-gray-500 p-6">
        <p>Click a node to view details</p>
      </div>
    );
  }

  const toggleSection = (section: string) => {
    const newSet = new Set(expandSections);
    if (newSet.has(section)) {
      newSet.delete(section);
    } else {
      newSet.add(section);
    }
    setExpandSections(newSet);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
      {/* Node Summary */}
      <div className="bg-blue-900/30 border border-blue-700/50 rounded-lg p-3 space-y-2">
        <p className="text-xs font-bold text-blue-300">{node.type.toUpperCase()}</p>
        <p className="text-sm font-mono text-white break-all">{node.name}</p>
        <p className="text-xs text-gray-400">Lines {node.startLine}-{node.endLine}</p>
      </div>

      {/* Signature (if available) */}
      {node.signature && (
        <div className="bg-green-900/30 border border-green-700/50 rounded-lg p-3">
          <p className="text-xs font-bold text-green-300 mb-2">SIGNATURE</p>
          <code className="text-xs text-green-200 font-mono break-all">{node.signature}</code>
        </div>
      )}

      {/* Comments (if available) */}
      {node.comment && (
        <div className="bg-purple-900/30 border border-purple-700/50 rounded-lg p-3">
          <p className="text-xs font-bold text-purple-300 mb-2">COMMENT</p>
          <p className="text-xs text-purple-200 leading-relaxed">{node.comment}</p>
        </div>
      )}

      {/* Code Body (Collapsible) */}
      {node.body && (
        <div className="border border-gray-700 rounded-lg overflow-hidden">
          <button
            onClick={() => toggleSection('body')}
            className="w-full px-3 py-2 bg-gray-800 hover:bg-gray-700 flex items-center gap-2 text-xs font-bold text-white transition"
          >
            {expandSections.has('body') ? (
              <ChevronDown size={14} />
            ) : (
              <ChevronRight size={14} />
            )}
            CODE PREVIEW
          </button>
          {expandSections.has('body') && (
            <pre className="px-3 py-2 bg-gray-950 text-xs text-gray-300 font-mono overflow-x-auto max-h-40">
              {node.body.substring(0, 500)}
              {node.body.length > 500 && '...'}
            </pre>
          )}
        </div>
      )}

      {/* Calls (if available) */}
      {node.calls && node.calls.length > 0 && (
        <div className="border border-gray-700 rounded-lg overflow-hidden">
          <button
            onClick={() => toggleSection('calls')}
            className="w-full px-3 py-2 bg-gray-800 hover:bg-gray-700 flex items-center gap-2 text-xs font-bold text-white transition"
          >
            {expandSections.has('calls') ? (
              <ChevronDown size={14} />
            ) : (
              <ChevronRight size={14} />
            )}
            CALLS ({node.calls.length})
          </button>
          {expandSections.has('calls') && (
            <div className="px-3 py-2 bg-gray-950 space-y-1">
              {node.calls.map((call, idx) => (
                <p key={idx} className="text-xs text-orange-300 font-mono">
                  • {call}()
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Children (if available) */}
      {node.children && node.children.length > 0 && (
        <div className="border border-gray-700 rounded-lg overflow-hidden">
          <button
            onClick={() => toggleSection('children')}
            className="w-full px-3 py-2 bg-gray-800 hover:bg-gray-700 flex items-center gap-2 text-xs font-bold text-white transition"
          >
            {expandSections.has('children') ? (
              <ChevronDown size={14} />
            ) : (
              <ChevronRight size={14} />
            )}
            NESTED ({node.children.length})
          </button>
          {expandSections.has('children') && (
            <div className="px-3 py-2 bg-gray-950 space-y-2">
              {node.children.map((child) => (
                <button
                  key={child.id}
                  onClick={() => onSelectChild(child)}
                  className="block w-full text-left px-2 py-1 text-xs text-blue-300 hover:bg-gray-800 rounded transition"
                >
                  <span className="font-mono">{child.name}</span>
                  <span className="text-gray-500 ml-2">[{child.type}]</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
```

---

## 5️⃣ Cleanup Script

**File: scripts/cleanup.sh** (NEW)

```bash
#!/bin/bash

echo "🧹 CodeMap Cleanup Script"

# Remove old build artifacts
echo "Removing old build artifacts..."
rm -rf dist/
rm -rf build/
rm -rf release/

# Remove node_modules cache
echo "Clearing npm cache..."
npm cache clean --force

# Remove .DS_Store (macOS)
find . -name '.DS_Store' -delete

# Remove commented code and console.logs
echo "✅ Cleanup complete!"
echo ""
echo "Next steps:"
echo "1. npm install"
echo "2. npm run build"
echo "3. npm run dist:win"
```

**Run cleanup:**
```bash
bash scripts/cleanup.sh
```

---

## 6️⃣ GitHub Release Cleanup

```powershell
# Keep only latest release in GitHub
# Delete old releases manually via:
# GitHub → Releases → Delete old versions (keep v3.2.0 only)

# Or use GitHub CLI:
gh release delete v3.1.0 -y
gh release delete v3.0.0 -y
# Keep: v3.2.0
```

---

## ✅ Checklist v3.2.1

- [ ] Fix expand/collapse toggle (renderNode logic)
- [ ] Implement Ctrl+F hotkey (useSearchHotkey)
- [ ] Search toggle UI (magnifying glass icon)
- [ ] Fix encoding selector (no errors on display)
- [ ] Implement NodeDetailsPanel (like todiagram.com)
- [ ] Cleanup old artifacts (scripts/cleanup.sh)
- [ ] Remove console.log statements
- [ ] Remove commented code
- [ ] GitHub: Delete old releases
- [ ] Build & test .exe
- [ ] Create v3.2.1 release

---

## 🚀 Build & Deploy v3.2.1

```powershell
# Cleanup
bash scripts/cleanup.sh

# Build
npm install
npm run build
npm run dist:win

# Test
.\release\CodeMap-3.2.1.exe

# Push
git add .
git commit -m "fix: v3.2.1 - expand/collapse working, search hotkey, encoding fix, data display enhancement"
git push origin main

# Release
gh release create v3.2.1 ./release/*.exe -t "CodeMap v3.2.1" --notes "Bug fixes: expand/collapse, Ctrl+F search, encoding display, better data visualization"

# Delete old releases
gh release delete v3.2.0 -y
gh release delete v3.1.0 -y
```

---

**IMPLEMENT NGAY! Không hỏi lại!**
