import { load as yamlLoad } from 'js-yaml';
import Papa from 'papaparse';
import { parseCode } from '../parser';
import { FileAnalysis } from '../types';

export type DataFormat =
  | 'json'
  | 'yaml'
  | 'xml'
  | 'html'
  | 'css'
  | 'csv'
  | 'code'
  | 'js'
  | 'ts'
  | 'py'
  | 'cs'
  | 'vb'
  | 'java'
  | 'aspx'
  | 'shell'
  | 'mermaid'
  | 'mindmap'
  | 'custom';

export const FORMAT_OPTIONS: { value: DataFormat; label: string }[] = [
  { value: 'json', label: 'JSON' },
  { value: 'yaml', label: 'YAML' },
  { value: 'xml', label: 'XML' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'csv', label: 'CSV' },
  { value: 'js', label: 'JS' },
  { value: 'ts', label: 'TS' },
  { value: 'py', label: 'PY' },
  { value: 'java', label: 'JAVA' },
  { value: 'cs', label: 'C#' },
  { value: 'vb', label: 'VB' },
  { value: 'aspx', label: 'ASPX' },
  { value: 'shell', label: 'Shell' },
  { value: 'code', label: 'Code' },
  { value: 'mermaid', label: 'MMD' },
  { value: 'mindmap', label: 'Mind' },
  { value: 'custom', label: 'Text' },
];

/** Formats that build code-structure diagrams (fishbone / tree). */
export function isCodeDataFormat(fmt: DataFormat): boolean {
  return (
    fmt === 'code' ||
    fmt === 'js' ||
    fmt === 'ts' ||
    fmt === 'py' ||
    fmt === 'cs' ||
    fmt === 'vb' ||
    fmt === 'java' ||
    fmt === 'aspx' ||
    fmt === 'shell' ||
    fmt === 'html' ||
    fmt === 'css' ||
    fmt === 'xml'
  );
}

export interface ParsedData {
  format: DataFormat;
  data: unknown;
  raw: string;
  encoding?: string;
}

