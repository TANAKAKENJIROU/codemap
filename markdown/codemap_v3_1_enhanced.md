# CodeMap v3.1 - Enhanced Code Analysis + Cross-file Linking + Fix Encoding

**Cursor: Implement ngay! Không hỏi lại!**

---

## 🎯 Yêu Cầu Chính (v3.1 Enhancements)

### 1. **Fishbone: Show Only Code Structure**
```
Current: Shows raw JSON/XML structure
New: Extract code structure:
  ✅ Functions/Methods only
  ✅ Class definitions
  ✅ Conditionals (if/else)
  ✅ Loops (for/while)
  ✅ Try/catch blocks
  ✅ Async/await patterns
  ✅ Variable declarations (top-level)

NOT showing: primitive values, strings, numbers
```

### 2. **Click Node → Expand Code Preview**
```
Before: Just show node info in Details panel

After: When click node (function/condition/loop):
  ✅ Show full source code of that block
  ✅ Syntax highlighting
  ✅ Line numbers (relative to code block)
  ✅ Code indentation preserved
  ✅ Collapsible sections (show/hide implementation)

Example:
┌─ function getProductList() ─┐
│ Line 45-78                   │
│ async getProductList() {      │
│   const config = getConfig(); │
│   const data = await fetch(); │
│   return data;               │
│ }                            │
└──────────────────────────────┘
```

### 3. **Fix Encoding Selector**
```
Problem: Current encoding dropdown not working properly

Solution:
1. Detect encoding BEFORE displaying (in FileManager)
2. Show detected encoding in dropdown (not blank)
3. Manual selection changes how file is read/displayed
4. When select new encoding → re-parse file with new encoding
5. Update Details panel to show current encoding

Flow:
File load → detect encoding (UTF-8/Shift_JIS/etc)
  ↓
Show in dropdown: "UTF-8 (Detected)" or "Shift_JIS (Detected)"
  ↓
User select different → re-decode file
  ↓
Update diagram + Details panel
```

### 4. **Cross-file Linking (When Multiple Files Selected)**
```
Example:
- File A (product_list_inc.aspx) calls getProductListByCond()
- File B (product_list.aspx) defines getProductListByCond()

When both checked:
✅ Draw connection line from File A → File B
✅ Label on line: "getProductListByCond()"
✅ Click line → show:
   - Where called (File A, line X)
   - Where defined (File B, line Y)
   - Full function signature + doc

Implementation:
1. Parse all active files for exports (functions, methods)
2. Parse all active files for imports/calls
3. Build dependency graph between files
4. Draw edges in fishbone for cross-file calls
5. Color code: internal (green), external (blue), missing (red)
```

### 5. **GitHub + Deploy**
```
✅ Create private repo on GitHub
✅ Push latest code
✅ Build .exe
✅ Create release with .exe files
✅ Report success + link
```

---

## 🏗️ Architecture Changes

```
src/
├── components/
│   ├── DiagramViewer.tsx        (ENHANCE - show code structure only)
│   ├── CodePreviewPanel.tsx     (NEW - expanded code display)
│   ├── FileManager.tsx          (FIX - encoding selector working)
│   ├── CrossFileLinking.tsx     (NEW - show file dependencies)
│   └── App.tsx
├── parser/
│   ├── codeParser.ts           (ENHANCE - extract structure + code blocks)
│   ├── codePreprocessor.ts     (NEW - group code by blocks)
│   ├── crossFileLinker.ts      (NEW - detect inter-file dependencies)
│   └── encodingDetector.ts     (FIX - proper detection/conversion)
├── types/
│   └── index.ts                (ADD CodeBlock interface)
└── utils/
    └── codeExtractor.ts        (NEW - extract functions/conditions/loops)
```

---

## 1️⃣ Enhanced Code Parser - Extract Structure Only

**File: src/utils/codeExtractor.ts** (NEW)

