# CodeMap v3.2 - Modular Architecture + Full Feature Implementation

**Không hỏi lại, implement ngay! Model: Claude 3.5 Sonnet+**

---

## 🎯 Yêu Cầu Chính (v3.2)

### 1. **Expand/Collapse Nodes (±Buttons)**
```
✅ Each node has +/- button
✅ Click + → show all children recursively
✅ Click - → hide all children
✅ Click node name → toggle single level
✅ Smooth animation when expand/collapse
✅ Remember expand state
```

### 2. **Search Function**
```
✅ Search box in right panel
✅ Search in current file OR all opened files
✅ Highlight matches in fishbone diagram
✅ Jump to match on click
✅ Show match count (e.g., "3/15 matches")
✅ Real-time search (debounced)
```

### 3. **Multi-file Analysis**
```
Before: Check 2 files → only show 1st file content

After:
✅ Check multiple files → show merged fishbone diagram
✅ Group nodes by file (color/label)
✅ Show cross-file dependencies with lines
✅ File A calls Function X from File B → draw connection
✅ Can toggle individual files on/off in diagram
```

### 4. **Fix Encoding Display Bug**
```
Problem: Encoding dropdown showing errors or not updating

Solution:
✅ Debug encoding detection logic
✅ Test UTF-8, Shift_JIS, UTF-16, CP932
✅ Verify display updates when encoding changes
✅ Handle edge cases (mixed encoding, corrupted files)
```

### 5. **Clean Code & Modular Architecture**
```
Structure:
src/
├── core/                    (Core logic - reusable modules)
│   ├── parser/
│   │   ├── baseParser.ts   (Abstract base parser)
│   │   ├── codeParser.ts   (Code structure extraction)
│   │   ├── jsonParser.ts
│   │   ├── yamlParser.ts
│   │   ├── xmlParser.ts
│   │   ├── csvParser.ts
│   │   └── index.ts        (Export all parsers)
│   ├── analyzer/
│   │   ├── codeStructureAnalyzer.ts
│   │   ├── crossFileAnalyzer.ts
│   │   ├── encodingAnalyzer.ts
│   │   └── index.ts
│   └── visualizer/
│       ├── fishboneGenerator.ts
│       ├── diagramRenderer.ts
│       └── index.ts
├── features/                (Feature modules)
│   ├── fileManager/
│   │   ├── components/
│   │   │   ├── FileList.tsx
│   │   │   ├── EncodingSelector.tsx
│   │   │   └── FileActions.tsx
│   │   ├── hooks/
│   │   │   ├── useFileManager.ts
│   │   │   └── useEncoding.ts
│   │   └── index.ts
│   ├── codeViewer/
│   │   ├── components/
│   │   │   ├── DiagramViewer.tsx
│   │   │   ├── NodePreview.tsx
│   │   │   └── ExpandButton.tsx
│   │   ├── hooks/
│   │   │   ├── useDiagramState.ts
│   │   │   └── useNodeExpansion.ts
│   │   └── index.ts
│   └── search/
│       ├── components/
│       │   ├── SearchBox.tsx
│       │   ├── SearchResults.tsx
│       │   └── HighlightedCode.tsx
│       ├── hooks/
│       │   ├── useSearch.ts
│       │   └── useSearchHighlight.ts
│       └── index.ts
├── shared/                  (Shared utilities)
│   ├── hooks/
│   │   ├── useDebounce.ts
│   │   ├── useLocalStorage.ts
│   │   └── useAsync.ts
│   ├── utils/
│   │   ├── path.ts
│   │   ├── string.ts
│   │   ├── array.ts
│   │   └── encoding.ts
│   ├── types/
│   │   ├── index.ts
│   │   ├── parser.ts
│   │   ├── file.ts
│   │   └── search.ts
│   └── constants/
│       ├── colors.ts
│       ├── sizes.ts
│       └── messages.ts
├── components/              (Top-level UI components)
│   ├── App.tsx
│   ├── Layout.tsx
│   └── ErrorBoundary.tsx
├── store/                   (State management)
│   ├── fileStore.ts
│   ├── diagramStore.ts
│   ├── searchStore.ts
│   └── index.ts
└── main.tsx
```

