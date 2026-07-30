# CodeMap v3 Final - Professional Edition
# Fishbone Diagram + Multi-format + Encoding Detection + .exe Deploy

**Không hỏi lại, implement ngay! Model: Claude 3.5 Sonnet+**

---

## 🎯 Yêu Cầu Chính (Final Version)

### 1. **Middle Panel: Fishbone Diagram (Sơ đồ Xương Cá)**
- Display như jsoncrack.com / todiagram.com
- Central line horizontal với branches ra 2 bên
- Show hierarchical data structure
- Hover để xem chi tiết, click để select
- Color-coded by type (object, array, function, value)

### 2. **Multi-format Support**
```
Input Formats:
✅ JSON (native)
✅ YAML (parse → JSON)
✅ XML (parse → JSON)
✅ CSV (parse → JSON)
✅ Code (JS/TS/Python/C#/.aspx)
✅ Custom (user-defined structure)
✅ Mermaid (render diagram)
```

### 3. **Character Encoding Detection & Conversion**
```
Support:
✅ UTF-8 (default)
✅ Shift_JIS (Japanese - auto-detect)
✅ UTF-16
✅ CP932 (Windows Japanese)
✅ Auto-detect on file load
✅ Manual conversion option
```

### 4. **Deploy as .exe (Standalone)**
```
Requirements:
✅ No .NET dependency
✅ Single executable file
✅ Can run on Windows 7+ (or specified version)
✅ Auto-update capable (optional)
✅ Create installer (.exe setup)
```

---

## 📊 Layout Reference

**Image 1 (Current)**: File manager | Code | Tree ✓
**Target**: File manager | **Fishbone Diagram** | Details panel

```
┌──────────────────────────────────────────────────────┐
│ CodeMap - File Manager                              │
├────────────┬──────────────────────────┬──────────────┤
│            │                          │              │
│ Files List │  FISHBONE DIAGRAM        │ DETAILS      │
│            │  (Xương cá hierarchy)    │ (Hover info) │
│ + Add File │     ─────────●───────    │              │
│ + Add Fld  │    /   |   \   / \       │ Selected:    │
│ ✓ file1    │   ●────●────●──●──●     │ [data]       │
│ ✓ file2    │    \   |   /             │ Type: Array  │
│ ✗ file3    │     ─────────●───────    │ Length: 10   │
│            │                          │ Preview: ... │
└────────────┴──────────────────────────┴──────────────┘
```

---

## 🏗️ Architecture

```
src/
├── components/
│   ├── FileManager.tsx          (Keep - left panel)
│   ├── DiagramViewer.tsx         (NEW - fishbone middle)
│   ├── DetailsPanel.tsx          (NEW - right info)
│   ├── EncodingSelector.tsx      (NEW - encoding dropdown)
│   └── App.tsx                   (Update layout)
├── parser/
│   ├── codeParser.ts            (JS/TS/Python/C#)
│   ├── jsonParser.ts            (JSON handler)
│   ├── yamlParser.ts            (YAML → JSON)
│   ├── xmlParser.ts             (XML → JSON)
│   ├── csvParser.ts             (CSV → JSON)
│   ├── mermaidParser.ts         (Mermaid render)
│   └── encodingDetector.ts      (UTF-8, Shift_JIS detection)
├── types/
│   └── index.ts
└── utils/
    └── diagramGenerator.ts      (Fishbone generation)
```

---

## 1️⃣ Encoding Detector & Converter

**File: src/utils/encodingDetector.ts**

```typescript
export type Encoding = 'UTF-8' | 'Shift_JIS' | 'UTF-16' | 'CP932';

export const detectEncoding = (buffer: Buffer): Encoding => {
  // Check BOM (Byte Order Mark)
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return 'UTF-8';
  }
  if (buffer.length >= 2) {
    if ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff)) {
      return 'UTF-16';
    }
  }

  // Check for common Japanese indicators (Shift_JIS)
  for (let i = 0; i < buffer.length; i++) {
    const byte = buffer[i];
    // Shift_JIS multibyte patterns
    if ((byte >= 0x81 && byte <= 0x9f) || (byte >= 0xe0 && byte <= 0xef)) {
      if (i + 1 < buffer.length) {
        const nextByte = buffer[i + 1];
        if ((nextByte >= 0x40 && nextByte <= 0x7e) || (nextByte >= 0x80 && nextByte <= 0xfc)) {
          return 'Shift_JIS';
        }
      }
    }
  }

  // Default to UTF-8
  return 'UTF-8';
};

export const convertEncoding = (content: string, fromEncoding: Encoding, toEncoding: Encoding = 'UTF-8'): string => {
  if (fromEncoding === toEncoding) return content;
  
  // For Shift_JIS → UTF-8, use TextDecoder API
  try {
    if (fromEncoding === 'Shift_JIS' && toEncoding === 'UTF-8') {
      const buffer = Buffer.from(content, 'binary');
      const decoder = new TextDecoder('shift_jis');
      return decoder.decode(buffer);
    }
  } catch (err) {
    console.warn(`Encoding conversion failed: ${err}`);
  }

  return content; // Fallback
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

## 2️⃣ Multi-format Parser

**File: src/parser/formatParser.ts**

```typescript
import yaml from 'js-yaml';
import xml2js from 'xml2js';
import Papa from 'papaparse';