```typescript
export interface CodeBlock {
  id: string;
  type: 'function' | 'method' | 'class' | 'if' | 'else' | 'for' | 'while' | 'try' | 'catch' | 'variable';
  name: string;
  startLine: number;
  endLine: number;
  signature?: string;
  body?: string; // Full code of this block
  children?: CodeBlock[]; // Nested blocks (conditions inside function, etc)
  calls?: string[]; // Functions called from this block
  comment?: string;
  language?: string;
}

// Extract code blocks from source
export const extractCodeStructure = (content: string, language: 'typescript' | 'python' | 'csharp' | 'aspx'): CodeBlock[] => {
  const blocks: CodeBlock[] = [];
  const lines = content.split('\n');

  if (language === 'typescript' || language === 'aspx') {
    // Extract TypeScript/JavaScript/C#
    blocks.push(...extractJSStructure(content, lines));
  } else if (language === 'python') {
    blocks.push(...extractPythonStructure(content, lines));
  } else if (language === 'csharp') {
    blocks.push(...extractCSharpStructure(content, lines));
  }

  return blocks;
};

// Extract JavaScript/TypeScript structure
const extractJSStructure = (content: string, lines: string[]): CodeBlock[] => {
  const blocks: CodeBlock[] = [];
  let blockStack: CodeBlock[] = [];

  // Regex patterns
  const functionRegex = /(?:async\s+)?(?:function\s+)?(\w+)\s*\(([^)]*)\)\s*(?::\s*\w+)?\s*{/g;
  const classRegex = /class\s+(\w+)(?:\s+extends\s+\w+)?\s*{/g;
  const ifRegex = /if\s*\(([^)]+)\)\s*{/g;
  const elseRegex = /else\s*{/g;
  const forRegex = /for\s*\(([^)]+)\)\s*{/g;
  const whileRegex = /while\s*\(([^)]+)\)\s*{/g;
  const tryRegex = /try\s*{/g;
  const catchRegex = /catch\s*\([^)]+\)\s*{/g;
  const callRegex = /(\w+)\(/g;

  let match;
  const blockMap = new Map<number, CodeBlock>();

  // Find functions
  while ((match = functionRegex.exec(content)) !== null) {
    const name = match[1];
    const params = match[2];
    const startLine = content.substring(0, match.index).split('\n').length;
    const endLine = findBlockEnd(content, match.index + match[0].length);

    const block: CodeBlock = {
      id: `func-${name}-${startLine}`,
      type: 'function',
      name: name,
      startLine,
      endLine,
      signature: `${name}(${params})`,
      body: extractBlockCode(content, match.index, endLine),
      children: [],
      calls: extractCalls(content.substring(match.index, endLine)),
    };

    blocks.push(block);
    blockMap.set(startLine, block);
  }

  // Find classes
  while ((match = classRegex.exec(content)) !== null) {
    const name = match[1];
    const startLine = content.substring(0, match.index).split('\n').length;
    const endLine = findBlockEnd(content, match.index + match[0].length);

    blocks.push({
      id: `class-${name}-${startLine}`,
      type: 'class',
      name: name,
      startLine,
      endLine,
      body: extractBlockCode(content, match.index, endLine),
      children: [],
    });
  }

  // Find if/else/loops
  const conditionRegex = /(if|else|for|while|try|catch)\s*[\(\{]/g;
  while ((match = conditionRegex.exec(content)) !== null) {
    const keyword = match[1];
    const startLine = content.substring(0, match.index).split('\n').length;
    const endLine = findBlockEnd(content, match.index + match[0].length);

    const block: CodeBlock = {
      id: `${keyword}-${startLine}`,
      type: keyword as any,
      name: `${keyword} block`,
      startLine,
      endLine,
      body: extractBlockCode(content, match.index, endLine),
      children: [],
    };

    // Find parent function
    const parentFunc = Array.from(blockMap.values()).find(b => 
      b.startLine < startLine && b.endLine > endLine
    );

    if (parentFunc) {
      parentFunc.children = parentFunc.children || [];
      parentFunc.children.push(block);
    } else {
      blocks.push(block);
    }
  }

  return blocks;
};

// Similar for Python and C#...
const extractPythonStructure = (content: string, lines: string[]): CodeBlock[] => {
  // Implementation similar to extractJSStructure
  // But using Python-specific patterns (def, class, etc)
  return [];
};

const extractCSharpStructure = (content: string, lines: string[]): CodeBlock[] => {
  // Implementation for C#/ASP.NET
  // Find public/private methods, classes, properties
  return [];
};

// Helper: Find matching closing brace
const findBlockEnd = (content: string, startPos: number): number => {
  let braceCount = 1;
  for (let i = startPos; i < content.length; i++) {
    if (content[i] === '{') braceCount++;
    if (content[i] === '}') {
      braceCount--;
      if (braceCount === 0) {
        return content.substring(0, i).split('\n').length;
      }
    }
  }
  return content.split('\n').length;
};

// Helper: Extract code for a block
const extractBlockCode = (content: string, startPos: number, endLine: number): string => {
  const lines = content.split('\n');
  const startLine = content.substring(0, startPos).split('\n').length;
  return lines.slice(startLine - 1, endLine).join('\n');
};

// Helper: Find all function calls in a code block
const extractCalls = (code: string): string[] => {
  const calls: string[] = [];
  const regex = /(\w+)\s*\(/g;
  let match;
  const seen = new Set<string>();

  while ((match = regex.exec(code)) !== null) {
    const name = match[1];
    if (!seen.has(name) && !['if', 'for', 'while', 'switch', 'catch'].includes(name)) {
      calls.push(name);
      seen.add(name);
    }
  }

  return calls;
};
```

