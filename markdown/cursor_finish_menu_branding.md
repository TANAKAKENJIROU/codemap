# CodeMap - Hoàn tất Menu & Branding (Final Touch)

**Không hỏi lại, tự implement ngay!**

## Phần còn lại cần làm:

### 1. Menu Bar (electron/main.ts)
Thêm vào electron main process:

```typescript
// File: electron/main.ts - thêm vào sau createWindow()

import { Menu } from 'electron';

const createMenu = () => {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Open File',
          accelerator: 'CmdOrCtrl+O',
          click: (menuItem, window) => {
            // Trigger file open (communicate với renderer via IPC)
          }
        },
        {
          label: 'Open Folder',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => {}
        },
        { type: 'separator' },
        {
          label: 'Export as SVG',
          accelerator: 'CmdOrCtrl+E',
          click: () => {}
        },
        {
          label: 'Export as PNG',
          click: () => {}
        },
        { type: 'separator' },
        {
          label: 'Exit',
          accelerator: 'CmdOrCtrl+Q',
          click: () => app.quit()
        }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'toggleDevTools' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About CodeMap',
          click: () => {
            // Show about dialog
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
};

// Call createMenu() inside app.whenReady()
```

### 2. Window Config (electron/main.ts)
Update createWindow() để có:
```typescript
const mainWindow = new BrowserWindow({
  width: 1400,
  height: 900,
  minWidth: 1000,
  minHeight: 700,
  icon: path.join(__dirname, '../assets/icon.png'), // ← Add icon
  webPreferences: {
    preload: path.join(__dirname, 'preload.js'),
    nodeIntegration: false,
    contextIsolation: true
  }
});

// Window title
mainWindow.setTitle('CodeMap - Code Flow Analyzer');

// Tray icon (optional nhưng nice-to-have)
const tray = new Tray(path.join(__dirname, '../assets/icon.png'));
tray.setToolTip('CodeMap');
tray.on('click', () => {
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
  }
});
```

### 3. Icon Files
Tạo folder `assets/` và tạo icon PNG 512x512 với design:
- Concept: Chữ "C" + đường lines phân nhánh
- Colors: Gradient xanh dương (#2563EB) → xanh lục (#10B981)
- Nếu chưa có design tool, dùng SVG tạm và convert → PNG

**Files cần:**
- `assets/icon.png` (512x512)
- `assets/icon.svg` (source)

### 4. Keyboard Shortcuts (App.tsx)
Thêm vào React component:

```typescript
useEffect(() => {
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) {
      switch (e.key.toLowerCase()) {
        case 'o':
          e.preventDefault();
          // Trigger file open
          break;
        case 'v':
          e.preventDefault();
          // Focus paste textarea
          break;
        case 'a':
          e.preventDefault();
          // Trigger analyze
          break;
        case 'e':
          e.preventDefault();
          // Trigger export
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
```

### 5. Branding Updates (package.json)
```json
{
  "name": "codemap",
  "productName": "CodeMap",
  "version": "1.0.0",
  "description": "Visualize code flow and dependencies in seconds",
  "author": "Your Name <your.email@example.com>",
  "build": {
    "appId": "com.codemap.app",
    "productName": "CodeMap",
    "files": [
      "dist/**/*",
      "node_modules/**/*",
      "assets/**/*"
    ],
    "win": {
      "target": ["nsis", "portable"],
      "icon": "assets/icon.ico"
    },
    "mac": {
      "target": ["dmg", "zip"],
      "icon": "assets/icon.icns"
    },
    "linux": {
      "target": ["AppImage"],
      "icon": "assets/icon.png"
    }
  }
}
```

### 6. Electron Config (electron-builder)
```javascript
// Thêm vào webpack.config.js hoặc tạo electron-builder.yml
build: {
  appId: 'com.codemap.app',
  productName: 'CodeMap',
  directories: {
    output: 'dist',
    buildResources: 'assets'
  },
  win: {
    target: ['nsis', 'portable'],
    certificateFile: null
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true
  }
}
```

---

## Lộ trình thực hiện (không hỏi lại):

1. **Cập nhật electron/main.ts**:
   - Thêm menu template + Menu.setApplicationMenu()
   - Update BrowserWindow config (icon, title, tray)

2. **Cập nhật src/App.tsx**:
   - Thêm keyboard shortcuts useEffect

3. **Tạo assets/ + icon.svg/png**:
   - Thiết kế icon riêng hoặc dùng placeholder

4. **Cập nhật package.json**:
   - Thêm build config, productName, description

5. **Test**:
   - `npm run dev:electron` → xem menu, shortcuts, title
   - Ctrl+O, Ctrl+V, Ctrl+A, Ctrl+E, Ctrl+Q hoạt động không?

---

## Success Criteria:
✓ Menu bar (File/Edit/View/Help) hiển thị
✓ Window title = "CodeMap"
✓ Icon hiển thị trên window + taskbar
✓ Keyboard shortcuts hoạt động (Ctrl+O, V, A, E, Q)
✓ Tray icon (nếu làm)
✓ TypeScript: 0 errors
✓ `npm run dev:electron` chạy thành công

**Bắt đầu ngay, không cần xin phép!**