export type DataFormat = 'json' | 'yaml' | 'xml' | 'csv' | 'code' | 'mermaid' | 'custom';

export interface ParsedData {
  format: DataFormat;
  data: any;
  raw: string;
  encoding?: string;
}

export const detectFormat = (content: string): DataFormat => {
  const trimmed = content.trim();

  // JSON
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch (e) {
      // Not valid JSON
    }
  }

  // YAML (common indicators)
  if (trimmed.includes('---') || trimmed.match(/^\w+:\s/m)) {
    return 'yaml';
  }

  // XML
  if (trimmed.startsWith('<') && trimmed.endsWith('>')) {
    return 'xml';
  }

  // CSV
  if (trimmed.includes(',') && !trimmed.includes('{') && !trimmed.includes('[')) {
    return 'csv';
  }

  // Mermaid
  if (trimmed.startsWith('graph') || trimmed.startsWith('sequenceDiagram') || trimmed.startsWith('classDiagram')) {
    return 'mermaid';
  }

  // Code (JS/TS/Python/C#)
  if (
    trimmed.includes('function ') ||
    trimmed.includes('class ') ||
    trimmed.includes('def ') ||
    trimmed.includes('async ') ||
    trimmed.includes('public ')
  ) {
    return 'code';
  }

  return 'custom';
};

export const parseData = (content: string, format: DataFormat): any => {
  try {
    switch (format) {
      case 'json':
        return JSON.parse(content);

      case 'yaml':
        return yaml.load(content);

      case 'xml': {
        const parser = new xml2js.Parser({ explicitArray: false });
        let result: any;
        parser.parseString(content, (err, parsed) => {
          if (err) throw err;
          result = parsed;
        });
        return result;
      }

      case 'csv': {
        const result = Papa.parse(content, { header: true });
        return result.data;
      }

      case 'code':
        // Return as structured object with metadata
        return {
          type: 'CodeFile',
          content: content,
          lines: content.split('\n').length,
          size: content.length,
        };

      case 'mermaid':
        return {
          type: 'MermaidDiagram',
          content: content,
          isMermaid: true,
        };

      default:
        // Custom format - try to parse as generic object
        try {
          return JSON.parse(content);
        } catch {
          return {
            type: 'CustomText',
            content: content,
            lines: content.split('\n').length,
          };
        }
    }
  } catch (err) {
    console.error(`Parse error for ${format}:`, err);
    return {
      error: true,
      message: `Failed to parse ${format}: ${err}`,
      raw: content,
    };
  }
};
```

---

## 3️⃣ Fishbone Diagram Generator

**File: src/utils/diagramGenerator.ts**

```typescript
export interface DiagramNode {
  id: string;
  label: string;
  type: 'object' | 'array' | 'value' | 'function' | 'method';
  value?: any;
  children?: DiagramNode[];
  parent?: string;
  color?: string;
  x?: number;
  y?: number;
}