---

## 2️⃣ Code Preview Panel (Right Side - Expanded)

**File: src/components/CodePreviewPanel.tsx** (NEW)

```typescript
import React, { useState } from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import { ChevronDown, ChevronRight } from 'lucide-react';
import SyntaxHighlighter from 'react-syntax-highlighter';
import { atomOneDark } from 'react-syntax-highlighter/dist/esm/styles/hljs';
import type { CodeBlock } from '../utils/codeExtractor';

export const CodePreviewPanel: React.FC = () => {
  const { selectedNode, selectedFile } = useAnalysisStore();
  const [expanded, setExpanded] = useState(true);

  if (!selectedNode || !selectedNode.body) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-900 border-l border-gray-700 text-gray-500 p-6">
        <div className="text-center">
          <p className="text-lg">👆 Click a code block to preview</p>
        </div>
      </div>
    );
  }

  const block = selectedNode as CodeBlock;
  const language = detectLanguage(selectedFile?.path || '');

  const handleCopy = () => {
    navigator.clipboard.writeText(block.body || '');
    alert('Copied to clipboard!');
  };

  return (
    <div className="flex-1 flex flex-col bg-gray-900 border-l border-gray-700 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-700 bg-gray-900/50 space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Code Preview</h2>
          <button
            onClick={() => setExpanded(!expanded)}
            className="p-1 hover:bg-gray-800 rounded"
          >
            {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          </button>
        </div>

        {/* Block Info */}
        {expanded && (
          <div className="text-xs text-gray-400 space-y-1">
            <p>Type: <span className="text-blue-400">{block.type}</span></p>
            <p>Name: <span className="text-white font-mono">{block.name}</span></p>
            <p>Lines: <span className="text-gray-300">{block.startLine}-{block.endLine}</span></p>
            {block.signature && (
              <p>Signature: <span className="text-green-400 font-mono text-xs break-all">{block.signature}</span></p>
            )}
            {block.calls && block.calls.length > 0 && (
              <div>
                <p>Calls: <span className="text-purple-400">{block.calls.join(', ')}</span></p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Code Display */}
      {expanded && block.body && (
        <div className="flex-1 overflow-auto">
          <SyntaxHighlighter
            language={language}
            style={atomOneDark}
            showLineNumbers
            lineNumberStart={block.startLine}
            customStyle={{
              margin: 0,
              padding: '16px',
              fontSize: '11px',
              lineHeight: '1.5',
              fontFamily: 'Fira Code, Courier New, monospace',
              backgroundColor: '#0f172a',
            }}
          >
            {block.body}
          </SyntaxHighlighter>
        </div>
      )}

      {/* Footer */}
      {expanded && (
        <div className="px-4 py-3 border-t border-gray-700 flex gap-2">
          <button
            onClick={handleCopy}
            className="flex-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded text-sm transition"
          >
            Copy Code
          </button>
        </div>
      )}
    </div>
  );
};

const detectLanguage = (filePath: string): string => {
  const path = filePath.toLowerCase();
  if (path.endsWith('.ts') || path.endsWith('.tsx')) return 'typescript';
  if (path.endsWith('.js') || path.endsWith('.jsx')) return 'javascript';
  if (path.endsWith('.py')) return 'python';
  if (path.endsWith('.cs') || path.endsWith('.aspx')) return 'csharp';
  return 'text';
};
```

---

## 3️⃣ Fix Encoding Selector

**File: src/components/FileManager.tsx - REPLACE handleAddFile + ADD encoding change handler**

