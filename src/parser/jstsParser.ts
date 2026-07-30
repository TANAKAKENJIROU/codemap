import { ParsedFunction, FileAnalysis, ImportInfo } from '../types';

const BUILTIN_CALLS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'throw', 'new',
  'typeof', 'instanceof', 'void', 'delete', 'await', 'yield', 'super',
  'console', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
]);

function stripComments(code: string): string {
  let result = '';
  let i = 0;
  while (i < code.length) {
    if (code[i] === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') i++;
    } else if (code[i] === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < code.length - 1 && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
    } else if (code[i] === '`') {
      result += '`';
      i++;
      while (i < code.length && code[i] !== '`') {
        if (code[i] === '\\') { result += ' '; i++; }
        if (i < code.length) { result += ' '; i++; }
      }
      if (i < code.length) { result += '`'; i++; }
    } else if (code[i] === '"' || code[i] === "'") {
      const q = code[i];
      result += q;
      i++;
      while (i < code.length && code[i] !== q) {
        if (code[i] === '\\') { result += ' '; i++; }
        if (i < code.length) { result += code[i]; i++; }
      }
      if (i < code.length) { result += q; i++; }
    } else {
      result += code[i];
      i++;
    }
  }
  return result;
}

function findMatchingBrace(code: string, startIndex: number): number {
  let depth = 0;
  for (let i = startIndex; i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return code.length - 1;
}

function extractCalls(body: string): string[] {
  const callPattern = /\b([a-zA-Z_$][\w$]*)\s*\(/g;
  const calls = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = callPattern.exec(body)) !== null) {
    const name = match[1];
    if (!BUILTIN_CALLS.has(name) && !/^[A-Z]/.test(name)) {
      calls.add(name);
    }
  }
  return Array.from(calls);
}

function getLineNumber(code: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < code.length; i++) {
    if (code[i] === '\n') line++;
  }
  return line;
}