✅ **No dead code**
✅ **No unused files**
✅ **Clear module boundaries**
✅ **Easy to extend (add new parsers, features)**
```

---

## 1️⃣ Expand/Collapse Buttons

**File: src/features/codeViewer/components/ExpandButton.tsx** (NEW)

```typescript
import React from 'react';
import { ChevronDown, ChevronRight, Maximize2, Minimize2 } from 'lucide-react';

interface ExpandButtonProps {
  nodeId: string;
  isExpanded: boolean;
  hasChildren: boolean;
  onToggle: (nodeId: string) => void;
  onExpandAll?: (nodeId: string) => void;
  onCollapseAll?: (nodeId: string) => void;
}

export const ExpandButton: React.FC<ExpandButtonProps> = ({
  nodeId,
  isExpanded,
  hasChildren,
  onToggle,
  onExpandAll,
  onCollapseAll,
}) => {
  if (!hasChildren) {
    return <div className="w-6" />; // Placeholder for alignment
  }

  return (
    <div className="flex items-center gap-1">
      {/* Toggle single level */}
      <button
        onClick={() => onToggle(nodeId)}
        className="p-1 hover:bg-gray-700 rounded transition"
        title={isExpanded ? 'Collapse' : 'Expand'}
      >
        {isExpanded ? (
          <ChevronDown size={16} className="text-gray-400" />
        ) : (
          <ChevronRight size={16} className="text-gray-400" />
        )}
      </button>

      {/* Expand all children */}
      {onExpandAll && (
        <button
          onClick={() => onExpandAll(nodeId)}
          className="p-1 hover:bg-gray-700 rounded transition"
          title="Expand all children"
        >
          <Maximize2 size={14} className="text-gray-500" />
        </button>
      )}

      {/* Collapse all children */}
      {onCollapseAll && (
        <button
          onClick={() => onCollapseAll(nodeId)}
          className="p-1 hover:bg-gray-700 rounded transition"
          title="Collapse all children"
        >
          <Minimize2 size={14} className="text-gray-500" />
        </button>
      )}
    </div>
  );
};
```

**File: src/features/codeViewer/hooks/useDiagramState.ts** (NEW)

```typescript
import { useState, useCallback } from 'react';
import { useLocalStorage } from '../../../shared/hooks/useLocalStorage';

interface DiagramState {
  expandedNodes: Set<string>;
}

export const useDiagramState = () => {
  const [expandedNodes, setExpandedNodes] = useLocalStorage<string[]>(
    'codemap-expanded-nodes',
    []
  );

  const isExpanded = useCallback(
    (nodeId: string) => expandedNodes.includes(nodeId),
    [expandedNodes]
  );

  const toggleNode = useCallback(
    (nodeId: string) => {
      setExpandedNodes((prev) =>
        prev.includes(nodeId)
          ? prev.filter((id) => id !== nodeId)
          : [...prev, nodeId]
      );
    },
    [setExpandedNodes]
  );

  const expandAll = useCallback(
    (nodeId: string, allNodeIds: string[]) => {
      const related = allNodeIds.filter((id) => id.startsWith(nodeId));
      setExpandedNodes((prev) => [
        ...new Set([...prev, nodeId, ...related]),
      ]);
    },
    [setExpandedNodes]
  );

  const collapseAll = useCallback(
    (nodeId: string, allNodeIds: string[]) => {
      const related = allNodeIds.filter((id) => id.startsWith(nodeId));
      setExpandedNodes((prev) =>
        prev.filter((id) => ![nodeId, ...related].includes(id))
      );
    },
    [setExpandedNodes]
  );

  const expandAllNodes = useCallback(() => {
    // This will be called with all node IDs
    // For now, we'll implement when integrating with diagram
  }, []);

  const collapseAllNodes = useCallback(() => {
    setExpandedNodes([]);
  }, [setExpandedNodes]);

  return {
    expandedNodes,
    isExpanded,
    toggleNode,
    expandAll,
    collapseAll,
    expandAllNodes,
    collapseAllNodes,
  };
};
```

---

## 2️⃣ Search Feature

**File: src/features/search/components/SearchBox.tsx** (NEW)

```typescript
import React, { useState, useCallback } from 'react';
import { Search, X, ChevronUp, ChevronDown } from 'lucide-react';
import { useDebounce } from '../../../shared/hooks/useDebounce';

