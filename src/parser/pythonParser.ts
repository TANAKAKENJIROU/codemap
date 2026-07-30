import { ParsedFunction, FileAnalysis, ImportInfo } from '../types';

export function parsePython(code: string, filePath: string): FileAnalysis {
  const lines = code.split('\n');
  const functions: ParsedFunction[] = [];
  const imports: ImportInfo[] = [];

  let currentClass: string | null = null;
  let classIndent = 0;
  let pendingDecorators: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    const decoratorMatch = line.match(/^\s*@(\w+)/);
    if (decoratorMatch) {
      pendingDecorators.push(decoratorMatch[1]);
      continue;
    }

    const classMatch = line.match(/^class\s+(\w+)(?:\(([^)]*)\))?/);
    if (classMatch) {
      const indent = line.search(/\S/);
      currentClass = classMatch[1];
      classIndent = indent;

      const calls = extractCalls(line);
      const parentClasses = classMatch[2]
        ? classMatch[2].split(',').map(s => s.trim()).filter(Boolean)
        : [];

      functions.push({
        name: classMatch[1],
        type: 'class',
        line: lineNumber,
        file: filePath,
        calls: [...calls, ...parentClasses],
        imports: pendingDecorators.length ? [...pendingDecorators] : [],
      });
      pendingDecorators = [];
      continue;
    }

    const methodMatch = line.match(/^(\s+)def\s+(\w+)\s*\(self[\s,)]/);
    if (methodMatch && currentClass) {
      const indent = methodMatch[1].length;
      if (indent > classIndent) {
        const body = collectFunctionBody(lines, i);
        const calls = extractCalls(body);
        functions.push({
          name: `${currentClass}.${methodMatch[2]}`,
          type: 'method',
          line: lineNumber,
          file: filePath,
          calls,
          imports: pendingDecorators.length ? [...pendingDecorators] : [],
        });
        pendingDecorators = [];
        continue;
      }
    }

    const funcMatch = line.match(/^def\s+(\w+)\s*\(/);
    if (funcMatch) {
      currentClass = null;
      const body = collectFunctionBody(lines, i);
      const calls = extractCalls(body);
      functions.push({
        name: funcMatch[1],
        type: 'function',
        line: lineNumber,
        file: filePath,
        calls,
        imports: pendingDecorators.length ? [...pendingDecorators] : [],
      });
      pendingDecorators = [];
      continue;
    }

    const importMatch = line.match(/^import\s+(\S+)/);
    if (importMatch) {
      imports.push({
        source: importMatch[1],
        specifiers: [importMatch[1]],
        line: lineNumber,
      });
      pendingDecorators = [];
      continue;
    }

    const fromImportMatch = line.match(/^from\s+(\S+)\s+import\s+(.+)/);
    if (fromImportMatch) {
      const specifiers = fromImportMatch[2]
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      imports.push({
        source: fromImportMatch[1],
        specifiers,
        line: lineNumber,
      });
      pendingDecorators = [];
      continue;
    }

    if (line.trim() !== '' && !line.match(/^\s/)) {
      if (currentClass !== null) {
        currentClass = null;
      }
      pendingDecorators = [];
    }
  }

  return { filePath, language: 'python', functions, imports };
}

function collectFunctionBody(lines: string[], startIndex: number): string {
  const defLine = lines[startIndex];
  const baseIndent = defLine.search(/\S/);
  const bodyLines = [defLine];

  for (let i = startIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') {
      bodyLines.push(line);
      continue;
    }
    const indent = line.search(/\S/);
    if (indent <= baseIndent) break;
    bodyLines.push(line);
  }

  return bodyLines.join('\n');
}

function extractCalls(code: string): string[] {
  const callPattern = /\b(\w+)\s*\(/g;
  const calls: Set<string> = new Set();
  const keywords = new Set([
    'if', 'for', 'while', 'def', 'class', 'return', 'print',
    'with', 'assert', 'except', 'raise', 'import', 'from',
    'yield', 'del', 'pass', 'break', 'continue', 'lambda',
    'not', 'and', 'or', 'in', 'is', 'True', 'False', 'None',
  ]);

  let match;
  while ((match = callPattern.exec(code)) !== null) {
    if (!keywords.has(match[1])) {
      calls.add(match[1]);
    }
  }

  return Array.from(calls);
}
