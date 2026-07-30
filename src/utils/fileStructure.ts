import { CodeBlock, extractCodeStructure } from './codeExtractor';
import { generateFishboneDiagram, DiagramNode } from './diagramGenerator';
import { DataFormat, isCodeDataFormat, parseData } from '../parser/formatParser';
import { prettyPrintContent } from './prettyPrint';

function mapType(t: DiagramNode['type']): CodeBlock['type'] {
  if (t === 'function' || t === 'method' || t === 'class' || t === 'file') return t;
  if (t === 'array') return 'variable';
  if (t === 'object') return 'variable';
  return 'variable';
}

function diagramToBlocks(node: DiagramNode, filePath: string, lineHint = 1): CodeBlock {
  const kids = (node.children || []).map((c, i) => diagramToBlocks(c, filePath, lineHint + i + 1));
  let body: string | undefined;
  if (node.value !== undefined && (typeof node.value !== 'object' || node.value === null)) {
    body = String(node.value);
  } else if (node.value && typeof node.value === 'object' && !kids.length) {
    try {
      body = JSON.stringify(node.value, null, 2);
    } catch {
      body = undefined;
    }
  }
  return {
    id: String(node.id).replace(/[^a-zA-Z0-9_.\[\]-]/g, '_'),
    type: mapType(node.type),
    name: node.label || node.id,
    startLine: lineHint,
    endLine: lineHint,
    body,
    children: kids.length ? kids : undefined,
    file: filePath,
  };
}

function wrapRoot(path: string, blocks: CodeBlock[], content: string): CodeBlock {
  const name = path.split(/[\\/]/).pop() || path;
  if (blocks.length === 1 && blocks[0].type === 'file') {
    return { ...blocks[0], body: blocks[0].body || content, file: path };
  }
  return {
    id: `file-${name}`,
    type: 'file',
    name,
    startLine: 1,
    endLine: content.split(/\r?\n/).length,
    body: content,
    file: path,
    children: blocks,
  };
}

/** Build a fishbone-ready CodeBlock tree for ANY format (code or data). */
export async function buildFileStructure(
  filePath: string,
  content: string,
  format: DataFormat,
): Promise<CodeBlock> {
  const name = filePath.split(/[\\/]/).pop() || filePath;

  if (isCodeDataFormat(format)) {
    try {
      const blocks = extractCodeStructure(content, filePath, format);
      if (blocks.length) return wrapRoot(filePath, blocks, content);
    } catch {
      /* fall through */
    }
    return {
      id: `file-${name}`,
      type: 'file',
      name,
      startLine: 1,
      endLine: content.split(/\r?\n/).length,
      body: content,
      file: filePath,
      children: [],
    };
  }

  try {
    // Pretty-print JSON/YAML first so branches follow readable indent structure
    let dataContent = content;
    const pretty = prettyPrintContent(content, format);
    if (pretty) dataContent = pretty;

    const parsed = await parseData(dataContent, format, filePath);
    if (parsed && typeof parsed === 'object' && !(parsed as { error?: boolean }).error) {
      if ((parsed as { isMermaid?: boolean }).isMermaid) {
        return {
          id: `file-${name}`,
          type: 'file',
          name,
          startLine: 1,
          endLine: dataContent.split(/\r?\n/).length,
          body: dataContent,
          file: filePath,
          children: [
            {
              id: `mermaid-${name}`,
              type: 'variable',
              name: 'Mermaid diagram',
              startLine: 1,
              endLine: dataContent.split(/\r?\n/).length,
              body: dataContent,
              file: filePath,
            },
          ],
        };
      }
      const fish = generateFishboneDiagram(parsed, 6);
      const rootBlock = diagramToBlocks(
        { ...fish, id: `data-root-${name}`, label: name, type: 'file' },
        filePath,
      );
      return {
        ...rootBlock,
        type: 'file',
        name,
        body: dataContent,
        startLine: 1,
        endLine: dataContent.split(/\r?\n/).length,
        file: filePath,
      };
    }
  } catch {
    /* fall through */
  }

  // Plain text / custom: section by non-empty line groups
  const lines = content.split(/\r?\n/);
  const children: CodeBlock[] = [];
  let start = 1;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) {
      if (i >= start) {
        const chunk = lines.slice(start - 1, i).join('\n');
        if (chunk.trim()) {
          children.push({
            id: `sec-${name}-${start}`,
            type: 'variable',
            name: `L${start}-${i}`,
            startLine: start,
            endLine: i,
            body: chunk,
            file: filePath,
          });
        }
      }
      start = i + 2;
    }
  }
  if (start <= lines.length) {
    const chunk = lines.slice(start - 1).join('\n');
    if (chunk.trim()) {
      children.push({
        id: `sec-${name}-${start}`,
        type: 'variable',
        name: `L${start}-${lines.length}`,
        startLine: start,
        endLine: lines.length,
        body: chunk,
        file: filePath,
      });
    }
  }

  return {
    id: `file-${name}`,
    type: 'file',
    name,
    startLine: 1,
    endLine: lines.length,
    body: content,
    file: filePath,
    children: children.slice(0, 80),
  };
}
