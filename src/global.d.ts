declare module '*.css';
declare module '*.png' {
  const src: string;
  export default src;
}
declare module '*.jpg' {
  const src: string;
  export default src;
}
declare module '*.jpeg' {
  const src: string;
  export default src;
}
declare module '*.ico' {
  const src: string;
  export default src;
}

interface ElectronAPI {
  readFile: (filePath: string) => Promise<{ success: boolean; content?: string; encoding?: string; error?: string }>;
  readFileWithProgress: (
    filePath: string,
    onProgress: (completedBytes: number, totalBytes: number) => void,
  ) => Promise<{ success: boolean; content?: string; encoding?: string; error?: string }>;
  readFileEncoded: (
    filePath: string,
    encoding?: string,
  ) => Promise<{ success: boolean; content?: string; encoding?: string; error?: string }>;
  readFileBuffer: (filePath: string) => Promise<{ success: boolean; buffer?: number[]; error?: string }>;
  writeFile: (
    filePath: string,
    content: string,
    encoding?: string,
  ) => Promise<{ success: boolean; error?: string }>;
  readDirectory: (dirPath: string) => Promise<{ success: boolean; files?: string[]; error?: string }>;
  openFileDialog: () => Promise<{ success: boolean; filePaths?: string[]; error?: string }>;
  saveFileDialog: (defaultName?: string) => Promise<{ success: boolean; filePath?: string; error?: string }>;
  openFolderDialog: () => Promise<{ success: boolean; filePaths?: string[]; error?: string }>;
  scanFolder: (
    dirPath: string,
  ) => Promise<{ success: boolean; files?: { path: string; content: string; encoding?: string }[] }>;
  scanFolderMetadata: (
    dirPath: string,
  ) => Promise<{ success: boolean; files?: { path: string; size: number; modified: number }[]; error?: string }>;
  pathExists: (filePath: string) => Promise<{ success: boolean; exists?: boolean; error?: string }>;
  loadWorkspaceSession: () => Promise<{ success: boolean; content?: string | null; error?: string }>;
  saveWorkspaceSession: (content: string) => Promise<{ success: boolean; error?: string }>;
  exportSvg: (svgContent: string) => Promise<{ success: boolean; path?: string; canceled?: boolean; error?: string }>;
  exportDiagramDialog: () => Promise<{
    success: boolean;
    path?: string;
    format?: 'svg' | 'png' | 'html';
    canceled?: boolean;
  }>;
  exportDiagramWrite: (
    filePath: string,
    payload: { format: 'svg' | 'png' | 'html'; content: string | number[] },
  ) => Promise<{ success: boolean; path?: string; error?: string }>;
  clipboardWriteSvg: (payload: { svg: string; html: string }) => Promise<{
    success: boolean;
    format?: 'svg';
    formats?: string[];
    hasSvg?: boolean;
    hasRaster?: boolean;
    editableVector?: boolean;
    error?: string;
  }>;
  setWindowTheme: (mode: 'dark' | 'light') => Promise<{ success: boolean }>;
  onMenuNewFile: (callback: () => void) => void;
  onMenuLoadFile: (callback: () => void) => void;
  onMenuPasteCode: (callback: () => void) => void;
  onMenuExport: (callback: () => void) => void;
  onMenuOpenFolder: (callback: () => void) => void;
  onMenuQuickOpen: (callback: () => void) => void;
  onSetTheme: (callback: (mode: 'dark' | 'light') => void) => void;
}

interface Window {
  electronAPI?: ElectronAPI;
}
