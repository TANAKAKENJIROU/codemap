# CodeMap v1.0 - Complete Implementation (Final)

**Không hỏi lại, tự implement ngay! Model: Claude 3.5 Sonnet+**

---

## 📌 Tóm tắt dự án

**CodeMap** là desktop app giúp developer hiểu luồng code, phân tích dependencies giữa các file, và visualize function calls. 

- **Framework**: Electron + React + TypeScript
- **Visualize**: D3.js tree diagram + comment tooltips
- **Parser**: JS/TS, Python, C#, .aspx (100% offline)
- **Build**: .exe (Windows), .dmg (macOS), .AppImage (Linux)
- **Icon**: Professional map-based design (đã có)

---

## 🎯 Phase Cuối: UI Buttons + Build Complete App

### ✅ Hoàn tất (90%):
- Setup project (Electron + React + TS + Tailwind)
- All parsers (JS/TS, Python, C#, .aspx)
- Multi-file linker + cycle detector
- D3 visualization (tree + graph)
- Comment panel
- TypeScript: 0 errors

### ⚠️ Còn lại (10%):
- **UI Buttons** - Replace all CLI with visual buttons
- **Icon Setup** - Use professional icon (map + CODE)
- **Electron IPC** - File dialog, folder scan, export
- **Build & Package** - electron-builder to .exe

---

## 1️⃣ Setup Icon (Copy này vào project)

### Folder structure:
```
CodeMap/
├── assets/
│   ├── icon.png          (512x512 - professional map icon)
│   ├── icon.ico          (Windows - auto convert)
│   ├── icon.icns         (macOS - auto convert)
│   └── icon-256.png
```

### Icon được dùng:
- **Design**: Map pin marker với "CODE" text bên trong
- **Colors**: Red pin, blue/green/yellow circles, map background
- **Style**: Professional, modern, dễ nhận diện

### Cách làm:
1. **Copy file ảnh icon từ upload** → `C:\Product\CodeMap\assets\icon.png`
   - Ảnh gốc: 512x512 PNG (đã có)
2. **Tự động convert**: electron-builder sẽ tự convert .ico, .icns

---

## 2️⃣ CodeInput Component - UI Buttons (THAY THẾ HOÀN TOÀN)

**File: src/components/CodeInput.tsx**

```typescript
import React, { useState, useRef } from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import { FileOpen, Folder, Clipboard, Play, Trash2, Download, Settings } from 'lucide-react';

export const CodeInput: React.FC = () => {
  const { addAnalysis, clearAll, analyses } = useAnalysisStore();
  const [filePath, setFilePath] = useState('');
  const [folderPath, setFolderPath] = useState('');
  const [code, setCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // IPC communication with Electron main process
  const invoke = (channel: string, ...args: any[]) => {
    return (window as any).electron?.ipcRenderer?.invoke?.(channel, ...args) || Promise.reject('IPC not available');
  };

  const handleOpenFile = async () => {
    try {
      setIsLoading(true);
      const result = await invoke('open-file-dialog');
      if (!result?.canceled && result?.filePaths?.length > 0) {
        const path = result.filePaths[0];
        setFilePath(path);
        const content = await invoke('read-file', path);
        addAnalysis(path, content);
      }
    } catch (err) {
      console.error('Error opening file:', err);
      alert(`Error: ${err}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenFolder = async () => {
    try {
      setIsLoading(true);
      const result = await invoke('open-folder-dialog');
      if (!result?.canceled && result?.filePaths?.length > 0) {
        const path = result.filePaths[0];
        setFolderPath(path);
        const files = await invoke('scan-folder', path);
        files.forEach((file: { path: string; content: string }) => {
          addAnalysis(file.path, file.content);
        });
      }
    } catch (err) {
      console.error('Error opening folder:', err);
      alert(`Error: ${err}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasteCode = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setCode(text);
    } catch (err) {
      alert('Failed to paste from clipboard');
    }
  };

  const handleAnalyze = () => {
    if (code.trim()) {
      addAnalysis(`pasted-${Date.now()}`, code);
      setCode('');
    } else {
      alert('Please paste or open a file first');
    }
  };

  const handleExport = async () => {
    // Get SVG from visualization
    const svgElement = document.querySelector('svg.codemap-diagram');
    if (!svgElement) {
      alert('No diagram to export. Analyze code first!');
      return;
    }
    const svgContent = svgElement.outerHTML;
    try {
      await invoke('export-svg', svgContent);
      alert('Exported as SVG successfully!');
    } catch (err) {
      console.error('Export error:', err);
    }
  };

  const handleClearAll = () => {
    if (window.confirm('Clear all analyses? This cannot be undone.')) {
      clearAll();
      setFilePath('');
      setFolderPath('');
      setCode('');
    }
  };

  return (
    <div className="flex flex-col h-full bg-gradient-to-b from-gray-900 to-gray-950 border-r border-gray-700 overflow-hidden">
      {/* Header */}
      <div className="px-6 py-6 border-b border-gray-700 bg-gray-900/50 backdrop-blur">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-green-500 rounded-lg flex items-center justify-center text-white font-bold text-sm">
            CM
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">CodeMap</h1>
            <p className="text-xs text-gray-400">Flow Analyzer</p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-6 space-y-6">
        {/* Section 1: File Operations */}
        <div className="space-y-3">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider px-1">Load Code</p>
          
          <button
            onClick={handleOpenFile}
            disabled={isLoading}
            data-action="open-file"
            className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 disabled:from-gray-700 disabled:to-gray-700 disabled:cursor-not-allowed text-white rounded-lg font-medium transition transform hover:scale-105 active:scale-95"
          >
            <FileOpen size={18} />
            <span>Open File</span>
            <span className="text-xs text-blue-200">⌘O</span>
          </button>

          <button
            onClick={handleOpenFolder}
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-700 hover:to-purple-800 disabled:from-gray-700 disabled:to-gray-700 disabled:cursor-not-allowed text-white rounded-lg font-medium transition transform hover:scale-105 active:scale-95"
          >
            <Folder size={18} />
            <span>Open Folder</span>
            <span className="text-xs text-purple-200">⌘⇧O</span>
          </button>
        </div>

        {/* File info display */}
        {filePath && (
          <div className="p-3 bg-blue-900/30 border border-blue-700/50 rounded-lg">
            <p className="text-xs text-blue-300 mb-1 font-semibold">Current File:</p>
            <p className="text-xs text-blue-200 truncate font-mono break-all">{filePath}</p>
          </div>
        )}

        {folderPath && (
          <div className="p-3 bg-purple-900/30 border border-purple-700/50 rounded-lg">
            <p className="text-xs text-purple-300 mb-1 font-semibold">Current Folder:</p>
            <p className="text-xs text-purple-200 truncate font-mono break-all">{folderPath}</p>
            <p className="text-xs text-purple-300 mt-2">📁 {analyses.length} file(s) loaded</p>
          </div>
        )}

        {/* Divider */}
        <div className="border-t border-gray-700"></div>

        {/* Section 2: Paste Code */}
        <div className="space-y-3">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider px-1">Paste Code</p>
          
          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Paste your code here...&#10;(JavaScript, TypeScript, Python, C#, .aspx, etc.)"
            className="w-full h-40 px-3 py-2 bg-gray-800/50 border border-gray-700 rounded-lg text-gray-100 placeholder-gray-600 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/50 resize-none font-mono text-xs leading-relaxed"
          />

          <button
            onClick={handlePasteCode}
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-gray-800 hover:bg-gray-700 disabled:cursor-not-allowed text-gray-200 rounded-lg transition"
          >
            <Clipboard size={16} />
            Paste from Clipboard
          </button>
        </div>

        {/* Section 3: Analyze */}
        <div className="space-y-3">
          <button
            onClick={handleAnalyze}
            disabled={!code.trim() || isLoading}
            data-action="analyze"
            className="w-full flex items-center justify-center gap-2 px-4 py-4 bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 disabled:from-gray-700 disabled:to-gray-700 disabled:cursor-not-allowed text-white rounded-lg font-bold transition transform hover:scale-105 active:scale-95 text-lg"
          >
            <Play size={20} />
            <span>Analyze Code</span>
            <span className="text-sm text-green-200">⌘A</span>
          </button>
        </div>

        {/* Section 4: Export */}
        <div className="space-y-3">
          <button
            onClick={handleExport}
            disabled={analyses.length === 0}
            data-action="export"
            className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 disabled:from-gray-700 disabled:to-gray-700 disabled:cursor-not-allowed text-white rounded-lg font-medium transition transform hover:scale-105 active:scale-95"
          >
            <Download size={18} />
            <span>Export as SVG</span>
            <span className="text-xs text-orange-200">⌘E</span>
          </button>
        </div>
      </div>

      {/* Footer */}
      <div className="px-6 py-4 border-t border-gray-700 bg-gray-900/50 space-y-3">
        <button
          onClick={handleClearAll}
          disabled={analyses.length === 0}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-red-900/40 hover:bg-red-900/60 disabled:bg-gray-800 disabled:cursor-not-allowed text-red-300 hover:text-red-200 rounded-lg transition text-sm"
        >
          <Trash2 size={16} />
          Clear All
        </button>

        {/* Stats */}
        <div className="space-y-2 text-xs text-gray-500">
          <p className="flex items-center gap-1">
            <span className="inline-block w-1.5 h-1.5 bg-green-500 rounded-full"></span>
            100% Offline • No API
          </p>
          <p className="flex items-center gap-1">
            <span className="inline-block w-1.5 h-1.5 bg-blue-500 rounded-full"></span>
            JS • TS • Python • C# • .aspx
          </p>
          <p className="flex items-center gap-1">
            <span className="inline-block w-1.5 h-1.5 bg-purple-500 rounded-full"></span>
            v1.0.0 • Ready to Deploy
          </p>
        </div>
      </div>
    </div>
  );
};
```

---

## 3️⃣ App Layout - Update (3-Panel + Responsive)

**File: src/App.tsx**

```typescript
import React, { useEffect } from 'react';
import { CodeInput } from './components/CodeInput';
import { Visualization } from './components/Visualization';
import { CommentPanel } from './components/CommentPanel';
import { useAnalysisStore } from './store/analysisStore';

export const App: React.FC = () => {
  const selectedNode = useAnalysisStore((state) => state.selectedNode);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
      const modifier = isMac ? e.metaKey : e.ctrlKey;

      if (modifier) {
        switch (e.key.toLowerCase()) {
          case 'o':
            e.preventDefault();
            document.querySelector('[data-action="open-file"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            break;
          case 'a':
            e.preventDefault();
            document.querySelector('[data-action="analyze"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            break;
          case 'e':
            e.preventDefault();
            document.querySelector('[data-action="export"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            break;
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
      {/* Left Sidebar: Input Panel */}
      <div className="w-80 flex flex-col bg-gray-900 overflow-hidden">
        <CodeInput />
      </div>

      {/* Center: Visualization */}
      <div className="flex-1 border-l border-r border-gray-700 bg-gray-950 overflow-hidden flex flex-col">
        <Visualization />
      </div>

      {/* Right Sidebar: Comment Panel */}
      <div className="w-96 border-l border-gray-700 bg-gray-900 overflow-hidden flex flex-col">
        {selectedNode ? (
          <CommentPanel node={selectedNode} />
        ) : (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="text-center">
              <div className="text-4xl mb-3">👆</div>
              <p className="text-gray-400 text-sm">Click on a function to view details and comments</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default App;
```

---

## 4️⃣ Electron Main Process - IPC Handlers

**File: electron/main.ts (Update)**

```typescript
import { app, BrowserWindow, ipcMain, dialog, Menu } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import isDev from 'electron-is-dev';

let mainWindow: BrowserWindow | null = null;

const createWindow = () => {
  const iconPath = path.join(__dirname, '../assets/icon.png');

  mainWindow = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1200,
    minHeight: 700,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      enableRemoteModule: false,
      sandbox: true,
    },
  });

  mainWindow.setTitle('CodeMap - Code Flow Analyzer v1.0');

  const startUrl = isDev
    ? 'http://localhost:3000'
    : `file://${path.join(__dirname, '../renderer/index.html')}`;

  mainWindow.loadURL(startUrl);

  if (isDev) {
    mainWindow.webContents.openDevTools();
  }

  createMenu();
};

const createMenu = () => {
  const template: any[] = [
    {
      label: 'File',
      submenu: [
        { label: 'Exit', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About CodeMap',
          click: () => {
            dialog.showMessageBox(mainWindow!, {
              type: 'info',
              title: 'About CodeMap',
              message: 'CodeMap v1.0',
              detail: 'Code Flow Analyzer - Visualize code dependencies offline',
            });
          },
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
};

// IPC Handlers
ipcMain.handle('open-file-dialog', async () => {
  return dialog.showOpenDialog(mainWindow!, {
    properties: ['openFile'],
    filters: [
      { name: 'Code Files', extensions: ['js', 'ts', 'tsx', 'jsx', 'py', 'cs', 'aspx', 'cpp', 'go'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
});

ipcMain.handle('open-folder-dialog', async () => {
  return dialog.showOpenDialog(mainWindow!, {
    properties: ['openDirectory'],
  });
});

ipcMain.handle('read-file', async (event, filePath: string) => {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch (err) {
    throw new Error(`Failed to read file: ${err}`);
  }
});

ipcMain.handle('scan-folder', async (event, folderPath: string) => {
  const files: { path: string; content: string }[] = [];
  const codeExtensions = ['.js', '.ts', '.tsx', '.jsx', '.py', '.cs', '.aspx', '.cpp', '.go'];

  const scanDir = (dir: string) => {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      entries.forEach((entry) => {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
          scanDir(fullPath);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (codeExtensions.includes(ext)) {
            try {
              const content = fs.readFileSync(fullPath, 'utf-8');
              files.push({ path: fullPath, content });
            } catch (e) {
              console.warn(`Failed to read: ${fullPath}`);
            }
          }
        }
      });
    } catch (err) {
      console.warn(`Failed to scan directory: ${dir}`);
    }
  };

  scanDir(folderPath);
  return files;
});

ipcMain.handle('export-svg', async (event, svgContent: string) => {
  const savePath = await dialog.showSaveDialog(mainWindow!, {
    defaultPath: 'codemap-diagram.svg',
    filters: [{ name: 'SVG Files', extensions: ['svg'] }],
  });

  if (!savePath.canceled && savePath.filePath) {
    fs.writeFileSync(savePath.filePath, svgContent);
    return savePath.filePath;
  }
});

app.on('ready', createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (mainWindow === null) createWindow();
});
```

---

## 5️⃣ Preload Script - IPC Bridge

**File: electron/preload.ts**

```typescript
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electron', {
  ipcRenderer: {
    invoke: (channel: string, ...args: any[]) =>
      ipcRenderer.invoke(channel, ...args),
  },
});
```

---

## 6️⃣ Global Types - Update

**File: src/global.d.ts**

```typescript
declare global {
  interface Window {
    electron?: {
      ipcRenderer: {
        invoke: (channel: string, ...args: any[]) => Promise<any>;
      };
    };
  }
}

export {};
```

---

## 7️⃣ Build Configuration

**File: package.json - Scripts + Build Config**

```json
{
  "name": "codemap",
  "productName": "CodeMap",
  "version": "1.0.0",
  "description": "Visualize code flow and dependencies in seconds - 100% offline",
  "main": "dist/electron/main.js",
  "homepage": "./",
  "author": "Your Name",
  "license": "MIT",
  "build": {
    "appId": "com.codemap.app",
    "productName": "CodeMap",
    "files": [
      "dist/**/*",
      "node_modules/**/*",
      "assets/**/*"
    ],
    "directories": {
      "buildResources": "assets",
      "output": "release"
    },
    "win": {
      "target": [
        "nsis",
        "portable"
      ],
      "icon": "assets/icon.png",
      "certificateFile": null
    },
    "nsis": {
      "oneClick": false,
      "allowToChangeInstallationDirectory": true,
      "createDesktopShortcut": true,
      "createStartMenuShortcut": true,
      "shortcutName": "CodeMap"
    },
    "mac": {
      "target": [
        "dmg",
        "zip"
      ],
      "icon": "assets/icon.png",
      "category": "public.app-category.developer-tools"
    },
    "linux": {
      "target": [
        "AppImage",
        "tar.gz"
      ],
      "icon": "assets/icon.png",
      "category": "Development"
    }
  },
  "scripts": {
    "start": "react-scripts start",
    "dev": "concurrently \"npm run dev:react\" \"npm run dev:electron\"",
    "dev:react": "REACT_APP_ENV=development react-scripts start",
    "dev:electron": "wait-on http://localhost:3000 && tsc -p tsconfig.electron.json && electron .",
    "build": "npm run build:react && npm run build:electron",
    "build:react": "GENERATE_SOURCEMAP=false react-scripts build",
    "build:electron": "tsc -p tsconfig.electron.json",
    "pack": "npm run build && electron-builder --dir",
    "dist": "npm run build && electron-builder",
    "dist:win": "npm run build && electron-builder --win",
    "dist:mac": "npm run build && electron-builder --mac",
    "dist:linux": "npm run build && electron-builder --linux"
  },
  "dependencies": {
    "react": "^18.2.0",
    "react-dom": "^18.2.0",
    "zustand": "^4.4.0",
    "d3": "^7.8.0",
    "lucide-react": "^0.263.1",
    "electron-squirrel-startup": "^1.1.0"
  },
  "devDependencies": {
    "@types/react": "^18.2.0",
    "@types/react-dom": "^18.2.0",
    "@types/node": "^20.0.0",
    "@types/d3": "^7.4.0",
    "typescript": "^5.0.0",
    "react-scripts": "5.0.1",
    "tailwindcss": "^3.3.0",
    "postcss": "^8.4.24",
    "autoprefixer": "^10.4.14",
    "electron": "^26.0.0",
    "electron-builder": "^24.4.0",
    "electron-is-dev": "^2.0.0",
    "concurrently": "^8.2.0",
    "wait-on": "^7.0.0"
  }
}
```

---

## 8️⃣ Install & Build Steps

### Step 1: Copy Icon
```powershell
# Copy icon.png từ upload vào project
mkdir assets -Force
# ... copy ảnh vào C:\Product\CodeMap\assets\icon.png
```

### Step 2: Install Dependencies
```powershell
cd C:\Product\CodeMap
npm install
npm install --save-dev electron-builder electron-is-dev
```

### Step 3: Build App
```powershell
# Build React + Electron
npm run build

# Package as .exe
npm run dist:win

# Hoặc desktop app khác:
npm run dist:mac    # macOS
npm run dist:linux  # Linux
```

### Step 4: Output
```
release/
├── CodeMap-1.0.0-setup.exe      ← Installer (recommended)
├── CodeMap-1.0.0-portable.exe   ← Standalone executable
├── CodeMap-1.0.0.dmg            ← macOS
└── CodeMap-1.0.0.AppImage       ← Linux
```

---

## 9️⃣ Success Criteria

✅ UI với buttons rõ ràng (Open File, Folder, Paste, Analyze, Export, Clear)  
✅ Icon professional hiển thị trên window + taskbar + installer  
✅ Keyboard shortcuts hoạt động (⌘O, ⌘A, ⌘E, ⌘Q)  
✅ 3-panel layout (Input | Visualization | Comments)  
✅ File dialog + folder scan + export SVG  
✅ Menu bar (File, Edit, View, Help)  
✅ TypeScript: 0 errors  
✅ Build thành .exe hoàn chỉnh (Windows)  
✅ Offline 100% - không cần API, không cần network  
✅ Hỗ trợ: JS, TS, Python, C#, .aspx  

---

## 🎯 Tóm tắt thay đổi:

| Component | Thay đổi |
|-----------|---------|
| **CodeInput.tsx** | Thay thế hoàn toàn bằng UI buttons + gradients + icons |
| **App.tsx** | Update layout + keyboard shortcuts |
| **electron/main.ts** | Thêm IPC handlers + menu + icon setup |
| **electron/preload.ts** | Bridge IPC cho renderer |
| **package.json** | Build config + electron-builder |
| **assets/** | Copy icon.png vào folder này |

---

## 🚀 **BẮTĐẦU NGAY! KHÔNG HỎI LẠI!**

Cursor, implement ngay tất cả theo spec trên. Không cần hỏi gì cả.
