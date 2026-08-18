/** VS Code-style nested file explorer helpers (pure, no React). */

export type DirNode = {
  kind: 'dir';
  /** Normalized absolute folder path (or "(untitled)" / "(files)"). */
  path: string;
  name: string;
  dirs: Map<string, DirNode>;
  files: { name: string; index: number }[];
};

export type FlatRow =
  | { type: 'folder'; path: string; name: string; depth: number; indices: number[]; active: number; all: boolean }
  | { type: 'file'; index: number; name: string; depth: number };

export function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

/** Full path shown on diagram regions and Details. */
export function displayFilePath(filePath: string): string {
  const norm = normalizePath(filePath || '');
  if (!norm) return '';
  if (norm.startsWith('untitled://')) return norm;
  return norm;
}

export function fileBaseName(filePath: string): string {
  const norm = displayFilePath(filePath);
  return norm.split('/').pop() || norm;
}

/**
 * Row to scroll to for a file without expanding collapsed folders:
 * the file itself when visible, otherwise the deepest visible ancestor folder.
 */
export function findVisiblePathRowIndex(
  filePath: string,
  rows: FlatRow[],
  files: { path: string }[],
): number {
  const norm = normalizePath(filePath);
  if (!norm) return -1;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.type === 'file' && normalizePath(files[row.index]?.path || '') === norm) return i;
  }
  let best = -1;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.type !== 'folder') continue;
    if (row.path === '(untitled)' && norm.startsWith('untitled://')) best = i;
    else if (norm === row.path || norm.startsWith(`${row.path}/`)) best = i;
  }
  return best;
}

export function emptyDir(path: string, name: string): DirNode {
  return { kind: 'dir', path, name, dirs: new Map(), files: [] };
}

/** Longest common directory prefix shared by every absolute file path. */
export function commonParentDir(paths: string[]): string {
  if (!paths.length) return '';
  const split = paths.map((p) => p.split('/').filter(Boolean));
  const first = split[0];
  let depth = first.length - 1; // exclude filename
  for (let i = 1; i < split.length; i++) {
    const parts = split[i];
    let shared = 0;
    const max = Math.min(depth, parts.length - 1);
    while (shared < max && first[shared] === parts[shared]) shared += 1;
    depth = shared;
  }
  if (depth <= 0) return '';
  const abs = paths[0].startsWith('/');
  return `${abs ? '/' : ''}${first.slice(0, depth).join('/')}`;
}

export function collectFileIndices(node: DirNode): number[] {
  const out: number[] = node.files.map((f) => f.index);
  for (const child of node.dirs.values()) out.push(...collectFileIndices(child));
  return out;
}

export function buildExplorerTree(
  files: { path: string }[],
): { roots: DirNode[]; rootLabel: string } {
  const untitled: DirNode = emptyDir('(untitled)', '(untitled)');
  const absolute: { path: string; index: number; name: string }[] = [];

  files.forEach((file, index) => {
    const norm = normalizePath(file.path);
    if (norm.startsWith('untitled://')) {
      untitled.files.push({ name: norm.slice('untitled://'.length) || norm, index });
      return;
    }
    const name = norm.split('/').pop() || norm;
    absolute.push({ path: norm, index, name });
  });

  const roots: DirNode[] = [];
  if (untitled.files.length) roots.push(untitled);
  if (!absolute.length) return { roots, rootLabel: '' };

  const parent = commonParentDir(absolute.map((f) => f.path));
  const rootName = parent ? parent.split('/').pop() || parent : '(files)';
  const rootPath = parent || '(files)';
  const root = emptyDir(rootPath, rootName);

  for (const file of absolute) {
    const rel =
      parent && file.path.startsWith(`${parent}/`)
        ? file.path.slice(parent.length + 1)
        : file.path.replace(/^\//, '');
    const parts = rel.split('/').filter(Boolean);
    if (!parts.length) continue;
    let cursor = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      const absChild = parent
        ? `${parent}/${parts.slice(0, i + 1).join('/')}`
        : parts.slice(0, i + 1).join('/');
      let next = cursor.dirs.get(seg);
      if (!next) {
        next = emptyDir(absChild, seg);
        cursor.dirs.set(seg, next);
      }
      cursor = next;
    }
    cursor.files.push({ name: parts[parts.length - 1], index: file.index });
  }

  roots.push(root);
  return { roots, rootLabel: parent };
}

export function collectFolderPaths(nodes: DirNode[]): string[] {
  const out: string[] = [];
  const walk = (n: DirNode) => {
    out.push(n.path);
    for (const child of n.dirs.values()) walk(child);
  };
  for (const n of nodes) walk(n);
  return out;
}

/**
 * Folder paths that must be expanded to make `filePath` visible under `roots`.
 * Imported trees start collapsed; Quick Open / selection reveal these ancestors.
 */
export function revealFoldersForFile(filePath: string, roots: DirNode[]): string[] {
  const norm = normalizePath(filePath);
  if (norm.startsWith('untitled://')) return ['(untitled)'];
  const disk = roots.find((r) => r.path !== '(untitled)');
  if (!disk) return [];
  const out: string[] = [disk.path];
  if (!norm.startsWith(`${disk.path}/`)) return out;
  const parts = norm.slice(disk.path.length + 1).split('/').filter(Boolean);
  parts.pop();
  let acc = disk.path;
  for (const seg of parts) {
    acc = `${acc}/${seg}`;
    out.push(acc);
  }
  return out;
}

export function flattenTree(
  nodes: DirNode[],
  expanded: Set<string>,
  files: { active: boolean }[],
  depth = 0,
  out: FlatRow[] = [],
): FlatRow[] {
  const sortedDirs = [...nodes].sort((a, b) => a.name.localeCompare(b.name));
  for (const dir of sortedDirs) {
    const indices = collectFileIndices(dir);
    if (!indices.length && !dir.dirs.size) continue;
    const active = indices.filter((i) => files[i]?.active).length;
    out.push({
      type: 'folder',
      path: dir.path,
      name: dir.name,
      depth,
      indices,
      active,
      all: indices.length > 0 && active === indices.length,
    });
    if (!expanded.has(dir.path)) continue;
    const childDirs = Array.from(dir.dirs.values()).sort((a, b) => a.name.localeCompare(b.name));
    flattenTree(childDirs, expanded, files, depth + 1, out);
    const childFiles = [...dir.files].sort((a, b) => a.name.localeCompare(b.name));
    for (const file of childFiles) {
      out.push({ type: 'file', index: file.index, name: file.name, depth: depth + 1 });
    }
  }
  return out;
}
