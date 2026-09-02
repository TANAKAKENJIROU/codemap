import { parseJavaScriptTypeScript } from './jstsParser';
import { parsePython } from './pythonParser';
import { parseCSharp, parseAspx } from './csharpParser';
import { FileAnalysis } from '../types';

function emptyAnalysis(filePath: string, language: string): FileAnalysis {
  return {
    filePath,
    language,
    functions: [],
    imports: [],
  };
}

export function parseCode(code: string, filePath: string): FileAnalysis {
  const base = filePath.replace(/^untitled:\/\//i, '');
  const ext = base.split('.').pop()?.toLowerCase() || '';
  if (['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs'].includes(ext)) {
    return parseJavaScriptTypeScript(code, filePath);
  }
  if (ext === 'py') {
    return parsePython(code, filePath);
  }
  if (ext === 'cs') {
    return parseCSharp(code, filePath);
  }
  if (ext === 'vb') {
    const analysis = parseCSharp(code, filePath);
    return { ...analysis, language: 'vb' };
  }
  if (ext === 'aspx' || ext === 'ascx' || ext === 'ashx' || ext === 'asmx' || ext === 'asax' || ext === 'master') {
    return parseAspx(code, filePath);
  }
  if (['bat', 'cmd', 'ps1', 'psm1', 'sh', 'bash', 'zsh'].includes(ext)) {
    return emptyAnalysis(filePath, 'shell');
  }
  if (ext === 'java') {
    // Reuse C# brace parser heuristics for class/method names
    const analysis = parseCSharp(code, filePath);
    return { ...analysis, language: 'java' };
  }
  if (ext === 'html' || ext === 'htm') {
    return emptyAnalysis(filePath, 'html');
  }
  if (ext === 'css') {
    return emptyAnalysis(filePath, 'css');
  }
  // Untitled / extensionless: sniff
  const t = code.trim();
  if (/\bdef\s+\w+\s*\(/.test(t)) return parsePython(code, filePath);
  if (/\bpackage\s+[\w.]+;|\bpublic\s+class\s+\w+/.test(t)) {
    const analysis = parseCSharp(code, filePath);
    return { ...analysis, language: 'java' };
  }
  if (/<%|runat\s*=\s*["']server["']/i.test(t)) return parseAspx(code, filePath);
  return parseJavaScriptTypeScript(code, filePath);
}

export { parseJavaScriptTypeScript };
export { parsePython };
export { parseCSharp, parseAspx };
export { buildDependencyGraph, detectCycles } from './linker';
