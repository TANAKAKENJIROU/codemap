import { load as yamlLoad } from 'js-yaml';
import Papa from 'papaparse';
import { parseCode } from '../parser';

export type DataFormat =
  | 'json'
  | 'yaml'
  | 'xml'
  | 'csv'
  | 'code'
  | 'js'
  | 'ts'
  | 'py'
  | 'cs'
  | 'aspx'
  | 'mermaid'
  | 'custom';

export const FORMAT_OPTIONS: { value: DataFormat; label: string }[] = [
  { value: 'json', label: 'JSON' },
  { value: 'yaml', label: 'YAML' },
  { value: 'xml', label: 'XML' },
  { value: 'csv', label: 'CSV' },
  { value: 'js', label: 'JS' },
  { value: 'ts', label: 'TS' },
  { value: 'py', label: 'PY' },
  { value: 'cs', label: 'C#' },
  { value: 'aspx', label: 'ASPX' },
  { value: 'code', label: 'Code' },
  { value: 'mermaid', label: 'MMD' },
  { value: 'custom', label: 'Text' },
];

export function isCodeDataFormat(fmt: DataFormat): boolean {
  return fmt === 'code' || fmt === 'js' || fmt === 'ts' || fmt === 'py' || fmt === 'cs' || fmt === 'aspx';
}

export interface ParsedData {
  format: DataFormat;
  data: unknown;
  raw: string;
  encoding?: string;
}

export function detectFormat(content: string, filePath = ''): DataFormat {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  if (ext === 'aspx') return 'aspx';
  if (ext === 'cs') return 'cs';
  if (['js', 'jsx', 'mjs', 'cjs'].includes(ext)) return 'js';
  if (['ts', 'tsx'].includes(ext)) return 'ts';
  if (ext === 'py') return 'py';
  if (['json'].includes(ext)) return 'json';
  if (['yml', 'yaml'].includes(ext)) return 'yaml';
  if (['xml', 'html', 'htm'].includes(ext)) return 'xml';
  if (['csv', 'tsv'].includes(ext)) return 'csv';
  if (['mmd', 'mermaid'].includes(ext)) return 'mermaid';

  const trimmed = content.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      /* fallthrough */
    }
  }
  if (trimmed.startsWith('<%') || /runat\s*=\s*["']server["']/i.test(trimmed)) return 'aspx';
  if (trimmed.startsWith('<?xml') || (trimmed.startsWith('<') && trimmed.includes('>'))) return 'xml';
  if (trimmed.startsWith('---') || /^\w+:\s/m.test(trimmed)) return 'yaml';
  if (/^(graph|flowchart|sequenceDiagram|classDiagram|erDiagram)/m.test(trimmed)) return 'mermaid';
  if (/function\s|class\s|def\s|async\s|public\s|import\s|export\s/.test(trimmed)) {
    return 'code';
  }
  if (trimmed.includes(',') && trimmed.includes('\n') && !trimmed.includes('{')) return 'csv';
  return 'custom';
}

function codeToDiagramData(content: string, filePath: string): unknown {
  const analysis = parseCode(content, filePath);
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
      case 'csv': {
        const result = Papa.parse(content, { header: true, skipEmptyLines: true });
        return result.data;
      }
      case 'code':
      case 'js':
      case 'ts':
      case 'py':
      case 'cs':
      case 'aspx':
        return codeToDiagramData(content, filePath);
      case 'mermaid':
        return { type: 'MermaidDiagram', content, isMermaid: true };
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
