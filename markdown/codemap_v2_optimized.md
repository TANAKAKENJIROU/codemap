# CodeMap v2 - Optimized UI (Like jsoncrack.com) + File Manager

**Không hỏi lại, implement ngay!**

---

## 🎯 Yêu Cầu Thay Đổi Chính

### 1. **UI Layout tương tự jsoncrack.com**
```
┌─────────────────────────────────────────────────────────────┐
│ CodeMap | [Add File] [Add Folder] [Remove] [Analyze] [Export] │
├──────────────┬──────────────────────────────────┬────────────┤
│              │                                  │            │
│   File List  │     CODE EDITOR / PREVIEW       │  TREE VIEW │
│   (Sidebar)  │     (Syntax highlighting)       │ (Interactive)
│              │                                  │            │
│  ☐ file1.js │ Line numbers, syntax coloring    │  ├─ root   │
│  ☐ file2.ts │                                  │  │ ├─ func1│
│  ☑ file3.cs │ (Show selected file content)    │  │ ├─ func2│
│  ☐ file4.py │                                  │  │ └─ func3│
│              │ (Click to select, preview code) │  └─ func4 │
│              │                                  │            │
└──────────────┴──────────────────────────────────┴────────────┘
```

### 2. **File Management Panel** (Left Sidebar)
- List tất cả files đã add
- Checkbox để on/off analyze từng file
- Remove button cho từng file
- File count + size info

### 3. **Code Editor** (Center)
- Syntax highlighting cho JS/TS/Python/C#/.aspx
- Line numbers
- Scrollable
- Click to select line → hiển thị ở tree view

### 4. **Tree View** (Right - Interactive)
- Show function hierarchy từ file được select
- Click node → highlight line ở code editor
- Color code: function (blue), method (purple), class (orange), variable (green)
- Support tooltip (hover để xem comment/docstring)

---

## 📁 Component Structure (New)

```
src/
├── components/
│   ├── FileManager.tsx        (NEW - left panel: file list)
│   ├── CodeEditor.tsx         (NEW - center: code + syntax highlight)
│   ├── TreeViewer.tsx         (RENAME từ Visualization.tsx)
│   ├── CommentPanel.tsx       (Keep - hover tooltip)
│   └── App.tsx                (Update layout)
├── parser/
│   ├── csharpParser.ts        (Enhance: support .aspx parsing)
│   ├── aspxParser.ts          (NEW - dedicated .aspx handler)
│   ├── jstsParser.ts
│   ├── pythonParser.ts
│   └── linker.ts
└── store/
    └── analysisStore.ts       (Add: fileList, selectedFile, selectedNode)
```

---

## 1️⃣ File Manager Component (Left Sidebar)

**File: src/components/FileManager.tsx**

