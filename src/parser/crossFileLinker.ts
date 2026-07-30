import { CodeBlock, extractCodeStructure } from '../utils/codeExtractor';

export interface FileDependency {
  from: string;
  to: string;
  functionName: string;
  lineNumber: number;
  definedLine?: number;
  type: 'import' | 'call' | 'reference';
  status: 'resolved' | 'missing';
}

export interface FileExport {
  filePath: string;
  exports: {
    functionName: string;
    shortName: string;
    type: 'function' | 'method' | 'class' | 'arrow';
    lineNumber: number;
  }[];
}

function shortName(full: string): string {
  const parts = full.split('.');
  return parts[parts.length - 1];
}

export function analyzeFileExports(filePath: string, content: string): FileExport {
  const structure = extractCodeStructure(content, filePath);
  const exports: FileExport['exports'] = [];

  const walk = (blocks: CodeBlock[]) => {
    for (const b of blocks) {
      if (['function', 'method', 'class', 'arrow'].includes(b.type)) {
        exports.push({
          functionName: b.name,
          shortName: shortName(b.name),
          type: b.type as 'function' | 'method' | 'class' | 'arrow',
          lineNumber: b.startLine,
        });
      }
      if (b.children) walk(b.children);
    }
  };
  walk(structure);
  return { filePath, exports };
}

export function analyzeCrossFileDependencies(
  files: Array<{ path: string; content: string }>,
): FileDependency[] {
  const allExports = files.map((f) => analyzeFileExports(f.path, f.content));
  const exportIndex = new Map<string, { filePath: string; lineNumber: number; fullName: string }[]>();

  for (const exp of allExports) {
    for (const e of exp.exports) {
      const list = exportIndex.get(e.shortName) || [];
      list.push({ filePath: exp.filePath, lineNumber: e.lineNumber, fullName: e.functionName });
      exportIndex.set(e.shortName, list);
      if (e.functionName !== e.shortName) {
        const list2 = exportIndex.get(e.functionName) || [];
        list2.push({ filePath: exp.filePath, lineNumber: e.lineNumber, fullName: e.functionName });
        exportIndex.set(e.functionName, list2);
      }
    }
  }

  const dependencies: FileDependency[] = [];
  const seen = new Set<string>();

  for (const file of files) {
    const structure = extractCodeStructure(file.content, file.path);

    const walk = (blocks: CodeBlock[]) => {
      for (const b of blocks) {
        for (const call of b.calls || []) {
          const targets = exportIndex.get(call);
          if (!targets) continue;
          for (const t of targets) {
            if (t.filePath === file.path) continue;
            const key = `${file.path}|${t.filePath}|${call}|${b.startLine}`;
            if (seen.has(key)) continue;
            seen.add(key);
            dependencies.push({
              from: file.path,
              to: t.filePath,
              functionName: call,
              lineNumber: b.startLine,
              definedLine: t.lineNumber,
              type: 'call',
              status: 'resolved',
            });
          }
        }
        if (b.children) walk(b.children);
      }
    };
    walk(structure);

    // import / using / require
    const importRes = [
      /import\s+.*?from\s+['"]([^'"]+)['"]/g,
      /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
      /using\s+([\w.]+)\s*;/g,
      /CodeBehind\s*=\s*["']([^"']+)["']/gi,
    ];
    for (const re of importRes) {
      let match;
      while ((match = re.exec(file.content)) !== null) {
        const importPath = match[1];
        const target = files.find(
          (f) =>
            f.path !== file.path &&
            (f.path.replace(/\\/g, '/').includes(importPath.replace(/\\/g, '/')) ||
              f.path.endsWith(importPath) ||
              f.path.split(/[\\/]/).pop() === importPath.split(/[\\/]/).pop()),
        );
        const lineNumber = file.content.slice(0, match.index).split('\n').length;
        if (target) {
          const key = `${file.path}|${target.path}|import|${lineNumber}`;
          if (seen.has(key)) continue;
          seen.add(key);
          dependencies.push({
            from: file.path,
            to: target.path,
            functionName: importPath,
            lineNumber,
            type: 'import',
            status: 'resolved',
          });
        }
      }
    }
  }

  return dependencies;
}

/** Mark external calls on code blocks */
export function annotateExternalCalls(
  blocks: CodeBlock[],
  deps: FileDependency[],
  currentFile: string,
): CodeBlock[] {
  const externalNames = new Set(
    deps.filter((d) => d.from === currentFile && d.type === 'call').map((d) => d.functionName),
  );

  const walk = (list: CodeBlock[]): CodeBlock[] =>
    list.map((b) => ({
      ...b,
      externalCall: (b.calls || []).some((c) => externalNames.has(c)),
      children: b.children ? walk(b.children) : undefined,
    }));

  return walk(blocks);
}
