import { app, BrowserWindow, clipboard, ipcMain, dialog, Menu, Tray, nativeImage } from 'electron';
import { writeSvgToClipboard } from './clipboardSvg';
import * as path from 'path';
import * as fs from 'fs';
import { detectEncoding, decodeBytes, encodeText, Encoding } from './encoding';
import { FILE_DIALOG_FILTERS, isSupportedSourceFile } from './supportedFiles';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

function createMenu() {
  const template: Electron.MenuItemConstructorOptions[] = [
      {
      label: 'File',
      submenu: [
        {
          label: 'New File',
          accelerator: 'CmdOrCtrl+N',
          click: () => mainWindow?.webContents.send('menu-new-file'),
        },
        {
          label: 'Open File',
          accelerator: 'CmdOrCtrl+O',
          click: () => mainWindow?.webContents.send('menu-load-file'),
        },
        {
          label: 'Open Folder',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => mainWindow?.webContents.send('menu-open-folder'),
        },
        {
          label: 'Go to File',
          accelerator: 'CmdOrCtrl+P',
          click: () => mainWindow?.webContents.send('menu-quick-open'),
        },
        { type: 'separator' },
        {
          label: 'Export Diagram...',
          accelerator: 'CmdOrCtrl+E',
          click: () => mainWindow?.webContents.send('menu-export'),
        },
        { type: 'separator' },
        {
          label: 'Exit',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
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
        {
          label: 'Dark Theme',
          type: 'radio',
          checked: true,
          click: () => mainWindow?.webContents.send('set-theme', 'dark'),
        },
        {
          label: 'Light Theme',
          type: 'radio',
          checked: false,
          click: () => mainWindow?.webContents.send('set-theme', 'light'),
        },
        { type: 'separator' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'resetZoom' },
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
            dialog.showMessageBox({
              type: 'info',
              title: 'About CodeMap',
              message: 'CodeMap',
              detail: 'Visualize code flow and dependencies in seconds.',
            });
          },
        },
        { type: 'separator' },
        {
          label: 'Documentation',
          click: () => {
            require('electron').shell.openExternal('https://github.com/codemap/docs');
          },
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createTray() {
  const iconPath = path.join(__dirname, '../../assets/icon.png');
  if (!fs.existsSync(iconPath)) return;

  try {
    const icon = nativeImage.createFromPath(iconPath);
    tray = new Tray(icon);
    tray.setToolTip('CodeMap');

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show',
        click: () => {
          mainWindow?.show();
          mainWindow?.focus();
        },
      },
      {
        label: 'Quit',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);

    tray.setContextMenu(contextMenu);
    tray.on('click', () => {
      mainWindow?.show();
      mainWindow?.focus();
    });
  } catch {
    // Icon not available ? skip tray
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, '../../assets/icon.png');

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    title: 'CodeMap',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    backgroundColor: '#111827',
  });

  createMenu();
  createTray();

  const isDev = process.env.NODE_ENV === 'development';
  if (isDev) {
    mainWindow.loadURL('http://localhost:9000');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (mainWindow === null) createWindow();
});

ipcMain.handle('read-file', async (_event, filePath: string) => {
  try {
    const buffer = fs.readFileSync(filePath);
    const bytes = new Uint8Array(buffer);
    const encoding = detectEncoding(bytes, filePath);
    const content = decodeBytes(bytes, encoding);
    return { success: true, content, encoding };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

/**
 * Stream a source file so the renderer can show genuine byte-level progress.
 * The final decoding intentionally remains here: encoding detection requires the
 * complete byte sequence.
 */
ipcMain.handle('read-file-with-progress', async (event, filePath: string, requestId: string) => {
  try {
    const stat = await fs.promises.stat(filePath);
    const totalBytes = Math.max(1, stat.size);
    event.sender.send('file-read-progress', requestId, 0, totalBytes);
    const chunks: Buffer[] = [];
    let completedBytes = 0;
    await new Promise<void>((resolve, reject) => {
      const stream = fs.createReadStream(filePath);
      stream.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        completedBytes += chunk.length;
        event.sender.send('file-read-progress', requestId, Math.min(completedBytes, totalBytes), totalBytes);
      });
      stream.once('error', reject);
      stream.once('end', resolve);
    });
    const buffer = Buffer.concat(chunks);
    const bytes = new Uint8Array(buffer);
    const encoding = detectEncoding(bytes, filePath);
    const content = decodeBytes(bytes, encoding);
    event.sender.send('file-read-progress', requestId, totalBytes, totalBytes);
    return { success: true, content, encoding };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('read-file-encoded', async (_event, filePath: string, forceEncoding?: Encoding) => {
  try {
    const buffer = fs.readFileSync(filePath);
    const bytes = new Uint8Array(buffer);
    const encoding = forceEncoding || detectEncoding(bytes, filePath);
    const content = decodeBytes(bytes, encoding);
    return { success: true, content, encoding };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('read-file-buffer', async (_event, filePath: string) => {
  try {
    const buffer = fs.readFileSync(filePath);
    return { success: true, buffer: Array.from(buffer) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('read-directory', async (_event, dirPath: string) => {
  try {
    const files: string[] = [];
    const walk = (dir: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (!e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'dist' && e.name !== 'build') {
            walk(full);
          }
        } else {
          files.push(full);
        }
      }
    };
    walk(dirPath);
    return { success: true, files };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('open-file-dialog', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: FILE_DIALOG_FILTERS,
  });
  if (result.canceled) return { success: false, error: 'canceled' };
  return { success: true, filePaths: result.filePaths };
});

ipcMain.handle('save-file-dialog', async (_event, defaultName?: string) => {
  const result = await dialog.showSaveDialog({
    defaultPath: defaultName || 'untitled.txt',
    filters: FILE_DIALOG_FILTERS,
  });
  if (result.canceled || !result.filePath) return { success: false, error: 'canceled' };
  return { success: true, filePath: result.filePath };
});

ipcMain.handle('open-folder-dialog', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory'],
  });
  if (result.canceled) return { success: false, error: 'canceled' };
  return { success: true, filePaths: result.filePaths };
});

ipcMain.handle('scan-folder', async (_event, folderPath: string) => {
  const results: { path: string; content: string; encoding: string }[] = [];
  const walk = (dir: string) => {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (!e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'dist' && e.name !== 'build') {
            walk(full);
          }
        } else if (isSupportedSourceFile(e.name)) {
          try {
            const buffer = fs.readFileSync(full);
            const bytes = new Uint8Array(buffer);
            const encoding = detectEncoding(bytes, full);
            results.push({ path: full, content: decodeBytes(bytes, encoding), encoding });
          } catch { /* skip unreadable */ }
        }
      }
    } catch { /* skip inaccessible dirs */ }
  };
  walk(folderPath);
  return { success: true, files: results };
});

/**
 * Large-workspace path: inventory supported files without decoding their content.
 * The renderer loads bytes only when a file enters the selected diagram scope.
 */
ipcMain.handle('scan-folder-metadata', async (_event, folderPath: string) => {
  const results: { path: string; size: number; modified: number }[] = [];
  const skipDirs = new Set(['node_modules', 'dist', 'build', '.git']);

  const walk = async (dir: string): Promise<void> => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    await Promise.all(
      entries.map(async (entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!entry.name.startsWith('.') && !skipDirs.has(entry.name)) await walk(full);
          return;
        }
        if (!isSupportedSourceFile(entry.name)) return;
        try {
          const stat = await fs.promises.stat(full);
          results.push({ path: full, size: stat.size, modified: stat.mtimeMs });
        } catch {
          /* skip unreadable file */
        }
      }),
    );
  };

  await walk(folderPath);
  results.sort((a, b) => a.path.localeCompare(b.path));
  return { success: true, files: results };
});

ipcMain.handle('path-exists', async (_event, filePath: string) => {
  try {
    return { success: true, exists: fs.existsSync(filePath) };
  } catch (err: any) {
    return { success: false, exists: false, error: err.message };
  }
});

const workspaceSessionPath = () => path.join(app.getPath('userData'), 'workspace-session.json');

ipcMain.handle('load-workspace-session', async () => {
  try {
    const sessionFile = workspaceSessionPath();
    if (!fs.existsSync(sessionFile)) return { success: true, content: null };
    return { success: true, content: fs.readFileSync(sessionFile, 'utf8') };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('save-workspace-session', async (_event, content: string) => {
  try {
    fs.writeFileSync(workspaceSessionPath(), content);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('set-window-theme', async (_event, mode: 'dark' | 'light') => {
  try {
    const { nativeTheme } = require('electron') as typeof import('electron');
    nativeTheme.themeSource = mode;
  } catch {
    /* ignore */
  }
  if (!mainWindow) return { success: false };
  mainWindow.setBackgroundColor(mode === 'light' ? '#f3f4f6' : '#0f172a');
  return { success: true };
});

ipcMain.handle('write-file', async (_event, filePath: string, content: string, encoding?: Encoding) => {
  try {
    const enc = encoding || 'UTF-8';
    const buf = encodeText(content, enc);
    fs.writeFileSync(filePath, buf);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('export-svg', async (_event, svgContent: string) => {
  // Backward compatible: dialog then write SVG.
  const choice = await chooseDiagramExportPath();
  if (!choice.success || !choice.path) return { success: false, canceled: choice.canceled };
  try {
    const out =
      choice.format === 'svg' ? choice.path : choice.path.replace(/\.[^.]+$/, '') + '.svg';
    fs.writeFileSync(out, svgContent, 'utf8');
    return { success: true, path: out };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
});

ipcMain.handle('export-diagram-dialog', async () => chooseDiagramExportPath());

ipcMain.handle(
  'export-diagram-write',
  async (
    _event,
    filePath: string,
    payload: { format: 'svg' | 'png' | 'html'; content: string | number[] },
  ) => {
    try {
      if (payload.format === 'png') {
        const bytes = Array.isArray(payload.content)
          ? Buffer.from(payload.content)
          : Buffer.from(payload.content);
        fs.writeFileSync(filePath, bytes);
      } else {
        fs.writeFileSync(filePath, String(payload.content), 'utf8');
      }
      return { success: true, path: filePath };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  },
);

/** Write SVG vector to the system clipboard (editable in Excel / Word / PowerPoint). */
ipcMain.handle('clipboard-write-svg', async (_event, payload: { svg: string; html: string }) => {
  try {
    const svg = String(payload?.svg || '').trim();
    const html = String(payload?.html || '').trim();
    if (!svg.includes('<svg')) return { success: false, error: 'invalid svg' };
    const formats = writeSvgToClipboard(clipboard, svg, html);
    const hasSvg = formats.some((f) => /svg/i.test(f));
    const hasRaster = formats.some((f) =>
      /png|jpeg|CF_DIB|CF_DIBV5|Bitmap|Device Independent Bitmap/i.test(f),
    );
    return {
      success: true,
      format: 'svg',
      formats,
      hasSvg,
      hasRaster,
      editableVector: hasSvg && !hasRaster,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
});

async function chooseDiagramExportPath(): Promise<{
  success: boolean;
  path?: string;
  format?: 'svg' | 'png' | 'html';
  canceled?: boolean;
}> {
  const savePath = await dialog.showSaveDialog({
    title: 'Export diagram',
    defaultPath: 'codemap-diagram.svg',
    filters: [
      { name: 'SVG Vector (insert in Word / Excel / PowerPoint)', extensions: ['svg'] },
      { name: 'PNG Image', extensions: ['png'] },
      { name: 'HTML (embedded SVG)', extensions: ['html', 'htm'] },
    ],
  });
  if (savePath.canceled || !savePath.filePath) {
    return { success: false, canceled: true };
  }
  let filePath = savePath.filePath;
  const ext = path.extname(filePath).toLowerCase();
  let format: 'svg' | 'png' | 'html' = 'svg';
  if (ext === '.png') format = 'png';
  else if (ext === '.html' || ext === '.htm') format = 'html';
  else {
    format = 'svg';
    if (ext !== '.svg') filePath = `${filePath}.svg`;
  }
  return { success: true, path: filePath, format };
}