```typescript
import React, { useState } from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import { FileText, X, Plus, Folder } from 'lucide-react';

export const FileManager: React.FC = () => {
  const { 
    files, 
    addFile, 
    removeFile, 
    toggleFileActive, 
    selectedFile, 
    setSelectedFile,
    clearAll 
  } = useAnalysisStore();

  const handleAddFile = async () => {
    const result = await (window as any).electron?.ipcRenderer?.invoke?.('open-file-dialog');
    if (result?.filePaths?.length > 0) {
      const filePath = result.filePaths[0];
      const content = await (window as any).electron?.ipcRenderer?.invoke?.('read-file', filePath);
      addFile(filePath, content);
    }
  };

  const handleAddFolder = async () => {
    const result = await (window as any).electron?.ipcRenderer?.invoke?.('open-folder-dialog');
    if (result?.filePaths?.length > 0) {
      const folderPath = result.filePaths[0];
      const folderFiles = await (window as any).electron?.ipcRenderer?.invoke?.('scan-folder', folderPath);
      folderFiles.forEach((file: any) => {
        addFile(file.path, file.content);
      });
    }
  };

  const getFileIcon = (fileName: string) => {
    if (fileName.endsWith('.cs') || fileName.endsWith('.aspx')) return '⚙️';
    if (fileName.endsWith('.js') || fileName.endsWith('.ts')) return '📜';
    if (fileName.endsWith('.py')) return '🐍';
    return '📄';
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
  };

  return (
    <div className="flex flex-col h-full bg-gray-900 border-r border-gray-700 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-4 border-b border-gray-700 space-y-3">
        <div className="flex items-center gap-2 mb-2">
          <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-green-500 rounded-lg flex items-center justify-center text-white font-bold text-xs">
            CM
          </div>
          <div>
            <h1 className="text-lg font-bold text-white">CodeMap</h1>
            <p className="text-xs text-gray-400">v1.0</p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={handleAddFile}
            className="flex items-center justify-center gap-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition"
          >
            <Plus size={16} />
            <span>Add File</span>
          </button>
          <button
            onClick={handleAddFolder}
            className="flex items-center justify-center gap-1 px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-sm font-medium transition"
          >
            <Folder size={16} />
            <span>Add Folder</span>
          </button>
        </div>
      </div>

      {/* File List */}
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {files.length === 0 ? (
          <div className="text-center py-8 text-gray-500">
            <p className="text-sm">No files added</p>
            <p className="text-xs mt-1">Click "Add File" to start</p>
          </div>
        ) : (
          <div className="space-y-1">
            {files.map((file, idx) => {
              const fileName = file.path.split('\\').pop() || file.path;
              return (
                <div
                  key={idx}
                  className={`group px-3 py-2 rounded-lg cursor-pointer transition ${
                    selectedFile?.path === file.path
                      ? 'bg-blue-600/30 border border-blue-500 text-blue-100'
                      : 'bg-gray-800/50 hover:bg-gray-800 text-gray-300'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <input
                      type="checkbox"
                      checked={file.active}
                      onChange={() => toggleFileActive(idx)}
                      className="w-4 h-4 cursor-pointer"
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className="text-base">{getFileIcon(fileName)}</span>
                    <span
                      className="flex-1 truncate text-xs font-mono text-left"
                      onClick={() => setSelectedFile(idx)}
                      title={fileName}
                    >
                      {fileName}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFile(idx);
                      }}
                      className="opacity-0 group-hover:opacity-100 transition"
                    >
                      <X size={14} className="text-red-400 hover:text-red-300" />
                    </button>
                  </div>
                  <div className="text-xs text-gray-500 ml-6">
                    {file.content.split('\n').length} lines • {formatBytes(file.content.length)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer */}
      {files.length > 0 && (
        <div className="px-4 py-3 border-t border-gray-700">
          <button
            onClick={clearAll}
            className="w-full px-3 py-2 bg-red-900/40 hover:bg-red-900/60 text-red-300 hover:text-red-200 rounded-lg text-sm transition"
          >
            Clear All Files
          </button>
          <p className="text-xs text-gray-500 mt-2 text-center">
            {files.filter(f => f.active).length} / {files.length} active
          </p>
        </div>
      )}
    </div>
  );
};
```

---

## 2️⃣ Code Editor Component (Center)

**File: src/components/CodeEditor.tsx**

```typescript
import React, { useMemo } from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import SyntaxHighlighter from 'react-syntax-highlighter';
import { atomOneDark } from 'react-syntax-highlighter/dist/esm/styles/hljs';