export const generateFishboneDiagram = (data: any, maxDepth = 3): DiagramNode => {
  const root: DiagramNode = {
    id: 'root',
    label: typeof data === 'object' ? (Array.isArray(data) ? 'Array' : 'Object') : 'Value',
    type: Array.isArray(data) ? 'array' : 'object',
    value: data,
    children: [],
  };

  const traverse = (obj: any, node: DiagramNode, depth = 0) => {
    if (depth >= maxDepth || !obj) return;

    if (Array.isArray(obj)) {
      obj.forEach((item, idx) => {
        const child: DiagramNode = {
          id: `${node.id}-${idx}`,
          label: `[${idx}]`,
          type: typeof item === 'object' ? 'object' : 'value',
          value: item,
          parent: node.id,
        };
        node.children = node.children || [];
        node.children.push(child);

        if (typeof item === 'object' && item !== null) {
          traverse(item, child, depth + 1);
        }
      });
    } else if (typeof obj === 'object') {
      Object.keys(obj).forEach((key) => {
        const item = obj[key];
        const child: DiagramNode = {
          id: `${node.id}-${key}`,
          label: key,
          type: typeof item === 'object' ? (Array.isArray(item) ? 'array' : 'object') : 'value',
          value: item,
          parent: node.id,
          color: getColorByType(typeof item),
        };
        node.children = node.children || [];
        node.children.push(child);

        if (typeof item === 'object' && item !== null) {
          traverse(item, child, depth + 1);
        }
      });
    }
  };

  traverse(data, root);
  return root;
};

export const getColorByType = (type: string): string => {
  switch (type) {
    case 'object': return '#3b82f6'; // blue
    case 'array': return '#8b5cf6'; // purple
    case 'string': return '#10b981'; // green
    case 'number': return '#f59e0b'; // amber
    case 'boolean': return '#ef4444'; // red
    default: return '#6b7280'; // gray
  }
};
```

---

## 4️⃣ Fishbone Diagram Component

**File: src/components/DiagramViewer.tsx**

```typescript
import React, { useState, useRef, useEffect } from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import { generateFishboneDiagram, DiagramNode, getColorByType } from '../utils/diagramGenerator';
import { Download, ZoomIn, ZoomOut } from 'lucide-react';

export const DiagramViewer: React.FC = () => {
  const { selectedFile, selectedData, setSelectedNode } = useAnalysisStore();
  const svgRef = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const fishboneData = React.useMemo(() => {
    if (!selectedData?.data) return null;
    return generateFishboneDiagram(selectedData.data, 4);
  }, [selectedData]);

  // Render fishbone diagram using SVG
  const renderFishbone = (node: DiagramNode, level = 0, offset = 0): React.ReactNode[] => {
    const elements: React.ReactNode[] = [];
    const nodeWidth = 120;
    const levelHeight = 80;
    const x = level * (nodeWidth + 40);
    const y = offset;

    // Main node
    elements.push(
      <g key={`node-${node.id}`}>
        <rect
          x={x}
          y={y}
          width={nodeWidth}
          height={40}
          fill={node.color || '#3b82f6'}
          stroke="#fff"
          strokeWidth="2"
          rx="4"
          style={{ cursor: 'pointer' }}
          onClick={() => setSelectedNode(node)}
          opacity={0.8}
        />
        <text
          x={x + nodeWidth / 2}
          y={y + 25}
          textAnchor="middle"
          fill="#fff"
          fontSize="12"
          fontWeight="bold"
          className="pointer-events-none truncate"
        >
          {String(node.label).substring(0, 15)}
        </text>
      </g>
    );

    // Connector line to children
    if (node.children && node.children.length > 0) {
      const childStartY = y + 40;
      const childSpacing = Math.max(levelHeight, (node.children.length * 60) / node.children.length);

      node.children.forEach((child, idx) => {
        const childY = childStartY + (idx - (node.children!.length - 1) / 2) * childSpacing;

        // Connect line
        elements.push(
          <line
            key={`line-${node.id}-${idx}`}
            x1={x + nodeWidth}
            y1={y + 20}
            x2={x + nodeWidth + 30}
            y2={childY}
            stroke="#999"
            strokeWidth="1"
          />
        );

        // Recursive render children
        elements.push(...renderFishbone(child, level + 1, childY));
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
      a.download = `diagram-${Date.now()}.svg`;
      a.click();
    }
  };

  if (!fishboneData) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950 border-l border-gray-700">
        <div className="text-center text-gray-500">
          <p className="text-lg">📊 No data to visualize</p>
          <p className="text-sm mt-1">Select a file and choose a format</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-gray-950 border-l border-r border-gray-700 overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-3 border-b border-gray-700 bg-gray-900/50 flex items-center justify-between">
        <h2 className="text-sm font-bold text-white">Fishbone Diagram</h2>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setZoom(z => Math.min(z + 0.2, 3))}
            className="p-2 hover:bg-gray-800 rounded"
          >
            <ZoomIn size={16} />
          </button>
          <span className="text-xs text-gray-500 w-12 text-center">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => setZoom(z => Math.max(z - 0.2, 0.5))}
            className="p-2 hover:bg-gray-800 rounded"
          >
            <ZoomOut size={16} />
          </button>
          <button
            onClick={handleExport}
            className="p-2 hover:bg-gray-800 rounded ml-2"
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
          viewBox={`0 0 1200 800`}
          style={{
            transform: `scale(${zoom})`,
            transformOrigin: '0 0',
            minHeight: '600px',
          }}
          className="bg-gray-900 rounded border border-gray-700"
        >
          {fishboneData && renderFishbone(fishboneData)}
        </svg>
      </div>
    </div>
  );
};
```

---

## 5️⃣ Details Panel (Right)

**File: src/components/DetailsPanel.tsx**

```typescript
import React from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import { Copy, Download } from 'lucide-react';

