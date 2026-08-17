import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  readFile: (filePath: string) => ipcRenderer.invoke('read-file', filePath),
  readFileEncoded: (filePath: string, encoding?: string) =>
    ipcRenderer.invoke('read-file-encoded', filePath, encoding),
  readFileBuffer: (filePath: string) => ipcRenderer.invoke('read-file-buffer', filePath),
  writeFile: (filePath: string, content: string, encoding?: string) =>
    ipcRenderer.invoke('write-file', filePath, content, encoding),
  readDirectory: (dirPath: string) => ipcRenderer.invoke('read-directory', dirPath),
  openFileDialog: () => ipcRenderer.invoke('open-file-dialog'),
  saveFileDialog: (defaultName?: string) => ipcRenderer.invoke('save-file-dialog', defaultName),
  openFolderDialog: () => ipcRenderer.invoke('open-folder-dialog'),
  scanFolder: (dirPath: string) => ipcRenderer.invoke('scan-folder', dirPath),
  scanFolderMetadata: (dirPath: string) => ipcRenderer.invoke('scan-folder-metadata', dirPath),
  exportSvg: (svgContent: string) => ipcRenderer.invoke('export-svg', svgContent),
  setWindowTheme: (mode: 'dark' | 'light') => ipcRenderer.invoke('set-window-theme', mode),
  onMenuNewFile: (callback: () => void) => ipcRenderer.on('menu-new-file', callback),
  onMenuLoadFile: (callback: () => void) => ipcRenderer.on('menu-load-file', callback),
  onMenuPasteCode: (callback: () => void) => ipcRenderer.on('menu-paste-code', callback),
  onMenuExport: (callback: () => void) => ipcRenderer.on('menu-export', callback),
  onMenuOpenFolder: (callback: () => void) => ipcRenderer.on('menu-open-folder', callback),
  onMenuQuickOpen: (callback: () => void) => ipcRenderer.on('menu-quick-open', callback),
  onSetTheme: (callback: (mode: 'dark' | 'light') => void) =>
    ipcRenderer.on('set-theme', (_e, mode: 'dark' | 'light') => callback(mode)),
});