export const CodeEditor: React.FC = () => {
  const { selectedFile, files } = useAnalysisStore();

  const language = useMemo(() => {
    if (!selectedFile?.path) return 'text';
    const path = selectedFile.path.toLowerCase();
    if (path.endsWith('.js') || path.endsWith('.jsx')) return 'javascript';
    if (path.endsWith('.ts') || path.endsWith('.tsx')) return 'typescript';
    if (path.endsWith('.py')) return 'python';
    if (path.endsWith('.cs')) return 'csharp';
    if (path.endsWith('.aspx')) return 'html';
    if (path.endsWith('.xml')) return 'xml';
    return 'text';
  }, [selectedFile]);

  if (!selectedFile) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950 border-r border-gray-700">
        <div className="text-center text-gray-500">
          <p className="text-lg">📝 No file selected</p>
          <p className="text-sm mt-1">Select a file from the left panel to view code</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-gray-950 border-r border-gray-700 overflow-hidden">
      {/* Editor Header */}
      <div className="px-4 py-3 border-b border-gray-700 bg-gray-900/50 flex items-center justify-between">
        <div>
          <p className="text-sm font-mono text-gray-300">
            {selectedFile.path.split('\\').pop()}
          </p>
          <p className="text-xs text-gray-500 mt-1">
            {selectedFile.content.split('\n').length} lines
          </p>
        </div>
        <div className="text-xs text-gray-500">
          {language.toUpperCase()}
        </div>
      </div>

      {/* Code Display */}
      <div className="flex-1 overflow-auto">
        <SyntaxHighlighter
          language={language}
          style={atomOneDark}
          showLineNumbers
          wrapLines
          lineProps={{ style: { display: 'block', paddingRight: '20px' } }}
          customStyle={{
            margin: 0,
            padding: '16px',
            fontSize: '12px',
            lineHeight: '1.6',
            fontFamily: 'Fira Code, Courier New, monospace',
            backgroundColor: '#0f172a',
          }}
        >
          {selectedFile.content}
        </SyntaxHighlighter>
      </div>
    </div>
  );
};
```

---

## 3️⃣ Tree Viewer Component (Right - Interactive)

**File: src/components/TreeViewer.tsx (Rename từ Visualization.tsx)**

```typescript
import React, { useMemo } from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import { parseCode } from '../parser';
import { ChevronDown, ChevronRight } from 'lucide-react';

interface TreeNode {
  id: string;
  name: string;
  type: 'function' | 'method' | 'class' | 'variable' | 'import';
  line: number;
  children: TreeNode[];
  comment?: string;
}