interface SearchBoxProps {
  onSearch: (query: string, scope: 'current' | 'all') => void;
  onNavigate: (index: number) => void;
  matchCount?: number;
  currentMatch?: number;
  isSearching?: boolean;
}

export const SearchBox: React.FC<SearchBoxProps> = ({
  onSearch,
  onNavigate,
  matchCount = 0,
  currentMatch = 0,
  isSearching = false,
}) => {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'current' | 'all'>('current');
  const debouncedQuery = useDebounce(query, 300);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setQuery(e.target.value);
    },
    []
  );

  React.useEffect(() => {
    if (debouncedQuery.length > 0) {
      onSearch(debouncedQuery, scope);
    }
  }, [debouncedQuery, scope, onSearch]);

  const handleClear = () => {
    setQuery('');
  };

  const handlePrevious = () => {
    if (currentMatch > 0) {
      onNavigate(currentMatch - 1);
    }
  };

  const handleNext = () => {
    if (currentMatch < matchCount - 1) {
      onNavigate(currentMatch + 1);
    }
  };

  return (
    <div className="px-4 py-3 border-b border-gray-700 bg-gray-900/50 space-y-3">
      <div className="flex items-center gap-2">
        <Search size={16} className="text-gray-400" />
        <input
          type="text"
          value={query}
          onChange={handleChange}
          placeholder="Search in code..."
          className="flex-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
        />
        {query && (
          <button
            onClick={handleClear}
            className="p-1 hover:bg-gray-700 rounded transition"
          >
            <X size={16} className="text-gray-400" />
          </button>
        )}
      </div>

      {query && (
        <div className="flex items-center justify-between text-xs text-gray-400">
          <div>
            {matchCount > 0 ? (
              <span>
                {currentMatch + 1} of {matchCount} matches
              </span>
            ) : (
              <span>No matches</span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={handlePrevious}
              disabled={currentMatch === 0 || matchCount === 0}
              className="p-1 hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed rounded transition"
            >
              <ChevronUp size={14} />
            </button>
            <button
              onClick={handleNext}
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
          className="px-2 py-1 bg-gray-800 border border-gray-700 rounded text-white text-xs"
        >
          <option value="current">Current file</option>
          <option value="all">All open files</option>
        </select>
      </div>
    </div>
  );
};
```

**File: src/features/search/hooks/useSearch.ts** (NEW)

```typescript
import { useState, useCallback } from 'react';

export interface SearchMatch {
  fileId: string;
  nodeId: string;
  lineNumber: number;
  column: number;
  text: string;
}

export const useSearch = () => {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0);

  const search = useCallback(
    (q: string, data: any[], scope: 'current' | 'all') => {
      if (!q.trim()) {
        setMatches([]);
        setCurrentMatchIndex(0);
        return;
      }

      const newMatches: SearchMatch[] = [];
      const regex = new RegExp(q, 'gi');

      // Search in code blocks
      data.forEach((item, idx) => {
        if (item.name && item.name.match(regex)) {
          newMatches.push({
            fileId: 'current',
            nodeId: item.id,
            lineNumber: item.startLine,
            column: 0,
            text: item.name,
          });
        }

        if (item.body && item.body.match(regex)) {
          const lines = item.body.split('\n');
          lines.forEach((line: string, lineIdx: number) => {
            if (line.match(regex)) {
              newMatches.push({
                fileId: 'current',
                nodeId: item.id,
                lineNumber: item.startLine + lineIdx,
                column: 0,
                text: line.trim(),
              });
            }
          });
        }
      });

      setMatches(newMatches);
      setCurrentMatchIndex(0);
      setQuery(q);
    },
    []
  );

  const navigateToMatch = useCallback((index: number) => {
    if (index >= 0 && index < matches.length) {
      setCurrentMatchIndex(index);
    }
  }, [matches]);

  return {
    query,
    matches,
    currentMatchIndex,
    search,
    navigateToMatch,
  };
};
```

---

## 3️⃣ Multi-file Analysis

**File: src/core/analyzer/crossFileAnalyzer.ts** (ENHANCED)

```typescript
export interface FileReference {
  fromFile: string;
  toFile: string;
  functionName: string;
  fromLine: number;
  toLine: number;
  type: 'call' | 'import' | 'reference';
}

export const analyzeCrossFileReferences = (
  files: Array<{ path: string; content: string; nodeId: string }>,
  codeStructures: Map<string, any[]>
): FileReference[] => {
  const references: FileReference[] = [];
  const exportMap = new Map<string, Set<string>>();

  // Build export map (what each file exports)
  files.forEach((file) => {
    const structure = codeStructures.get(file.nodeId) || [];
    const exports = new Set<string>();

    structure.forEach((node: any) => {
      if (node.type === 'function' || node.type === 'method' || node.type === 'class') {
        exports.add(node.name);
      }
    });

    exportMap.set(file.path, exports);
  });

  // Find cross-file references
  files.forEach((file) => {
    const structure = codeStructures.get(file.nodeId) || [];

    structure.forEach((node: any) => {
      if (node.calls && Array.isArray(node.calls)) {
        node.calls.forEach((callName: string) => {
          // Check if this function is defined in another file
          for (const [otherPath, exports] of exportMap.entries()) {
            if (otherPath !== file.path && exports.has(callName)) {
              const targetStructure = codeStructures.get(otherPath);
              const targetNode = targetStructure?.find((n: any) => n.name === callName);

              references.push({
                fromFile: file.path,
                toFile: otherPath,
                functionName: callName,
                fromLine: node.startLine,
                toLine: targetNode?.startLine || 0,
                type: 'call',
              });
            }
          }
        });
      }
    });
  });

  return references;
};
```

**File: src/features/codeViewer/components/DiagramViewer.tsx** (UPDATED)

```typescript
import React, { useMemo, useState } from 'react';
import { useAnalysisStore } from '../../../store';
import { ExpandButton } from './ExpandButton';
import { useDiagramState } from '../hooks/useDiagramState';
import type { CodeBlock, FileReference } from '../../../types';

interface DiagramViewerProps {
  codeStructures: Map<string, CodeBlock[]>;
  crossReferences: FileReference[];
  selectedFiles: string[];
}

export const DiagramViewer: React.FC<DiagramViewerProps> = ({
  codeStructures,
  crossReferences,
  selectedFiles,
}) => {
  const {
    isExpanded,
    toggleNode,
    expandAll,
    collapseAll,
  } = useDiagramState();

  const svgRef = React.useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);

  // Merge all code structures from selected files
  const mergedStructure = useMemo(() => {
    const merged: CodeBlock[] = [];
    selectedFiles.forEach((fileId) => {
      const structure = codeStructures.get(fileId) || [];
      merged.push(...structure);
    });
    return merged;
  }, [codeStructures, selectedFiles]);

  const renderNode = (
    node: CodeBlock,
    level: number = 0,
    offset: number = 0
  ): React.ReactNode[] => {
    const expanded = isExpanded(node.id);
    const hasChildren = node.children && node.children.length > 0;

    const elements: React.ReactNode[] = [];
    const nodeWidth = 140;
    const levelHeight = 100;
    const x = level * (nodeWidth + 60);
    const y = offset;

    // Node container
    elements.push(
      <g key={`node-${node.id}`}>
        {/* Node background */}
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
          style={{ cursor: 'pointer' }}
          onClick={() => toggleNode(node.id)}
        />

        {/* Expand/Collapse indicator */}
        <text
          x={x + 8}
          y={y + 20}
          fontSize="14"
          fontWeight="bold"
          fill="#fff"
        >
          {hasChildren && expanded ? '−' : hasChildren ? '+' : ' '}
        </text>

        {/* Node name */}
        <text
          x={x + 25}
          y={y + 20}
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
          y={y + 35}
          fontSize="9"
          fill="#aaa"
          textAnchor="middle"
          className="pointer-events-none"
        >
          L{node.startLine}-{node.endLine}
        </text>
      </g>
    );

    // Render children if expanded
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

        // Recursive render
        elements.push(...renderNode(child, level + 1, childY));
      });
    }

    return elements;
  };

  // Draw cross-file references
  const renderCrossFileReferences = (): React.ReactNode[] => {
    return crossReferences.map((ref, idx) => (
      <line
        key={`ref-${idx}`}
        x1={100}
        y1={ref.fromLine * 10}
        x2={400}
        y2={ref.toLine * 10}
        stroke="#ff6b6b"
        strokeWidth="1"
        strokeDasharray="5,5"
        opacity={0.6}
      />
    ));
  };

  return (
    <div className="flex-1 flex flex-col bg-gray-950 border-l border-r border-gray-700 overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-3 border-b border-gray-700 bg-gray-900/50 flex items-center justify-between">
        <h2 className="text-sm font-bold text-white">Code Structure ({selectedFiles.length} file(s))</h2>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {}} // Implement expand all
            className="px-2 py-1 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded transition"
          >
            Expand All
          </button>
          <button
            onClick={() => collapseAll('root', [])}
            className="px-2 py-1 text-xs bg-red-600 hover:bg-red-700 text-white rounded transition"
          >
            Collapse All
          </button>
        </div>
      </div>

      {/* Diagram */}
      <div className="flex-1 overflow-auto bg-gradient-to-br from-gray-900 to-gray-950 p-4">
        <svg
          ref={svgRef}
          width="100%"
          height="100%"
          viewBox="0 0 1600 1000"
          style={{ transform: `scale(${zoom})`, transformOrigin: '0 0' }}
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
          {mergedStructure.map((node, idx) => renderNode(node, 0, idx * 80))}
          {renderCrossFileReferences()}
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

