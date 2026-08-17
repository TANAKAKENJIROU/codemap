import { commonParentDir, normalizePath } from './fileTree';

export type QuickOpenHit = {
  path: string;
  name: string;
  dir: string;
  score: number;
};

function basename(filePath: string): string {
  const norm = normalizePath(filePath);
  const i = norm.lastIndexOf('/');
  return i >= 0 ? norm.slice(i + 1) : norm;
}

function dirname(filePath: string): string {
  const norm = normalizePath(filePath);
  const i = norm.lastIndexOf('/');
  return i >= 0 ? norm.slice(0, i) : '';
}

/** Sequential subsequence score: earlier / denser matches rank higher. */
function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 1;
  if (t === q) return 200;
  if (t.startsWith(q)) return 140 - Math.min(40, t.length - q.length);
  const idx = t.indexOf(q);
  if (idx >= 0) return 100 - Math.min(40, idx);
  let qi = 0;
  let last = -1;
  let gaps = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] !== q[qi]) continue;
    if (last >= 0) gaps += i - last - 1;
    last = i;
    qi += 1;
  }
  if (qi < q.length) return 0;
  return Math.max(1, 60 - gaps);
}

/** Score path segments in order, so `src/util helper` is more precise than a name-only match. */
function pathScore(query: string, text: string): number {
  const terms = query
    .toLowerCase()
    .replace(/\\/g, '/')
    .split(/[\s/]+/)
    .filter(Boolean);
  if (!terms.length) return 1;
  const haystack = text.toLowerCase().replace(/\\/g, '/');
  let cursor = 0;
  let score = 0;
  for (const term of terms) {
    const index = haystack.indexOf(term, cursor);
    if (index < 0) return 0;
    score += 120 - Math.min(90, index - cursor) + Math.min(30, term.length * 3);
    cursor = index + term.length;
  }
  return score;
}

export function rankQuickOpen(
  files: { path: string }[],
  query: string,
  limit = 80,
): QuickOpenHit[] {
  const paths = files.map((f) => normalizePath(f.path)).filter((p) => !p.startsWith('untitled://'));
  const root = commonParentDir(paths);
  const q = query.trim();
  const hits: QuickOpenHit[] = [];
  for (const file of files) {
    const path = normalizePath(file.path);
    const name = basename(path);
    const absDir = dirname(path);
    const dir =
      path.startsWith('untitled://')
        ? '(untitled)'
        : root && absDir.startsWith(root)
          ? absDir.slice(root.length).replace(/^\//, '') || '.'
          : absDir.replace(/\//g, '/');
    const nameScore = fuzzyScore(q, name);
    const relativePath = dir === '.' ? name : `${dir}/${name}`;
    const relativePathScore = pathScore(q, relativePath);
    const absolutePathScore = pathScore(q, path);
    const hasPathIntent = /[\\/\s]/.test(q);
    const score = q
      ? hasPathIntent
        ? Math.max(relativePathScore * 3, absolutePathScore * 2, nameScore)
        : Math.max(nameScore * 3, relativePathScore * 2, absolutePathScore)
      : 1;
    if (q && score <= 0) continue;
    hits.push({ path: file.path, name, dir, score });
  }
  hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  return hits.slice(0, limit);
}
