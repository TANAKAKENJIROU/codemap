import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  readFile: (filePath: string) => ipcRenderer.invoke('read-file', filePath),
  readFileEncoded: (filePath: string, encoding?: string) =>
    ipcRenderer.invoke('read-file-encoded', filePath, encoding),
  readFileBuffer: (filePath: string) => ipcRenderer.invoke('read-file-buffer', filePath),
  readDirectory: (dirPath: string) => ipcRenderer.invoke('read-directory', dirPath),
  openFileDialog: () => ipcRenderer.invoke('open-file-dialog'),
  openFolderDialog: () => ipcRenderer.invoke('open-folder-dialog'),
  scanFolder: (dirPath: string) => ipcRenderer.invoke('scan-folder', dirPath),
  exportSvg: (svgContent: string) => ipcRenderer.invoke('export-svg', svgContent),
  onMenuLoadFile: (callback: () => void) => ipcRenderer.on('menu-load-file', callback),
  onMenuPasteCode: (callback: () => void) => ipcRenderer.on('menu-paste-code', callback),
  onMenuExport: (callback: () => void) => ipcRenderer.on('menu-export', callback),
  onMenuOpenFolder: (callback: () => void) => ipcRenderer.on('menu-open-folder', callback),
});