## 4️⃣ Fix Encoding Bug

**File: src/shared/utils/encoding.ts** (FIXED)

```typescript
import type { Encoding } from '../types';

export const decodeBuffer = (buffer: Buffer, encoding: Encoding): string => {
  try {
    switch (encoding) {
      case 'UTF-8':
        return buffer.toString('utf-8');

      case 'Shift_JIS': {
        // Use TextDecoder for proper Shift_JIS support
        try {
          const decoder = new TextDecoder('shift_jis');
          return decoder.decode(buffer);
        } catch (e) {
          // Fallback: try manual conversion
          console.warn('TextDecoder Shift_JIS failed, using fallback');
          return buffer.toString('binary');
        }
      }

      case 'UTF-16':
        // Auto-detect BOM
        if (buffer[0] === 0xff && buffer[1] === 0xfe) {
          return buffer.toString('utf16le');
        } else if (buffer[0] === 0xfe && buffer[1] === 0xff) {
          return buffer.toString('utf16be');
        }
        return buffer.toString('utf16le');

      case 'CP932':
        // CP932 is Windows Shift_JIS
        try {
          const decoder = new TextDecoder('shift_jis');
          return decoder.decode(buffer);
        } catch {
          return buffer.toString('binary');
        }

      default:
        return buffer.toString('utf-8');
    }
  } catch (err) {
    console.error(`Encoding error (${encoding}):`, err);
    return buffer.toString('utf-8'); // Final fallback
  }
};

export const detectEncoding = (buffer: Buffer): Encoding => {
  // BOM detection
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return 'UTF-8';
  }

  if (buffer.length >= 2) {
    if (buffer[0] === 0xff && buffer[1] === 0xfe) return 'UTF-16';
    if (buffer[0] === 0xfe && buffer[1] === 0xff) return 'UTF-16';
  }

  // Heuristic: Look for Shift_JIS multi-byte patterns
  let shiftJisScore = 0;
  for (let i = 0; i < Math.min(buffer.length, 1000); i++) {
    const byte = buffer[i];
    // Shift_JIS lead bytes
    if ((byte >= 0x81 && byte <= 0x9f) || (byte >= 0xe0 && byte <= 0xef)) {
      if (i + 1 < buffer.length) {
        const nextByte = buffer[i + 1];
        // Valid Shift_JIS trail byte
        if ((nextByte >= 0x40 && nextByte <= 0x7e) || (nextByte >= 0x80 && nextByte <= 0xfc)) {
          shiftJisScore += 2;
          i++; // Skip trail byte
        }
      }
    }
  }

  if (shiftJisScore > 5) {
    return 'Shift_JIS';
  }

  // Default
  return 'UTF-8';
};

export const getEncodingLabel = (encoding: Encoding): string => {
  const labels: Record<Encoding, string> = {
    'UTF-8': 'UTF-8 (Unicode)',
    'Shift_JIS': 'Shift_JIS (日本語)',
    'UTF-16': 'UTF-16',
    'CP932': 'CP932 (Windows)',
  };
  return labels[encoding];
};
```