export function parseJavaScriptTypeScript(code: string, filePath: string): FileAnalysis {
  const cleaned = stripComments(code);
  const functions: ParsedFunction[] = [];
  const imports: ImportInfo[] = [];

  // Extract imports
  const importFromRe = /^import\s+(.+)\s+from\s+['"](.*?)['"]/gm;
  let m: RegExpExecArray | null;
  while ((m = importFromRe.exec(cleaned)) !== null) {
    const specPart = m[1].trim();
    const source = m[2];
    const specifiers: string[] = [];
    const braceMatch = specPart.match(/\{([^}]+)\}/);
    if (braceMatch) {
      braceMatch[1].split(',').forEach(s => {
        const trimmed = s.trim().split(/\s+as\s+/);
        if (trimmed[0]) specifiers.push(trimmed[trimmed.length - 1]);
      });
    }
    const defaultMatch = specPart.match(/^([a-zA-Z_$][\w$]*)/);
    if (defaultMatch && !specPart.startsWith('{') && !specPart.startsWith('*')) {
      specifiers.unshift(defaultMatch[1]);
    }
    const starMatch = specPart.match(/\*\s+as\s+(\w+)/);
    if (starMatch) specifiers.push(starMatch[1]);

    imports.push({ source, specifiers, line: getLineNumber(cleaned, m.index) });
  }

  const requireRe = /(?:const|let|var)\s+(.+?)\s*=\s*require\s*\(\s*['"](.*?)['"]\s*\)/g;
  while ((m = requireRe.exec(cleaned)) !== null) {
    const specPart = m[1].trim();
    const source = m[2];
    const specifiers: string[] = [];
    const braceMatch = specPart.match(/\{([^}]+)\}/);
    if (braceMatch) {
      braceMatch[1].split(',').forEach(s => {
        const t = s.trim();
        if (t) specifiers.push(t);
      });
    } else {
      specifiers.push(specPart);
    }
    imports.push({ source, specifiers, line: getLineNumber(cleaned, m.index) });
  }

  // Dynamic imports
  const dynImportRe = /import\s*\(\s*['"](.*?)['"]\s*\)/g;
  while ((m = dynImportRe.exec(cleaned)) !== null) {
    imports.push({ source: m[1], specifiers: [], line: getLineNumber(cleaned, m.index) });
  }

  // Extract classes
  const classRe = /(?:export\s+)?(?:default\s+)?class\s+(\w+)(?:\s+extends\s+\w+)?\s*\{/g;
  while ((m = classRe.exec(cleaned)) !== null) {
    const className = m[1];
    const classLine = getLineNumber(cleaned, m.index);
    const bodyStart = m.index + m[0].length - 1;
    const bodyEnd = findMatchingBrace(cleaned, bodyStart);
    const classBody = cleaned.substring(bodyStart + 1, bodyEnd);

    const classCalls = extractCalls(classBody);
    functions.push({
      name: className,
      type: 'class',
      line: classLine,
      file: filePath,
      calls: classCalls,
      imports: [],
    });

    // Extract methods inside class
    const methodRe = /(?:(?:static|async|get|set|public|private|protected)\s+)*(\w+)\s*\([^)]*\)\s*(?::\s*\w+[^{]*)?\s*\{/g;
    let mm: RegExpExecArray | null;
    while ((mm = methodRe.exec(classBody)) !== null) {
      const methodName = mm[1];
      if (['constructor', 'if', 'for', 'while', 'switch', 'catch'].includes(methodName)) continue;
      const methodBodyStart = mm.index + mm[0].length - 1;
      const methodBodyEnd = findMatchingBrace(classBody, methodBodyStart);
      const methodBody = classBody.substring(methodBodyStart + 1, methodBodyEnd);
      const methodCalls = extractCalls(methodBody);
      functions.push({
        name: methodName,
        type: 'method',
        line: getLineNumber(cleaned, bodyStart + 1 + mm.index),
        file: filePath,
        calls: methodCalls,
        imports: [],
      });
    }
  }

  // Extract standalone functions
  const funcRe = /(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+(\w+)\s*\([^)]*\)\s*(?::\s*[^{]*)?\s*\{/g;
  while ((m = funcRe.exec(cleaned)) !== null) {
    const funcName = m[1];
    const bodyStart = m.index + m[0].length - 1;
    const bodyEnd = findMatchingBrace(cleaned, bodyStart);
    const body = cleaned.substring(bodyStart + 1, bodyEnd);
    functions.push({
      name: funcName,
      type: 'function',
      line: getLineNumber(cleaned, m.index),
      file: filePath,
      calls: extractCalls(body),
      imports: [],
    });
  }

  // Extract arrow functions
  const arrowRe = /(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[a-zA-Z_$]\w*)\s*(?::\s*[^=]*?)?\s*=>/g;
  while ((m = arrowRe.exec(cleaned)) !== null) {
    const arrowName = m[1];
    const afterArrow = cleaned.indexOf('=>', m.index) + 2;
    const rest = cleaned.substring(afterArrow).trimStart();
    let body: string;
    if (rest[0] === '{') {
      const absStart = cleaned.indexOf('{', afterArrow);
      const bodyEnd = findMatchingBrace(cleaned, absStart);
      body = cleaned.substring(absStart + 1, bodyEnd);
    } else {
      const endIdx = rest.search(/[;\n]/);
      body = endIdx === -1 ? rest : rest.substring(0, endIdx);
    }
    functions.push({
      name: arrowName,
      type: 'arrow',
      line: getLineNumber(cleaned, m.index),
      file: filePath,
      calls: extractCalls(body),
      imports: [],
    });
  }

  // Extract exports info
  const exportRe = /export\s+\{([^}]+)\}/g;
  while ((m = exportRe.exec(cleaned)) !== null) {
    // Named exports don't create new functions, skip
  }

  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const langMap: Record<string, string> = {
    js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
    ts: 'typescript', tsx: 'typescript',
  };

  return {
    filePath,
    language: langMap[ext] || 'javascript',
    functions,
    imports,
  };
}
