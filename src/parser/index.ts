import { parseJavaScriptTypeScript } from './jstsParser';
import { parsePython } from './pythonParser';
import { parseCSharp, parseAspx } from './csharpParser';
import { FileAnalysis } from '../types';

export function parseCode(code: string, filePath: string): FileAnalysis {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  if (['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs'].includes(ext)) {
    return parseJavaScriptTypeScript(code, filePath);
  }
  if (ext === 'py') {
    return parsePython(code, filePath);
  }
  if (ext === 'cs') {
    return parseCSharp(code, filePath);
  }
  if (ext === 'aspx') {
    return parseAspx(code, filePath);
  }
  return parseJavaScriptTypeScript(code, filePath);
}

export { parseJavaScriptTypeScript };
export { parsePython };
export { parseCSharp, parseAspx };
export { buildDependencyGraph, detectCycles } from './linker';