---

## 5️⃣ Shared Hooks (Reusable)

**File: src/shared/hooks/useDebounce.ts** (NEW)

```typescript
import { useState, useEffect } from 'react';

export const useDebounce = <T>(value: T, delay: number): T => {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);

    return () => clearTimeout(handler);
  }, [value, delay]);

  return debouncedValue;
};
```

**File: src/shared/hooks/useLocalStorage.ts** (NEW)

```typescript
import { useState, useCallback } from 'react';

export const useLocalStorage = <T>(
  key: string,
  initialValue: T
): [T, (value: T | ((prev: T) => T)) => void] => {
  const [storedValue, setStoredValue] = useState<T>(() => {
    try {
      const item = window.localStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (err) {
      console.error('localStorage read error:', err);
      return initialValue;
    }
  });

  const setValue = useCallback(
    (value: T | ((prev: T) => T)) => {
      try {
        const valueToStore = value instanceof Function ? value(storedValue) : value;
        setStoredValue(valueToStore);
        window.localStorage.setItem(key, JSON.stringify(valueToStore));
      } catch (err) {
        console.error('localStorage write error:', err);
      }
    },
    [key, storedValue]
  );

  return [storedValue, setValue];
};
```

---

## 6️⃣ Types Definition

**File: src/shared/types/index.ts** (UPDATED)