export const DetailsPanel: React.FC = () => {
  const { selectedNode, selectedData } = useAnalysisStore();

  if (!selectedNode) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-900 border-l border-gray-700 text-gray-500 p-6">
        <div className="text-center">
          <p className="text-lg">👆 Click a node to view details</p>
        </div>
      </div>
    );
  }

  const formatValue = (val: any): string => {
    if (val === null || val === undefined) return 'null';
    if (typeof val === 'object') {
      return JSON.stringify(val, null, 2);
    }
    return String(val);
  };

  return (
    <div className="flex-1 flex flex-col bg-gray-900 border-l border-gray-700 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-700 bg-gray-900/50">
        <h2 className="text-sm font-bold text-white">Details</h2>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Node Info */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-gray-400 uppercase">Node</p>
          <div className="bg-gray-800 rounded-lg p-3 space-y-2">
            <div>
              <p className="text-xs text-gray-400">Name:</p>
              <p className="text-sm text-white font-mono break-all">{selectedNode.label}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400">Type:</p>
              <p className="text-sm text-blue-300 font-mono">{selectedNode.type}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400">ID:</p>
              <p className="text-xs text-gray-500 font-mono break-all">{selectedNode.id}</p>
            </div>
          </div>
        </div>

        {/* Value Preview */}
        {selectedNode.value !== undefined && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-gray-400 uppercase">Value</p>
            <div className="bg-gray-800 rounded-lg p-3">
              <pre className="text-xs text-gray-300 overflow-auto max-h-40 font-mono">
                {formatValue(selectedNode.value)}
              </pre>
            </div>
          </div>
        )}

        {/* File Info */}
        {selectedData && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-gray-400 uppercase">File Info</p>
            <div className="bg-gray-800 rounded-lg p-3 space-y-2 text-xs text-gray-400">
              <p>Format: <span className="text-white">{selectedData.format.toUpperCase()}</span></p>
              <p>Encoding: <span className="text-white">{selectedData.encoding || 'UTF-8'}</span></p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
```

---

## 6️⃣ Updated Store

**File: src/store/analysisStore.ts**

```typescript
import { create } from 'zustand';

export interface CodeFile {
  path: string;
  content: string;
  active: boolean;
  encoding?: string;
  format?: string;
}

export interface DiagramNode {
  id: string;
  label: string;
  type: string;
  value?: any;
  children?: DiagramNode[];
  color?: string;
}

export interface SelectedData {
  format: string;
  data: any;
  encoding?: string;
  raw: string;
}

interface AnalysisStore {
  files: CodeFile[];
  selectedFile: CodeFile | null;
  selectedNode: DiagramNode | null;
  selectedData: SelectedData | null;

  addFile: (path: string, content: string, encoding?: string) => void;
  removeFile: (index: number) => void;
  toggleFileActive: (index: number) => void;
  setSelectedFile: (index: number) => void;
  setSelectedNode: (node: DiagramNode | null) => void;
  setSelectedData: (data: SelectedData | null) => void;
  clearAll: () => void;
}

export const useAnalysisStore = create<AnalysisStore>((set) => ({
  files: [],
  selectedFile: null,
  selectedNode: null,
  selectedData: null,

  addFile: (path, content, encoding = 'UTF-8') =>
    set((state) => {
      const newFile: CodeFile = { path, content, active: true, encoding };
      return {
        files: [...state.files, newFile],
        selectedFile: newFile,
      };
    }),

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
      selectedNode: null,
      selectedData: null,
    })),

  setSelectedNode: (node) =>
    set(() => ({
      selectedNode: node,
    })),

  setSelectedData: (data) =>
    set(() => ({
      selectedData: data,
    })),

  clearAll: () =>
    set({
      files: [],
      selectedFile: null,
      selectedNode: null,
      selectedData: null,
    }),
}));
```

---

## 7️⃣ Updated FileManager (Add Encoding Selector)

**File: src/components/FileManager.tsx - ADD to handleAddFile**

```typescript
const handleAddFile = async () => {
  try {
    const result = await (window as any).electron?.ipcRenderer?.invoke?.('open-file-dialog');
    if (result?.filePaths?.length > 0) {
      const filePath = result.filePaths[0];
      // Read as buffer to detect encoding
      const buffer = await (window as any).electron?.ipcRenderer?.invoke?.('read-file-buffer', filePath);
      
      // Detect encoding
      const detected = detectEncoding(buffer);
      
      // Convert if needed
      let content = buffer.toString(detected === 'Shift_JIS' ? 'binary' : 'utf-8');
      if (detected === 'Shift_JIS') {
        content = convertEncoding(content, 'Shift_JIS', 'UTF-8');
      }
      
      addFile(filePath, content, detected);
      
      // Auto-detect format
      const format = detectFormat(content);
      const parsed = parseData(content, format);
      setSelectedData({ format, data: parsed, encoding: detected, raw: content });
    }
  } catch (err) {
    console.error('Error:', err);
    alert(`Error: ${err}`);
  }
};
```

---

## 8️⃣ Electron Main - Add Encoding Support

**File: electron/main.ts - ADD**

```typescript
ipcMain.handle('read-file-buffer', async (event, filePath: string) => {
  try {
    return fs.readFileSync(filePath);
  } catch (err) {
    throw new Error(`Failed to read file: ${err}`);
  }
});
```

---

## 9️⃣ package.json - NEW Dependencies

```json
{
  "dependencies": {
    "js-yaml": "^4.1.0",
    "xml2js": "^0.6.2",
    "papaparse": "^5.4.1"
  },
  "devDependencies": {
    "@types/js-yaml": "^4.0.5",
    "@types/papaparse": "^5.3.7"
  }
}
```

**Install:**
```powershell
npm install js-yaml xml2js papaparse
npm install --save-dev @types/js-yaml @types/papaparse
```

---

## 🔟 Build & Deploy

### Option A: Portable .exe (Single file, no installer)
```powershell
cd C:\Product\CodeMap
npm install
npm run build
npm run dist:win
# Output: release/CodeMap-1.0.0-portable.exe
```

### Option B: Full Installer
```powershell
npm run dist:win
# Output: 
#   - CodeMap-1.0.0-setup.exe (installer)
#   - CodeMap-1.0.0-portable.exe (standalone)
```

### NSIS Installer Config (Add to package.json):
```json
{
  "build": {
    "nsis": {
      "oneClick": false,
      "allowToChangeInstallationDirectory": true,
      "createDesktopShortcut": true,
      "createStartMenuShortcut": true,
      "shortcutName": "CodeMap"
    }
  }
}
```

---

## ✨ Final Features

✅ **Fishbone Diagram** - Hierarchical data visualization (xương cá)  
✅ **Multi-format** - JSON, YAML, XML, CSV, Code, Mermaid, Custom  
✅ **Auto-detect Format** - Smart format detection  
✅ **Encoding Support** - UTF-8, Shift_JIS, auto-detect + manual  
✅ **File Management** - Add/remove, checkbox, file info  
✅ **Details Panel** - Hover/click node to see value + metadata  
✅ **Export** - SVG export  
✅ **Zoom/Pan** - Interactive diagram navigation  
✅ **.exe Deploy** - Standalone executable like Sakura Editor  
✅ **No Dependencies** - Self-contained single file  

---

## 📋 Implementation Checklist

- [ ] DiagramViewer.tsx (Fishbone SVG)
- [ ] DetailsPanel.tsx (Right panel info)
- [ ] formatParser.ts (Multi-format support)
- [ ] encodingDetector.ts (UTF-8 + Shift_JIS)
- [ ] diagramGenerator.ts (Fishbone data structure)
- [ ] Updated FileManager (encoding detection)
- [ ] Updated store (selectedData)
- [ ] Updated App.tsx layout
- [ ] Update package.json (new deps)
- [ ] electron/main.ts IPC handlers
- [ ] Build to .exe (npm run dist:win)

---

**IMPLEMENT NGAY! Không hỏi lại!**