```typescript
const handleAddFile = async () => {
  try {
    const result = await (window as any).electron?.ipcRenderer?.invoke?.('open-file-dialog');
    if (result?.filePaths?.length > 0) {
      const filePath = result.filePaths[0];
      
      // Read file as binary buffer
      const buffer = await (window as any).electron?.ipcRenderer?.invoke?.('read-file-buffer', filePath);
      
      // AUTO-DETECT encoding
      const detected = detectEncoding(buffer);
      
      // DECODE with detected encoding
      let content = decodeBuffer(buffer, detected);
      
      // AUTO-DETECT format
      const format = detectFormat(content);
      const parsed = parseData(content, format);
      
      // Add file with detected encoding
      addFile(filePath, content, detected);
      
      // Set initial data
      setSelectedData({
        format,
        data: parsed,
        encoding: detected,
        raw: content,
      });
    }
  } catch (err) {
    console.error('Error:', err);
    alert(`Error: ${err}`);
  }
};

// NEW: Handle encoding change
const handleEncodingChange = async (index: number, newEncoding: Encoding) => {
  const file = files[index];
  if (!file) return;

  try {
    // Re-read file with new encoding
    const buffer = await (window as any).electron?.ipcRenderer?.invoke?.('read-file-buffer', file.path);
    const content = decodeBuffer(buffer, newEncoding);

    // Update file
    const newFiles = [...files];
    newFiles[index] = {
      ...file,
      content,
      encoding: newEncoding,
    };

    // Update store
    setFiles(newFiles);
    
    // Re-analyze with new encoding
    if (file.active) {
      const format = detectFormat(content);
      const parsed = parseData(content, format);
      setSelectedData({
        format,
        data: parsed,
        encoding: newEncoding,
        raw: content,
      });
    }
  } catch (err) {
    console.error('Encoding conversion error:', err);
    alert(`Encoding conversion failed: ${err}`);
  }
};

// Helper: Decode buffer with specific encoding
const decodeBuffer = (buffer: Buffer, encoding: Encoding): string => {
  try {
    if (encoding === 'UTF-8') {
      return buffer.toString('utf-8');
    } else if (encoding === 'Shift_JIS') {
      // Use TextDecoder API for Shift_JIS
      const decoder = new TextDecoder('shift_jis');
      return decoder.decode(buffer);
    } else if (encoding === 'UTF-16') {
      return buffer.toString('utf-16le');
    } else if (encoding === 'CP932') {
      // CP932 is Windows version of Shift_JIS
      const decoder = new TextDecoder('shift_jis');
      return decoder.decode(buffer);
    }
  } catch (err) {
    console.warn(`Decoding with ${encoding} failed, fallback to UTF-8:`, err);
    return buffer.toString('utf-8');
  }
  return buffer.toString('utf-8');
};

// In JSX - Update encoding selector:
{selectedFile && (
  <div className="p-3 bg-blue-900/30 border border-blue-700/50 rounded-lg">
    <p className="text-xs text-blue-300 mb-2 font-semibold">Encoding:</p>
    <select
      value={selectedFile.encoding || 'UTF-8'}
      onChange={(e) => {
        const idx = files.findIndex(f => f.path === selectedFile.path);
        if (idx !== -1) {
          handleEncodingChange(idx, e.target.value as Encoding);
        }
      }}
      className="w-full px-2 py-1 bg-gray-800 border border-gray-700 rounded text-xs text-white"
    >
      <option value="UTF-8">UTF-8 (Unicode)</option>
      <option value="Shift_JIS">Shift_JIS (日本語)</option>
      <option value="UTF-16">UTF-16</option>
      <option value="CP932">CP932 (Windows)</option>
    </select>
  </div>
)}
```

---

## 4️⃣ Cross-File Linking

**File: src/parser/crossFileLinker.ts** (NEW)

