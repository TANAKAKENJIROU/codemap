import { FileAnalysis, DependencyGraph, GraphNode, GraphEdge } from '../types';

export function buildDependencyGraph(analyses: FileAnalysis[]): DependencyGraph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const fileMap = new Map<string, FileAnalysis>();

  for (const analysis of analyses) {
    fileMap.set(analysis.filePath, analysis);

    nodes.push({
      id: `file:${analysis.filePath}`,
      label: analysis.filePath,
      type: 'file',
      file: analysis.filePath,
    });

    for (const fn of analysis.functions) {
      nodes.push({
        id: `${fn.type}:${analysis.filePath}:${fn.name}`,
        label: fn.name,
        type: fn.type === 'class' ? 'class' : fn.type === 'method' ? 'method' : 'function',
        file: analysis.filePath,
        line: fn.line,
      });
    }
  }

  const functionIndex = buildFunctionIndex(analyses);

  for (const analysis of analyses) {
    for (const imp of analysis.imports) {
      const resolvedFile = resolveImport(imp.source, analysis.filePath, fileMap);
      if (resolvedFile) {
        edges.push({
          source: `file:${analysis.filePath}`,
          target: `file:${resolvedFile}`,
          type: 'imports',
          label: imp.specifiers.join(', '),
        });
      }
    }

    for (const fn of analysis.functions) {
      const sourceId = `${fn.type}:${analysis.filePath}:${fn.name}`;

      for (const call of fn.calls) {
        if (fn.type === 'class') {
          const targetId = functionIndex.get(call);
          if (targetId) {
            edges.push({ source: sourceId, target: targetId, type: 'extends' });
          }
          continue;
        }

        const targetId = functionIndex.get(call);
        if (targetId) {
          edges.push({ source: sourceId, target: targetId, type: 'calls' });
        }
      }
    }
  }

  return { nodes, edges };
}

function buildFunctionIndex(analyses: FileAnalysis[]): Map<string, string> {
  const index = new Map<string, string>();

  for (const analysis of analyses) {
    for (const fn of analysis.functions) {
      const id = `${fn.type}:${analysis.filePath}:${fn.name}`;
      const shortName = fn.name.includes('.') ? fn.name.split('.').pop()! : fn.name;
      if (!index.has(shortName)) {
        index.set(shortName, id);
      }
      index.set(`${analysis.filePath}:${fn.name}`, id);
    }
  }

  return index;
}

function resolveImport(
  source: string,
  currentFile: string,
  fileMap: Map<string, FileAnalysis>,
): string | null {
  if (fileMap.has(source)) return source;

  const normalized = source.replace(/\./g, '/');
  const extensions = ['', '.ts', '.js', '.py', '.tsx', '.jsx', '.cs', '.aspx', '.aspx.cs'];
  const prefixes = ['', 'src/'];

  for (const prefix of prefixes) {
    for (const ext of extensions) {
      const candidate = `${prefix}${normalized}${ext}`;
      if (fileMap.has(candidate)) return candidate;

      const indexCandidate = `${prefix}${normalized}/index${ext}`;
      if (fileMap.has(indexCandidate)) return indexCandidate;
    }
  }

  const dir = currentFile.replace(/[/\\][^/\\]*$/, '');
  const relativePath = source.startsWith('.')
    ? resolvePath(dir, source)
    : source;

  for (const ext of extensions) {
    const candidate = `${relativePath}${ext}`;
    if (fileMap.has(candidate)) return candidate;
  }

  return null;
}

function resolvePath(base: string, relative: string): string {
  const parts = base.split('/');
  const segments = relative.split('/');

  for (const seg of segments) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }

  return parts.join('/');
}

export function detectCycles(graph: DependencyGraph): string[][] {
  const fileEdges = graph.edges.filter(e => e.type === 'imports');
  const adjacency = new Map<string, string[]>();

  for (const edge of fileEdges) {
    const src = edge.source.replace(/^file:/, '');
    const tgt = edge.target.replace(/^file:/, '');
    if (!adjacency.has(src)) adjacency.set(src, []);
    adjacency.get(src)!.push(tgt);
  }

  const allFiles = new Set<string>();
  for (const [src, targets] of adjacency) {
    allFiles.add(src);
    for (const t of targets) allFiles.add(t);
  }

  const cycles: string[][] = [];
  const visited = new Set<string>();
  const inStack = new Set<string>();
  const stack: string[] = [];

  function dfs(node: string): void {
    visited.add(node);
    inStack.add(node);
    stack.push(node);

    const neighbors = adjacency.get(node) || [];
    for (const neighbor of neighbors) {
      if (inStack.has(neighbor)) {
        const cycleStart = stack.indexOf(neighbor);
        const cycle = [...stack.slice(cycleStart), neighbor];
        cycles.push(cycle);
      } else if (!visited.has(neighbor)) {
        dfs(neighbor);
      }
    }

    stack.pop();
    inStack.delete(node);
  }

  for (const file of allFiles) {
    if (!visited.has(file)) {
      dfs(file);
    }
  }

  return cycles;
}