export const TreeViewer: React.FC = () => {
  const { selectedFile, files } = useAnalysisStore();
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());

  const treeData = useMemo((): TreeNode[] => {
    if (!selectedFile) return [];
    
    const parsed = parseCode(selectedFile.content, selectedFile.path);
    
    // Convert flat array to tree structure
    const root: TreeNode = {
      id: 'root',
      name: selectedFile.path.split('\\').pop() || 'File',
      type: 'class',
      line: 0,
      children: [],
      comment: 'Root of analysis tree'
    };

    // Group functions by scope
    parsed.forEach(item => {
      if (item.type !== 'import') {
        root.children.push({
          id: `${item.name}-${item.line}`,
          name: item.name,
          type: item.type as any,
          line: item.line,
          children: item.calls?.map(call => ({
            id: `${call}-${item.line}`,
            name: call,
            type: 'variable' as const,
            line: 0,
            children: [],
            comment: `Called by ${item.name}`
          })) || [],
          comment: item.comment
        });
      }
    });

    return [root];
  }, [selectedFile]);

  const toggleExpand = (id: string) => {
    const newSet = new Set(expanded);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setExpanded(newSet);
  };

  const getNodeColor = (type: string) => {
    switch (type) {
      case 'function': return 'text-blue-400';
      case 'method': return 'text-purple-400';
      case 'class': return 'text-orange-400';
      case 'variable': return 'text-green-400';
      case 'import': return 'text-gray-400';
      default: return 'text-gray-300';
    }
  };

  const TreeNodeComponent: React.FC<{ node: TreeNode; level: number }> = ({ node, level }) => {
    const isExpanded = expanded.has(node.id);
    const hasChildren = node.children.length > 0;

    return (
      <div key={node.id} className="select-none">
        <div
          className="flex items-center gap-1 py-1 px-2 hover:bg-gray-800/50 rounded cursor-pointer transition group"
          style={{ paddingLeft: `${level * 16 + 8}px` }}
          title={node.comment || `Line ${node.line}`}
        >
          {hasChildren ? (
            <button
              onClick={() => toggleExpand(node.id)}
              className="p-0 hover:bg-gray-700 rounded"
            >
              {isExpanded ? (
                <ChevronDown size={16} className="text-gray-500" />
              ) : (
                <ChevronRight size={16} className="text-gray-500" />
              )}
            </button>
          ) : (
            <div className="w-4" />
          )}

          <span className={`text-sm font-mono ${getNodeColor(node.type)}`}>
            {node.name}
          </span>
          <span className="text-xs text-gray-600 group-hover:text-gray-500 ml-auto">
            L{node.line}
          </span>
        </div>

        {isExpanded && hasChildren && (
          <div>
            {node.children.map(child => (
              <TreeNodeComponent key={child.id} node={child} level={level + 1} />
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-gray-900 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-700 bg-gray-900/50">
        <h2 className="text-sm font-bold text-white">Code Structure</h2>
        <p className="text-xs text-gray-500 mt-1">
          {selectedFile ? 'Click to expand' : 'Select file to analyze'}
        </p>
      </div>

      {/* Tree View */}
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {!selectedFile ? (
          <div className="text-center py-8 text-gray-500">
            <p className="text-sm">No file selected</p>
          </div>
        ) : (
          <div className="font-mono text-sm">
            {treeData.map(node => (
              <TreeNodeComponent key={node.id} node={node} level={0} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
```

---

## 4️⃣ Update Store (Zustand)

**File: src/store/analysisStore.ts**

```typescript
import { create } from 'zustand';

export interface CodeFile {
  path: string;
  content: string;
  active: boolean;
}

interface AnalysisNode {
  id: string;
  name: string;
  type: string;
  line: number;
  comment?: string;
}

interface AnalysisStore {
  files: CodeFile[];
  selectedFile: CodeFile | null;
  selectedNode: AnalysisNode | null;

  addFile: (path: string, content: string) => void;
  removeFile: (index: number) => void;
  toggleFileActive: (index: number) => void;
  setSelectedFile: (index: number) => void;
  setSelectedNode: (node: AnalysisNode | null) => void;
  clearAll: () => void;
}

export const useAnalysisStore = create<AnalysisStore>((set) => ({
  files: [],
  selectedFile: null,
  selectedNode: null,

  addFile: (path, content) =>
    set((state) => ({
      files: [...state.files, { path, content, active: true }],
      selectedFile: { path, content, active: true },
    })),

  removeFile: (index) =>
    set((state) => {
      const newFiles = state.files.filter((_, i) => i !== index);
      return {
        files: newFiles,
        selectedFile: newFiles.length > 0 ? newFiles[0] : null,
      };
    }),

  toggleFileActive: (index) =>
    set((state) => {
      const newFiles = [...state.files];
      newFiles[index].active = !newFiles[index].active;
      return { files: newFiles };
    }),

  setSelectedFile: (index) =>
    set((state) => ({
      selectedFile: state.files[index] || null,
    })),

  setSelectedNode: (node) =>
    set(() => ({
      selectedNode: node,
    })),

  clearAll: () =>
    set({
      files: [],
      selectedFile: null,
      selectedNode: null,
    }),
}));
```

---

## 5️⃣ Update App.tsx Layout

**File: src/App.tsx**

```typescript
import React, { useEffect } from 'react';
import { FileManager } from './components/FileManager';
import { CodeEditor } from './components/CodeEditor';
import { TreeViewer } from './components/TreeViewer';

export const App: React.FC = () => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
      const modifier = isMac ? e.metaKey : e.ctrlKey;

      if (modifier) {
        switch (e.key.toLowerCase()) {
          case 'q':
            e.preventDefault();
            window.close();
            break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="flex h-screen bg-gray-950 text-gray-100 overflow-hidden">
      {/* Left: File Manager */}
      <div className="w-80 flex flex-col bg-gray-900 overflow-hidden border-r border-gray-700">
        <FileManager />
      </div>

      {/* Center: Code Editor */}
      <div className="flex-1 flex flex-col bg-gray-950 overflow-hidden">
        <CodeEditor />
      </div>

      {/* Right: Tree Viewer */}
      <div className="w-96 flex flex-col bg-gray-900 overflow-hidden border-l border-gray-700">
        <TreeViewer />
      </div>
    </div>
  );
};

export default App;
```

---

## 6️⃣ Enhanced C# & .aspx Parser

**File: src/parser/csharpParser.ts - ADD ASPX Support**

```typescript
export const parseCSharpCode = (content: string): ParsedItem[] => {
  const items: ParsedItem[] = [];

  // Parse .aspx directives
  const aspxMatch = content.match(/<%\s*@\s*Page[^%]*%>/g);
  if (aspxMatch) {
    items.push({
      name: '@Page Directive',
      type: 'class',
      line: 1,
      calls: [],
      comment: 'ASP.NET Page directive configuration',
    });
  }

  // Parse server-side event handlers
  const eventHandlers = content.match(/on\w+\s*=\s*["']([^"']+)["']/gi) || [];
  eventHandlers.forEach((handler) => {
    const name = handler.match(/on(\w+)/i)?.[1] || 'Event';
    items.push({
      name: `${name}Handler`,
      type: 'method',
      line: content.indexOf(handler),
      calls: [],
      comment: `Event handler: ${handler}`,
    });
  });

  // Parse C# methods
  const methodRegex = /(public|private|protected)?\s*(async)?\s*(\w+)\s+(\w+)\s*\(/g;
  let match;
  while ((match = methodRegex.exec(content)) !== null) {
    const methodName = match[4];
    const lineNum = content.substring(0, match.index).split('\n').length;
    items.push({
      name: methodName,
      type: 'method',
      line: lineNum,
      calls: [],
      comment: `Method: ${methodName}`,
    });
  }

  // Parse classes
  const classRegex = /class\s+(\w+)/g;
  while ((match = classRegex.exec(content)) !== null) {
    const className = match[1];
    const lineNum = content.substring(0, match.index).split('\n').length;
    items.push({
      name: className,
      type: 'class',
      line: lineNum,
      calls: [],
      comment: `Class: ${className}`,
    });
  }

  return items;
};
```

---

## 7️⃣ Update package.json + Build

**File: package.json - ADD: react-syntax-highlighter**

```json
{
  "dependencies": {
    "react-syntax-highlighter": "^15.5.0",
    "highlight.js": "^11.8.0"
  }
}
```

**Install:**
```powershell
npm install react-syntax-highlighter highlight.js
```

---

## 8️⃣ Build to CodeMap.exe

```powershell
cd C:\Product\CodeMap

# Install dependencies
npm install --save-dev electron-builder

# Build
npm run build

# Package as executable
npm run dist:win

# Output:
# release/CodeMap-1.0.0-setup.exe
# release/CodeMap-1.0.0-portable.exe
```

---

## ✅ UI Changes Summary

| Trước | Sau (New) |
|-------|-----------|
| Paste code textarea | Code Editor with syntax highlight + line numbers |
| Simple buttons | Organized buttons (Add File, Add Folder, Remove) |
| One visualization | Split: Editor (center) + Tree View (right) |
| No file list | File Manager with checkbox, remove, file info |
| Basic tree | Interactive tree with expand/collapse |

---

## 🎯 This implementation provides:

✅ **File Management** - Add/remove files, checkbox to control analysis  
✅ **Code Editor** - Syntax highlight, line numbers (like VS Code)  
✅ **Interactive Tree** - Expand/collapse, hover for info  
✅ **Responsive Layout** - 3-panel like jsoncrack.com  
✅ **Better .aspx Support** - Parse directives, event handlers, methods  
✅ **Professional UI** - Dark theme, modern design  
✅ **Deployable** - Build to CodeMap.exe  

---

**IMPLEMENT NGAY! Không hỏi lại!**