```typescript
export interface FileDependency {
  from: string; // Source file path
  to: string;   // Target file path
  functionName: string; // Function being called
  lineNumber: number;
  type: 'import' | 'call' | 'reference';
}

export interface FileExport {
  filePath: string;
  exports: {
    functionName: string;
    type: 'function' | 'method' | 'class';
    lineNumber: number;
  }[];
}

export const analyzeFileExports = (filePath: string, content: string): FileExport => {
  const exports: FileExport['exports'] = [];

  // Extract functions/methods/classes
  const functionRegex = /(?:export\s+)?(?:async\s+)?(?:function|const|let)\s+(\w+)\s*\(/g;
  const classRegex = /(?:export\s+)?class\s+(\w+)/g;
  const methodRegex = /(?:public|private|protected)?\s+(?:async\s+)?(\w+)\s*\(/g;

  let match;
  
  while ((match = functionRegex.exec(content)) !== null) {
    const lineNumber = content.substring(0, match.index).split('\n').length;
    exports.push({
      functionName: match[1],
      type: 'function',
      lineNumber,
    });
  }

  while ((match = classRegex.exec(content)) !== null) {
    const lineNumber = content.substring(0, match.index).split('\n').length;
    exports.push({
      functionName: match[1],
      type: 'class',
      lineNumber,
    });
  }

  return { filePath, exports };
};

export const analyzeCrossFileDependencies = (
  files: Array<{ path: string; content: string }>,
  allExports: FileExport[]
): FileDependency[] => {
  const dependencies: FileDependency[] = [];

  files.forEach((file) => {
    // Find all function calls in this file
    const callRegex = /(\w+)\s*\(/g;
    let match;

    while ((match = callRegex.exec(file.content)) !== null) {
      const functionName = match[1];
      const lineNumber = file.content.substring(0, match.index).split('\n').length;

      // Check if function is exported by another file
      allExports.forEach((exp) => {
        if (exp.filePath !== file.path) {
          const funcExport = exp.exports.find(e => e.functionName === functionName);
          if (funcExport) {
            dependencies.push({
              from: file.path,
              to: exp.filePath,
              functionName,
              lineNumber,
              type: 'call',
            });
          }
        }
      });
    }

    // Find import statements
    const importRegex = /import\s+.*from\s+['"](.*?)['"]/g;
    while ((match = importRegex.exec(file.content)) !== null) {
      const importPath = match[1];
      const targetFile = files.find(f => 
        f.path.includes(importPath) || f.path.endsWith(importPath)
      );
      if (targetFile) {
        dependencies.push({
          from: file.path,
          to: targetFile.path,
          functionName: 'import',
          lineNumber: file.content.substring(0, match.index).split('\n').length,
          type: 'import',
        });
      }
    }
  });

  return dependencies;
};
```

---

## 5️⃣ Enhanced Fishbone - Show Code Structure Only

**File: src/components/DiagramViewer.tsx - UPDATE renderFishbone**

```typescript
const renderFishbone = (node: CodeBlock, level = 0, offset = 0): React.ReactNode[] => {
  // Only render code blocks (functions, classes, conditionals)
  const structureTypes = ['function', 'method', 'class', 'if', 'else', 'for', 'while', 'try', 'catch'];
  
  if (!structureTypes.includes(node.type)) {
    return []; // Skip non-structure nodes
  }

  const elements: React.ReactNode[] = [];
  const nodeWidth = 130;
  const levelHeight = 90;
  const x = level * (nodeWidth + 50);
  const y = offset;

  // Node box with click handler
  elements.push(
    <g
      key={`node-${node.id}`}
      onClick={() => {
        setSelectedNode(node);
        // Auto-scroll to show code preview
      }}
      style={{ cursor: 'pointer' }}
    >
      {/* Background rect */}
      <rect
        x={x}
        y={y}
        width={nodeWidth}
        height={50}
        fill={getBlockColor(node.type)}
        stroke="#fff"
        strokeWidth="2"
        rx="4"
        opacity={0.9}
      />

      {/* Function/Block name */}
      <text
        x={x + nodeWidth / 2}
        y={y + 20}
        textAnchor="middle"
        fill="#fff"
        fontSize="12"
        fontWeight="bold"
        className="pointer-events-none"
      >
        {node.type === 'function' || node.type === 'method' ? (
          <tspan>{node.name}</tspan>
        ) : (
          <tspan>{node.type}</tspan>
        )}
      </text>

      {/* Line numbers */}
      <text
        x={x + nodeWidth / 2}
        y={y + 35}
        textAnchor="middle"
        fill="#aaa"
        fontSize="10"
        className="pointer-events-none"
      >
        L{node.startLine}-{node.endLine}
      </text>
    </g>
  );

  // Draw connections to children
  if (node.children && node.children.length > 0) {
    const childStartY = y + 50;
    const childSpacing = Math.max(levelHeight, (node.children.length * 80) / node.children.length);

    node.children.forEach((child, idx) => {
      const childY = childStartY + (idx - (node.children!.length - 1) / 2) * childSpacing;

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

      // Recursive render children
      elements.push(...renderFishbone(child, level + 1, childY));
    });
  }

  // Draw cross-file references if applicable
  if (node.calls && node.calls.length > 0 && crossFileDependencies) {
    node.calls.forEach((callName) => {
      const dep = crossFileDependencies.find(d => d.functionName === callName);
      if (dep && dep.to !== selectedFile?.path) {
        // Highlight this as external call
        elements.push(
          <circle
            key={`ext-${node.id}-${callName}`}
            cx={x + nodeWidth / 2}
            cy={y + 50}
            r={3}
            fill="#ff6b6b"
            opacity={0.8}
            title={`Calls external: ${callName}`}
          />
        );
      }
    });
  }

  return elements;
};

const getBlockColor = (type: string): string => {
  switch (type) {
    case 'function':
    case 'method':
      return '#3b82f6'; // Blue
    case 'class':
      return '#8b5cf6'; // Purple
    case 'if':
    case 'else':
      return '#f59e0b'; // Amber
    case 'for':
    case 'while':
      return '#10b981'; // Green
    case 'try':
    case 'catch':
      return '#ef4444'; // Red
    default:
      return '#6b7280'; // Gray
  }
};
```