```typescript
export type Encoding = 'UTF-8' | 'Shift_JIS' | 'UTF-16' | 'CP932';

export interface CodeBlock {
  id: string;
  type: 'function' | 'method' | 'class' | 'if' | 'else' | 'for' | 'while' | 'try' | 'catch';
  name: string;
  startLine: number;
  endLine: number;
  signature?: string;
  body?: string;
  children?: CodeBlock[];
  calls?: string[];
  comment?: string;
}

export interface CodeFile {
  path: string;
  content: string;
  encoding: Encoding;
  active: boolean;
}

export interface FileReference {
  fromFile: string;
  toFile: string;
  functionName: string;
  fromLine: number;
  toLine: number;
  type: 'call' | 'import' | 'reference';
}

export interface SearchMatch {
  fileId: string;
  nodeId: string;
  lineNumber: number;
  column: number;
  text: string;
}
```

---

## 7️⃣ Store Structure (Modular)

**File: src/store/fileStore.ts** (NEW)

```typescript
import { create } from 'zustand';
import type { CodeFile } from '../shared/types';

interface FileStore {
  files: CodeFile[];
  selectedFileId: string | null;
  addFile: (file: CodeFile) => void;
  removeFile: (path: string) => void;
  toggleFile: (path: string) => void;
  updateEncoding: (path: string, encoding: string) => void;
  setSelectedFile: (path: string | null) => void;
  clearAll: () => void;
}

export const useFileStore = create<FileStore>((set) => ({
  files: [],
  selectedFileId: null,
  addFile: (file) =>
    set((state) => ({
      files: [...state.files, file],
      selectedFileId: file.path,
    })),
  removeFile: (path) =>
    set((state) => ({
      files: state.files.filter((f) => f.path !== path),
      selectedFileId: state.selectedFileId === path ? null : state.selectedFileId,
    })),
  toggleFile: (path) =>
    set((state) => ({
      files: state.files.map((f) =>
        f.path === path ? { ...f, active: !f.active } : f
      ),
    })),
  updateEncoding: (path, encoding) =>
    set((state) => ({
      files: state.files.map((f) =>
        f.path === path ? { ...f, encoding: encoding as any } : f
      ),
    })),
  setSelectedFile: (path) => set({ selectedFileId: path }),
  clearAll: () => set({ files: [], selectedFileId: null }),
}));
```

