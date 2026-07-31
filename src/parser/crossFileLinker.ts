import { CodeBlock, extractCodeStructure } from '../utils/codeExtractor';

export interface FileDependency {
  from: string;
  to: string;
  functionName: string;
  /** Caller function/method name when type === 'call' */
  fromFunction?: string;
  lineNumber: number;
  definedLine?: number;
  type: 'import' | 'call' | 'reference';
  status: 'resolved' | 'missing';
}

function norm(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+/g, '/');
}

function dirname(p: string): string {
  const n = norm(p);
  const i = n.lastIndexOf('/');
  return i >= 0 ? n.slice(0, i) : '';
}

function resolveRelative(baseDir: string, relative: string): string {
  const parts = baseDir ? baseDir.split('/').filter(Boolean) : [];
  for (const seg of relative.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

/**
 * Strict path resolve: only match when the reference path points at a loaded file
 * (relative to the referencing file, or exact/suffix path with directories).
 * Bare basenames alone are NOT enough unless they resolve in the same folder.
 */
export function resolvePathReference(
  refRaw: string,
  fromFile: string,
  loadedPaths: string[],
): string | null {
  let ref = refRaw.trim().replace(/^["']|["']$/g, '');
  if (!ref) return null;
  // Strip ASP.NET virtual prefix / query / fragment
  ref = ref.replace(/^~\//, '/').replace(/^\.\//, './');
  ref = ref.split('?')[0].split('#')[0].trim();
  if (!ref) return null;

  // Namespaces (using System.Foo) are not file paths
  if (/^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)+$/.test(ref) && !ref.includes('/') && !ref.includes('\\') && !/\.\w{1,5}$/.test(ref)) {
    return null;
  }

  const from = norm(fromFile);
  const fromDir = dirname(from);
  const candidates = new Set<string>();

  const add = (p: string) => {
    const n = norm(p).replace(/^\//, '');
    if (n) candidates.add(n);
  };

  if (ref.startsWith('/') || ref.startsWith('~/')) {
    add(ref.replace(/^~\//, '').replace(/^\//, ''));
  } else if (ref.startsWith('.')) {
    add(resolveRelative(fromDir, ref));
  } else if (ref.includes('/') || ref.includes('\\')) {
    add(resolveRelative(fromDir, ref));
    add(ref);
  } else {
    // Bare filename -> only same-directory neighbor
    add(fromDir ? `${fromDir}/${ref}` : ref);
  }

  const exts = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.cs', '.aspx', '.aspx.cs', '.py', '.master', '.ascx', '.ashx'];

  for (const loaded of loadedPaths) {
    if (loaded === fromFile) continue;
    const fp = norm(loaded);
    const fpNoDrive = fp.replace(/^[A-Za-z]:/, '');
    for (const c of candidates) {
      for (const ext of exts) {
        const tryPath = !ext || c.toLowerCase().endsWith(ext.toLowerCase()) ? c : c + ext;
        const tryNorm = norm(tryPath);
        if (fp === tryNorm || fp.endsWith('/' + tryNorm) || fpNoDrive.endsWith('/' + tryNorm)) {
          return loaded;
        }
        // Exact leaf path match when reference has directories
        if (tryNorm.includes('/')) {
          if (fp.endsWith(tryNorm) || fpNoDrive.endsWith(tryNorm)) return loaded;
        }
      }
    }
  }
  return null;
}

/** Collect file-path references from source (imports, includes, CodeBehind, Src, ...). */
function collectPathRefs(content: string): { ref: string; index: number }[] {
  const refs: { ref: string; index: number }[] = [];
  const patterns: RegExp[] = [
    /\bimport\s+(?:type\s+)?(?:[\w*\s{},]+)\s+from\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bexport\s+[\w*\s{},]*\s+from\s+['"]([^'"]+)['"]/g,
    /CodeBehind\s*=\s*["']([^"']+)["']/gi,
    /MasterPageFile\s*=\s*["']([^"']+)["']/gi,
    /(?:Src|src)\s*=\s*["']([^"']+\.(?:aspx|ascx|cs|js|ts|tsx|jsx|master|ashx)(?:\?[^"']*)?)["']/gi,
    /#\s*INCLUDE\s+(?:VIRTUAL|FILE)\s*=\s*["']([^"']+)["']/gi,
    /<!--\s*#\s*INCLUDE\s+(?:VIRTUAL|FILE)\s*=\s*["']([^"']+)["']\s*-->/gi,
    /\bfrom\s+(\.[\w./]+)\s+import\b/g,
    /\bimport\s+(\.[\w./]+)\b/g,
  ];

  for (const re of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      refs.push({ ref: m[1], index: m.index });
    }
  }
  return refs;
}

/**
 * Cross-file links:
 * 1) Path refs (import/require/INCLUDE/...) -> type 'import'
 * 2) If A->B path link exists AND A calls a function exported by B -> type 'call'
 */
export function analyzeCrossFileDependencies(
  files: Array<{ path: string; content: string }>,
): FileDependency[] {
  if (files.length < 2) return [];
  const loadedPaths = files.map((f) => f.path);
  const dependencies: FileDependency[] = [];
  const seen = new Set<string>();

  for (const file of files) {
    for (const { ref, index } of collectPathRefs(file.content)) {
      const target = resolvePathReference(ref, file.path, loadedPaths);
      if (!target) continue;
      const lineNumber = file.content.slice(0, index).split(/\r?\n/).length;
      const key = `${file.path}|${target}|import|${norm(ref)}|${lineNumber}`;
      if (seen.has(key)) continue;
      seen.add(key);
      dependencies.push({
        from: file.path,
        to: target,
        functionName: ref,
        lineNumber,
        type: 'import',
        status: 'resolved',
      });
    }
  }

  // Path-linked pairs only (A imported/includes B)
  const linkedPairs = new Set(
    dependencies.filter((d) => d.type === 'import').map((d) => `${d.from}|${d.to}`),
  );
  if (!linkedPairs.size) return dependencies;

  type ExportHit = { filePath: string; lineNumber: number; fullName: string; shortName: string };
  const exportIndex = new Map<string, ExportHit[]>();

  for (const file of files) {
    const structure = extractCodeStructure(file.content, file.path);
    const walkExports = (blocks: CodeBlock[]) => {
      for (const b of blocks) {
        if (['function', 'method', 'class', 'arrow'].includes(b.type)) {
          const short = b.name.includes('.') ? b.name.split('.').pop()! : b.name;
          const hit: ExportHit = {
            filePath: file.path,
            lineNumber: b.startLine,
            fullName: b.name,
            shortName: short,
          };
          for (const key of [short, b.name]) {
            const list = exportIndex.get(key) || [];
            list.push(hit);
            exportIndex.set(key, list);
          }
        }
        if (b.children) walkExports(b.children);
      }
    };
    walkExports(structure);
  }

  for (const file of files) {
    const structure = extractCodeStructure(file.content, file.path);
    const walkCalls = (blocks: CodeBlock[]) => {
      for (const b of blocks) {
        for (const call of b.calls || []) {
          const targets = exportIndex.get(call);
          if (!targets) continue;
          for (const t of targets) {
            if (t.filePath === file.path) continue;
            if (!linkedPairs.has(`${file.path}|${t.filePath}`)) continue;
            const key = `${file.path}|${t.filePath}|call|${call}|${b.id}|${b.startLine}`;
            if (seen.has(key)) continue;
            seen.add(key);
            dependencies.push({
              from: file.path,
              to: t.filePath,
              functionName: t.fullName || call,
              fromFunction: b.name,
              lineNumber: b.startLine,
              definedLine: t.lineNumber,
              type: 'call',
              status: 'resolved',
            });
          }
        }
        if (b.children) walkCalls(b.children);
      }
    };
    walkCalls(structure);
  }

  return dependencies;
}

/** Mark blocks that reference external files via path-based deps */
export function annotateExternalCalls(
  blocks: CodeBlock[],
  deps: FileDependency[],
  currentFile: string,
): CodeBlock[] {
  const externalNames = new Set(
    deps.filter((d) => d.from === currentFile).map((d) => d.functionName),
  );

  const walk = (list: CodeBlock[]): CodeBlock[] =>
    list.map((b) => {
      const bodyHit = [...externalNames].some((ref) => (b.body || '').includes(ref));
      const callHit = (b.calls || []).some((c) => externalNames.has(c));
      return {
        ...b,
        externalCall: externalNames.size > 0 && (bodyHit || callHit),
        children: b.children ? walk(b.children) : undefined,
      };
    });

  return walk(blocks);
}