---

## 6️⃣ Store Update - Add CodeBlock Support

**File: src/store/analysisStore.ts - ADD**

```typescript
import type { CodeBlock } from '../utils/codeExtractor';

interface AnalysisStore {
  // ... existing
  selectedNode: CodeBlock | null;  // Changed from DiagramNode to CodeBlock
  codeStructure: CodeBlock[];      // NEW
  crossFileDependencies: FileDependency[];  // NEW
  
  // ... existing methods
  setSelectedNode: (node: CodeBlock | null) => void;
  setCodeStructure: (structure: CodeBlock[]) => void;
  setCrossFileDependencies: (deps: FileDependency[]) => void;
}
```

---

## 7️⃣ App.tsx - Update Layout to Use CodePreviewPanel

**File: src/App.tsx - REPLACE right panel**

```typescript
import { CodePreviewPanel } from './components/CodePreviewPanel';

export const App: React.FC = () => {
  return (
    <div className="flex h-screen bg-gray-950 text-gray-100 overflow-hidden">
      {/* Left: File Manager */}
      <div className="w-80 flex flex-col bg-gray-900 overflow-hidden border-r border-gray-700">
        <FileManager />
      </div>

      {/* Center: Fishbone Diagram (Code Structure Only) */}
      <div className="flex-1 flex flex-col bg-gray-950 overflow-hidden">
        <DiagramViewer />
      </div>

      {/* Right: Code Preview Panel (Show expanded code) */}
      <div className="w-96 flex flex-col bg-gray-900 overflow-hidden border-l border-gray-700">
        <CodePreviewPanel />
      </div>
    </div>
  );
};
```

---

## 8️⃣ Electron Main - Add Buffer Reading Support

**File: electron/main.ts - ADD**

```typescript
ipcMain.handle('read-file-buffer', async (event, filePath: string) => {
  try {
    return fs.readFileSync(filePath); // Return raw buffer
  } catch (err) {
    throw new Error(`Failed to read file: ${err}`);
  }
});
```

---

## ✅ Implementation Checklist

- [ ] `codeExtractor.ts` - Extract code structure (functions, conditions, loops)
- [ ] `CodePreviewPanel.tsx` - Show expanded code with syntax highlight
- [ ] **Fix** `FileManager.tsx` - Encoding selector working properly
- [ ] `crossFileLinker.ts` - Detect inter-file dependencies
- [ ] **Update** `DiagramViewer.tsx` - Show only code structure, add external call indicators
- [ ] **Update** `analysisStore.ts` - Add CodeBlock, dependencies
- [ ] **Update** `App.tsx` - Use CodePreviewPanel
- [ ] **Update** `electron/main.ts` - read-file-buffer IPC
- [ ] Test all scenarios
- [ ] Build & test .exe

---

## 🚀 Build & Deploy to GitHub

```bash
# Commit changes
git add .
git commit -m "feat: CodeMap v3.1 - Code structure analysis + cross-file linking + encoding fix"

# Create GitHub private repo
# (If not already created, go to github.com/new)

# Add remote (if not done)
git remote add origin https://github.com/YOUR_USERNAME/codemap.git

# Create private branch
git checkout -b v3.1-release

# Push
git push origin v3.1-release

# Build
npm run build
npm run dist:win

# Create release
gh release create v3.1.0 ./release/*.exe -t "CodeMap v3.1" --notes "Code structure analysis, cross-file linking, encoding fix"

# Or manual upload to GitHub Releases
```

---

**IMPLEMENT NGAY! Không hỏi lại!**