export function detectFormat(content: string, filePath = ''): DataFormat {
  const base = filePath.replace(/^untitled:\/\//i, '').split(/[\\/]/).pop() || filePath;
  const ext = base.includes('.') ? base.split('.').pop()?.toLowerCase() || '' : '';

  if (ext === 'aspx' || ext === 'ascx' || ext === 'ashx' || ext === 'asp' || ext === 'asmx' || ext === 'asax' || ext === 'master') return 'aspx';
  if (ext === 'cs') return 'cs';
  if (ext === 'vb') return 'vb';
  if (ext === 'java') return 'java';
  if (['bat', 'cmd', 'ps1', 'psm1', 'sh', 'bash', 'zsh'].includes(ext)) return 'shell';
  if (['js', 'jsx', 'mjs', 'cjs'].includes(ext)) return 'js';
  if (['ts', 'tsx'].includes(ext)) return 'ts';
  if (ext === 'py') return 'py';
  if (ext === 'css') return 'css';
  if (['html', 'htm'].includes(ext)) return 'html';
  if (ext === 'json') return 'json';
  if (['yml', 'yaml'].includes(ext)) return 'yaml';
  if (['xml', 'xsl', 'xslt', 'xsd', 'dtd', 'resx', 'wsdl', 'config', 'sitemap'].includes(ext)) return 'xml';
  if (['csv', 'tsv'].includes(ext)) return 'csv';
  if (['mmd', 'mermaid'].includes(ext)) return 'mermaid';
  if (ext === 'mup' || ext === 'mindmap') return 'mindmap';

  const trimmed = content.trim();
  if (!trimmed) return 'custom';

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as { kind?: string };
      if (parsed?.kind === 'codemap-mindmap') return 'mindmap';
      return 'json';
    } catch {
      /* fallthrough */
    }
  }
  if (trimmed.startsWith('<%') || /runat\s*=\s*["']server["']/i.test(trimmed)) return 'aspx';
  if (/^<!DOCTYPE\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)) return 'html';
  if (/^<\?xml/i.test(trimmed)) return 'xml';
  // CSS before generic markup: property: value; blocks
  if (
    /(?:^|\n)\s*(?:@media|@keyframes|@import|@font-face|[.#]?[\w-]+\s*(?:,\s*[.#]?[\w-]+\s*)*\{)/.test(trimmed) &&
    /[\w-]+\s*:\s*[^;{]+;/.test(trimmed) &&
    !trimmed.includes('<')
  ) {
    return 'css';
  }
  if (trimmed.startsWith('<') && trimmed.includes('>')) {
    // Prefer HTML when common tags present
    if (/<\/?(?:div|span|p|body|head|script|style|a|img|table|ul|li|form|input)\b/i.test(trimmed)) {
      return 'html';
    }
    return 'xml';
  }
  if (trimmed.startsWith('---') || /^\w+:\s/m.test(trimmed)) return 'yaml';
  if (/^(graph|flowchart|sequenceDiagram|classDiagram|erDiagram)/m.test(trimmed)) return 'mermaid';

  if (
    /\b(?:public|private|protected)\s+(?:static\s+|final\s+|abstract\s+)*(?:class|interface|enum)\s+\w+/.test(
      trimmed,
    ) ||
    /\bpackage\s+[\w.]+;/.test(trimmed) ||
    /\bimport\s+[\w.*]+;/.test(trimmed)
  ) {
    return 'java';
  }
  if (/\bdef\s+\w+\s*\(|\bclass\s+\w+\s*[:\(]/.test(trimmed)) return 'py';
  if (
    /\b(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b|\bconst\s+\w+\s*=\s*(?:async\s*)?\(|\bimport\s+.+from\s+['"]/.test(
      trimmed,
    )
  ) {
    return 'js';
  }
  if (/\b(?:public|private|protected|internal)\s+(?:static\s+|partial\s+)*class\s+\w+/.test(trimmed)) {
    return 'cs';
  }
  if (/function\s|class\s|def\s|async\s|public\s|import\s|export\s/.test(trimmed)) {
    return 'code';
  }
  if (trimmed.includes(',') && trimmed.includes('\n') && !trimmed.includes('{')) return 'csv';
  return 'custom';
}

export function codeToDiagramData(content: string, filePath: string, precomputed?: FileAnalysis): unknown {
  const analysis = precomputed || parseCode(content, filePath);
  const fileName = filePath.split(/[\\/]/).pop() || filePath;
  const classes: Record<string, unknown> = {};
  const functions: Record<string, unknown> = {};
  const imports: string[] = [];

  for (const fn of analysis.functions) {
    const node = {
      type: fn.type,
      line: fn.line,
      calls: fn.calls,
      comment: fn.comment || undefined,
    };
    if (fn.type === 'class') classes[fn.name] = node;
    else if (fn.type === 'import') imports.push(fn.name);
    else functions[fn.name] = node;
  }

  for (const imp of analysis.imports) {
    imports.push(imp.source);
  }

  return {
    file: fileName,
    language: analysis.language,
    classes,
    functions,
    imports: [...new Set(imports)],
    stats: {
      functions: analysis.functions.filter((f) => f.type !== 'class' && f.type !== 'import').length,
      classes: analysis.functions.filter((f) => f.type === 'class').length,
      imports: analysis.imports.length,
    },
  };
}

function xmlToObject(content: string): unknown {
  const parser = new DOMParser();
  const doc = parser.parseFromString(content, 'application/xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error(parseError.textContent || 'XML parse error');
  }

  const convert = (el: Element): unknown => {
    const children = Array.from(el.children);
    const attrs: Record<string, string> = {};
    for (const attr of Array.from(el.attributes)) {
      attrs[attr.name] = attr.value;
    }

    if (children.length === 0) {
      const text = el.textContent?.trim() || '';
      if (Object.keys(attrs).length === 0) return text;
      return { ...attrs, ...(text ? { _text: text } : {}) };
    }

    const result: Record<string, unknown> = { ...attrs };
    const grouped: Record<string, unknown[]> = {};
    for (const child of children) {
      const name = child.tagName;
      if (!grouped[name]) grouped[name] = [];
      grouped[name].push(convert(child));
    }
    for (const [name, items] of Object.entries(grouped)) {
      result[name] = items.length === 1 ? items[0] : items;
    }
    return result;
  };

  return { [doc.documentElement.tagName]: convert(doc.documentElement) };
}

function htmlToOutline(content: string): unknown {
  const tags: { tag: string; line: number }[] = [];
  const re = /<\/?([A-Za-z][\w:-]*)\b[^>]*>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    if (m[0].startsWith('</')) continue;
    tags.push({ tag: m[1].toLowerCase(), line: content.slice(0, m.index).split(/\n/).length });
  }
  return {
    type: 'HtmlDocument',
    tags: tags.slice(0, 200),
    stats: { openTags: tags.length },
  };
}

function cssToOutline(content: string): unknown {
  const rules: { selector: string; line: number }[] = [];
  const re = /([^{}@/]+)\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const sel = m[1].trim().replace(/\s+/g, ' ');
    if (!sel || sel.startsWith('/*')) continue;
    rules.push({ selector: sel.slice(0, 80), line: content.slice(0, m.index).split(/\n/).length });
  }
  return {
    type: 'CssStylesheet',
    rules: rules.slice(0, 200),
    stats: { rules: rules.length },
  };
}

export async function parseData(
  content: string,
  format: DataFormat,
  filePath = '',
): Promise<unknown> {
  try {
    switch (format) {
      case 'json':
        return JSON.parse(content);
      case 'yaml':
        return yamlLoad(content);
      case 'xml':
        return xmlToObject(content);
      case 'html':
        return htmlToOutline(content);
      case 'css':
        return cssToOutline(content);
      case 'csv': {
        const result = Papa.parse(content, { header: true, skipEmptyLines: true });
        return result.data;
      }
      case 'code':
      case 'js':
      case 'ts':
      case 'py':
      case 'cs':
      case 'vb':
      case 'java':
      case 'aspx':
      case 'shell':
        return codeToDiagramData(content, filePath);
      case 'mermaid':
        return { type: 'MermaidDiagram', content, isMermaid: true };
      case 'mindmap':
        try {
          return JSON.parse(content);
        } catch {
          return { type: 'MindMap', content };
        }
      default:
        try {
          return JSON.parse(content);
        } catch {
          return {
            type: 'CustomText',
            lines: content.split('\n').length,
            preview: content.slice(0, 500),
          };
        }
    }
  } catch (err) {
    return {
      error: true,
      message: `Failed to parse ${format}: ${err}`,
      raw: content.slice(0, 200),
    };
  }
}
