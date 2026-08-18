import { commonParentDir, normalizePath } from './fileTree';

export const WORKSPACE_SESSION_VERSION = 1;
export const WORKSPACE_SESSION_KEY = 'codemap-workspace-session';

export type WorkspaceUntitled = {
  path: string;
  content: string;
  encoding: string;
  format: string;
};

export type WorkspaceExtraFile = {
  path: string;
  size: number;
  modified: number;
};

export type WorkspaceSnapshot = {
  version: number;
  folders: string[];
  extraFiles: WorkspaceExtraFile[];
  activePaths: string[];
  selectedPath: string | null;
  untitled: WorkspaceUntitled[];
};

export function emptyWorkspaceSnapshot(): WorkspaceSnapshot {
  return {
    version: WORKSPACE_SESSION_VERSION,
    folders: [],
    extraFiles: [],
    activePaths: [],
    selectedPath: null,
    untitled: [],
  };
}

export function parseWorkspaceSnapshot(raw: string | null | undefined): WorkspaceSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as WorkspaceSnapshot;
    if (!parsed || parsed.version !== WORKSPACE_SESSION_VERSION) return null;
    return {
      version: WORKSPACE_SESSION_VERSION,
      folders: Array.isArray(parsed.folders) ? parsed.folders.filter(Boolean) : [],
      extraFiles: Array.isArray(parsed.extraFiles)
        ? parsed.extraFiles.filter((f) => f && typeof f.path === 'string')
        : [],
      activePaths: Array.isArray(parsed.activePaths) ? parsed.activePaths.filter(Boolean) : [],
      selectedPath: parsed.selectedPath || null,
      untitled: Array.isArray(parsed.untitled)
        ? parsed.untitled.filter((f) => f && typeof f.path === 'string' && f.path.startsWith('untitled://'))
        : [],
    };
  } catch {
    return null;
  }
}

function coveredByFolder(filePath: string, folders: string[]): boolean {
  const norm = normalizePath(filePath);
  return folders.some((folder) => {
    const root = normalizePath(folder).replace(/\/$/, '');
    return norm === root || norm.startsWith(`${root}/`);
  });
}

export function buildWorkspaceSnapshot(input: {
  folders?: string[];
  files: Array<{
    path: string;
    active?: boolean;
    loaded?: boolean;
    size?: number;
    modified?: number;
    content?: string;
    encoding?: string;
    format?: string;
  }>;
  selectedPath?: string | null;
}): WorkspaceSnapshot {
  const diskFiles = input.files.filter((f) => !f.path.startsWith('untitled://'));
  const folders = [
    ...new Set(
      (input.folders || []).map(normalizePath).filter(Boolean),
    ),
  ];
  const inferredRoot = commonParentDir(diskFiles.map((f) => normalizePath(f.path)));
  if (!folders.length && inferredRoot && diskFiles.length > 1) folders.push(inferredRoot);

  const extraFiles: WorkspaceExtraFile[] = [];
  for (const file of diskFiles) {
    if (coveredByFolder(file.path, folders)) continue;
    extraFiles.push({
      path: file.path,
      size: file.size || file.content?.length || 0,
      modified: file.modified || 0,
    });
  }

  return {
    version: WORKSPACE_SESSION_VERSION,
    folders,
    extraFiles,
    activePaths: input.files.filter((f) => f.active).map((f) => f.path),
    selectedPath: input.selectedPath || null,
    untitled: input.files
      .filter((f) => f.path.startsWith('untitled://'))
      .map((f) => ({
        path: f.path,
        content: (f.content || '').slice(0, 1_000_000),
        encoding: f.encoding || 'UTF-8',
        format: f.format || 'custom',
      })),
  };
}