**File: src/store/diagramStore.ts** (NEW)

```typescript
import { create } from 'zustand';
import type { CodeBlock } from '../shared/types';

interface DiagramStore {
  codeStructures: Map<string, CodeBlock[]>;
  selectedNode: CodeBlock | null;
  setCoder Structures: (fileId: string, structure: CodeBlock[]) => void;
  setSelectedNode: (node: CodeBlock | null) => void;
}

export const useDiagramStore = create<DiagramStore>((set) => ({
  codeStructures: new Map(),
  selectedNode: null,
  setCodeStructures: (fileId, structure) =>
    set((state) => {
      const newMap = new Map(state.codeStructures);
      newMap.set(fileId, structure);
      return { codeStructures: newMap };
    }),
  setSelectedNode: (node) => set({ selectedNode: node }),
}));
```

**File: src/store/searchStore.ts** (NEW)

```typescript
import { create } from 'zustand';
import type { SearchMatch } from '../shared/types';

interface SearchStore {
  query: string;
  matches: SearchMatch[];
  currentMatchIndex: number;
  setQuery: (query: string) => void;
  setMatches: (matches: SearchMatch[]) => void;
  setCurrentMatchIndex: (index: number) => void;
  clear: () => void;
}

export const useSearchStore = create<SearchStore>((set) => ({
  query: '',
  matches: [],
  currentMatchIndex: 0,
  setQuery: (query) => set({ query }),
  setMatches: (matches) => set({ matches, currentMatchIndex: 0 }),
  setCurrentMatchIndex: (index) => set({ currentMatchIndex: index }),
  clear: () => set({ query: '', matches: [], currentMatchIndex: 0 }),
}));
```

---

## 8️⃣ Cleanup Checklist

**Remove:**
- [ ] Old `Visualization.tsx` (replaced by DiagramViewer)
- [ ] Old `DetailsPanel.tsx` (replaced by CodePreviewPanel)
- [ ] Unused parsers/utilities
- [ ] Commented-out code
- [ ] Dead imports
- [ ] Test files (if any)

**Keep:**
- [ ] `src/core/parser/*` - Core parsers
- [ ] `src/core/analyzer/*` - Analysis engines
- [ ] `src/features/*` - Feature modules
- [ ] `src/shared/*` - Reusable utilities
- [ ] `src/store/*` - State management
- [ ] `electron/*` - Electron main process

---

## ✅ Implementation Checklist

- [ ] ExpandButton.tsx + useDiagramState.ts
- [ ] SearchBox.tsx + useSearch.ts + useSearchHighlight.ts
- [ ] CrossFileAnalyzer enhanced
- [ ] DiagramViewer updated (multi-file support)
- [ ] Encoding fix (decodeBuffer + detectEncoding)
- [ ] Shared hooks (useDebounce, useLocalStorage)
- [ ] Store refactored (fileStore, diagramStore, searchStore)
- [ ] Types updated (src/shared/types/index.ts)
- [ ] Remove dead code + unused files
- [ ] Update App.tsx to use new structure
- [ ] Test all features

---

## 🚀 Build & Deploy

```powershell
# Clean
rm -r dist/, build/, release/ -Force

# Build
npm run build

# Package
npm run dist:win

# Test
.\release\CodeMap-1.0.0-portable.exe
```

---

## 📋 Git Workflow

```bash
# Commit with feature branches
git checkout -b feat/expand-collapse
git add .
git commit -m "feat: add expand/collapse nodes with ±buttons"
git push origin feat/expand-collapse

# Create PR (or merge to main)
git checkout main
git merge feat/expand-collapse

# Tag release
git tag v3.2.0
git push origin v3.2.0

# Create GitHub release
gh release create v3.2.0 ./release/*.exe --title "CodeMap v3.2" --notes "Expand/collapse, search, multi-file analysis, modular architecture"
```

---

**IMPLEMENT NGAY! Không hỏi lại! Modular, clean, maintainable!**
