export type CodeBlockType =
  | 'function'
  | 'method'
  | 'class'
  | 'arrow'
  | 'if'
  | 'else'
  | 'for'
  | 'while'
  | 'try'
  | 'catch'
  | 'variable'
  | 'file'
  | 'comment'
  | 'code';

export interface CodeBlock {
  id: string;
  type: CodeBlockType;
  name: string;
  startLine: number;
  endLine: number;
  signature?: string;
  body?: string;
  children?: CodeBlock[];
  calls?: string[];
  comment?: string;
  language?: string;
  file?: string;
  /** Cross-file: resolved target file path if known */
  externalCall?: boolean;
}

export type ExtractLanguage =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'csharp'
  | 'aspx'
  | 'java'
  | 'html'
  | 'css'
  | 'xml';

export function detectExtractLanguage(filePath: string, formatHint?: string): ExtractLanguage {
  if (formatHint === 'py' || formatHint === 'python') return 'python';
  if (formatHint === 'cs' || formatHint === 'csharp') return 'csharp';
  if (formatHint === 'aspx') return 'aspx';
  if (formatHint === 'java') return 'java';
  if (formatHint === 'html' || formatHint === 'htm') return 'html';
  if (formatHint === 'css') return 'css';
  if (formatHint === 'xml') return 'xml';
  if (formatHint === 'ts' || formatHint === 'tsx' || formatHint === 'typescript') return 'typescript';
  if (formatHint === 'js' || formatHint === 'jsx' || formatHint === 'javascript') return 'javascript';
  const p = filePath.toLowerCase().replace(/^untitled:\/\//i, '');
  if (p.endsWith('.py')) return 'python';
  if (p.endsWith('.aspx') || p.endsWith('.ascx') || p.endsWith('.ashx') || p.endsWith('.master')) return 'aspx';
  if (p.endsWith('.cs')) return 'csharp';
  if (p.endsWith('.java')) return 'java';
  if (p.endsWith('.html') || p.endsWith('.htm')) return 'html';
  if (p.endsWith('.css')) return 'css';
  if (p.endsWith('.xml') || p.endsWith('.config') || p.endsWith('.xsd')) return 'xml';
  if (p.endsWith('.ts') || p.endsWith('.tsx')) return 'typescript';
  if (p.endsWith('.js') || p.endsWith('.jsx') || p.endsWith('.mjs') || p.endsWith('.cjs')) return 'javascript';
  return 'javascript';
}

export function extractCodeStructure(content: string, filePath: string, formatHint?: string): CodeBlock[] {
  const lang = detectExtractLanguage(filePath, formatHint);
  const lines = content.split(/\r?\n/);
  let blocks: CodeBlock[];

  if (lang === 'python') {
    blocks = extractPythonStructure(content, lines, filePath);
  } else if (lang === 'csharp') {
    blocks = extractCSharpStructure(content, lines, filePath);
  } else if (lang === 'java') {
    blocks = extractJavaStructure(content, lines, filePath);
  } else if (lang === 'html') {
    blocks = extractHtmlStructure(content, lines, filePath);
  } else if (lang === 'xml') {
    blocks = extractXmlStructure(content, lines, filePath);
  } else if (lang === 'aspx') {
    blocks = extractAspxStructure(content, lines, filePath);
  } else if (lang === 'css') {
    blocks = extractCssStructure(content, lines, filePath);
  } else {
    blocks = extractJSStructure(content, lines, filePath, lang);
  }

  // Capture orphan comments/code between structural nodes (attach below or new nodes)
  // Markup outlines already form a complete tree ? skip gap merge
  if (lang !== 'html' && lang !== 'css' && lang !== 'xml' && lang !== 'aspx') {
    blocks = fillStructureGaps(blocks, lines, filePath, lang);
  }

  // Always expose a file root with FULL body so detail panel never truncates
  if (!blocks.length) {
    const fileName = filePath.split(/[\\/]/).pop() || filePath;
    return [
      {
        id: `file-${fileName}`,
        type: 'file',
        name: fileName,
        startLine: 1,
        endLine: Math.max(1, lines.length),
        body: content,
        children: [],
        file: filePath,
        language: lang,
      },
    ];
  }

  if (blocks.length === 1 && blocks[0].type === 'file') {
    const root = blocks[0];
    return [{ ...root, body: content, file: root.file || filePath, children: root.children || [] }];
  }

  const fileName = filePath.split(/[\\/]/).pop() || filePath;
  return [
    {
      id: `file-${fileName}`,
      type: 'file',
      name: fileName,
      startLine: 1,
      endLine: lines.length,
      body: content,
      children: blocks,
      file: filePath,
      language: lang,
    },
  ];
}

function lineAt(content: string, index: number): number {
  return content.slice(0, index).split('\n').length;
}

function offsetAtLineStart(content: string, lineNumber: number): number {
  if (lineNumber <= 1) return 0;
  let offset = 0;
  for (let line = 1; line < lineNumber; line++) {
    const nl = content.indexOf('\n', offset);
    if (nl < 0) return content.length;
    offset = nl + 1;
  }
  return offset;
}

function offsetAfterLine(content: string, lineNumber: number): number {
  if (lineNumber <= 0) return 0;
  const start = offsetAtLineStart(content, lineNumber);
  const nl = content.indexOf('\n', start);
  return nl < 0 ? content.length : nl + 1;
}

function findBlockEnd(content: string, startPos: number): number {
  let depth = 1;
  let inStr: string | null = null;
  let escape = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = startPos; i < content.length; i++) {
    const ch = content[i];
    const next = i + 1 < content.length ? content[i + 1] : '';

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inStr) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\' && inStr !== "'") {
        // keep escape for ", `, but C# char literals are short
        escape = true;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return lineAt(content, i);
    }
  }
  return content.split(/\r?\n/).length;
}

/** Find `{` that opens a block after a declaration, skipping strings/comments. */
function findOpeningBrace(content: string, from: number, limit = from + 800): number {
  let inStr: string | null = null;
  let escape = false;
  let inLineComment = false;
  let inBlockComment = false;
  const end = Math.min(content.length, limit);
  for (let i = from; i < end; i++) {
    const ch = content[i];
    const next = i + 1 < content.length ? content[i + 1] : '';
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inStr) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\') {
        escape = true;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '{') return i;
    // End of statement without a block body
    if (ch === ';') return -1;
  }
  return -1;
}

function isWordChar(ch: string | undefined): boolean {
  return !!ch && /[A-Za-z0-9_]/.test(ch);
}

function skipInlineSpace(content: string, from: number): number {
  let i = from;
  while (i < content.length && /\s/.test(content[i])) i++;
  return i;
}

function readBalancedParens(
  content: string,
  openIndex: number,
): { inner: string; closeIndex: number } | null {
  if (content[openIndex] !== '(') return null;
  let depth = 1;
  let inStr: string | null = null;
  let escape = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = openIndex + 1; i < content.length; i++) {
    const ch = content[i];
    const next = i + 1 < content.length ? content[i + 1] : '';
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inStr) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\' && inStr !== "'") {
        escape = true;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) {
        return { inner: content.slice(openIndex + 1, i), closeIndex: i };
      }
    }
  }
  return null;
}

function extractBlockCode(lines: string[], startLine: number, endLine: number): string {
  return lines.slice(Math.max(0, startLine - 1), endLine).join('\n');
}

function extractCalls(code: string): string[] {
  const calls: string[] = [];
  const seen = new Set<string>();
  const skip = new Set([
    'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof',
    'new', 'await', 'async', 'class', 'else', 'try', 'throw', 'console',
    'Math', 'Object', 'Array', 'String', 'Number', 'Boolean', 'JSON', 'Promise',
  ]);
  const regex = /\b([A-Za-z_][\w]*)\s*\(/g;
  let match;
  while ((match = regex.exec(code)) !== null) {
    const name = match[1];
    if (!seen.has(name) && !skip.has(name)) {
      calls.push(name);
      seen.add(name);
    }
  }
  return calls;
}

function extractCommentAbove(lines: string[], startLine: number): string | undefined {
  const comments: string[] = [];
  let i = startLine - 2;
  // Collect contiguous comment block immediately above the declaration
  while (i >= 0) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) {
      // allow a single blank line inside comment blocks, but stop on two blanks
      if (comments.length && i > 0 && !lines[i - 1].trim()) break;
      i--;
      continue;
    }
    // ASPX server comment
    if (line.startsWith('<%--') || line.endsWith('--%>') || line.includes('<%--')) {
      comments.unshift(line.replace(/<%--+|--%>/g, '').trim());
      i--;
      continue;
    }
    // line comments // or /// or #
    if (line.startsWith('//') || line.startsWith('///') || line.startsWith('#')) {
      comments.unshift(line.replace(/^\/\/\/?|^#\s?/, '').trim());
      i--;
      continue;
    }
    // block comment lines
    if (line.startsWith('*') || line.startsWith('/*') || line.startsWith('*/') || line.endsWith('*/')) {
      comments.unshift(line.replace(/^\/\*+|\*+\/$|^\*\s?/, '').trim());
      i--;
      continue;
    }
    // decorative separator made of * or -
    if (/^[*=\-_]{4,}$/.test(line.replace(/^\/\//, ''))) {
      comments.unshift(line.replace(/^\/\//, '').trim());
      i--;
      continue;
    }
    break;
  }
  const text = comments.filter(Boolean).join('\n').trim();
  return text || undefined;
}

/**
 * else/catch that continues an if/try chain must stay siblings.
 * Detected when the branch starts at/after the parent's own end (same line `} else` or next block).
 */
function isChainPeer(parent: CodeBlock, child: CodeBlock): boolean {
  const continues = child.startLine >= parent.endLine;
  if (!continues) return false;
  if (parent.type === 'if' && child.type === 'else') return true;
  if (parent.type === 'else' && child.type === 'else') return true;
  if (parent.type === 'try' && child.type === 'catch') return true;
  if (parent.type === 'catch' && child.type === 'catch') return true;
  return false;
}

/** Nest flat blocks by line-range containment (outer ¨ inner branches). */
function nestBlocksByRange(blocks: CodeBlock[]): CodeBlock[] {
  const sorted = [...blocks].sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine);
  const roots: CodeBlock[] = [];
  const stack: CodeBlock[] = [];

  for (const block of sorted) {
    const node: CodeBlock = { ...block, children: [] };
    while (stack.length) {
      const parent = stack[stack.length - 1];
      const contained =
        parent.startLine <= node.startLine && parent.endLine >= node.endLine;
      if (contained && !isChainPeer(parent, node)) break;
      stack.pop();
    }
    if (stack.length) {
      const parent = stack[stack.length - 1];
      parent.children = parent.children || [];
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push(node);
  }
  return roots;
}

function isSkippableGapLine(raw: string, lang: ExtractLanguage): boolean {
  const line = raw.trim();
  if (!line) return true;
  if (/^[}\])]+;?$/.test(line)) return true;
  if (/^};?$/.test(line) || /^\)\s*;?$/.test(line) || /^\]\s*;?$/.test(line)) return true;
  if (lang === 'python' && (line === 'pass' || line === '...')) return true;
  if (line === 'end' || line === 'End' || line === 'END') return true;
  return false;
}

function isCommentGapLine(raw: string): boolean {
  const line = raw.trim();
  if (!line) return false;
  if (line.startsWith('//') || line.startsWith('///') || line.startsWith('#')) return true;
  if (line.startsWith('/*') || line.startsWith('*') || line.startsWith('*/')) return true;
  if (line.startsWith('<%--') || line.endsWith('--%>') || line.includes('<%--')) return true;
  return false;
}

function stripCommentMarkers(raw: string): string {
  return raw
    .trim()
    .replace(/^\/\/\/?\s?/, '')
    .replace(/^#\s?/, '')
    .replace(/^\/\*+|\*+\/$/g, '')
    .replace(/^\*\s?/, '')
    .replace(/<%--+|--%>/g, '')
    .trim();
}

function mergeComment(existing: string | undefined, extra: string): string | undefined {
  const a = (existing || '').trim();
  const b = extra.trim();
  if (!a) return b || undefined;
  if (!b) return a || undefined;
  if (a.includes(b)) return a;
  return `${a}\n${b}`;
}

function refreshBlockBody(block: CodeBlock, lines: string[]): void {
  block.body = extractBlockCode(lines, block.startLine, block.endLine);
  block.calls = extractCalls(block.body || '');
  block.signature = block.signature || `L${block.startLine}-${block.endLine}`;
}

/**
 * Fill gaps between sibling nodes so no real code/comment lines are dropped mid-file.
 * - Blank / parent-closing braces: skip
 * - Content immediately above a node: merge into that node (extend range + Details comment)
 * - File-header comment-only (starts at line 1): Details only (keep save range clean)
 * - Trailing gap after the last sibling: ignore (no synthetic end node)
 */
function fillChildrenGaps(
  children: CodeBlock[],
  lines: string[],
  rangeStart: number,
  rangeEnd: number,
  _filePath: string,
  lang: ExtractLanguage,
  idPrefix: string,
): CodeBlock[] {
  const sorted = [...children]
    .map((c) => ({
      ...c,
      children: c.children
        ? fillChildrenGaps(
            c.children,
            lines,
            Math.min(c.endLine, c.startLine + 1),
            c.endLine,
            _filePath,
            lang,
            c.id || idPrefix,
          )
        : c.children,
    }))
    .sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);

  if (rangeEnd < rangeStart) return sorted;

  const gaps: { from: number; to: number; nextIdx: number }[] = [];
  let cursor = rangeStart;
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    if (cursor <= c.startLine - 1) {
      gaps.push({ from: cursor, to: c.startLine - 1, nextIdx: i });
    }
    cursor = Math.max(cursor, c.endLine + 1);
  }
  // Do not invent a trailing synthetic node after the last sibling

  for (const gap of gaps) {
    if (gap.from > gap.to) continue;

    let from = gap.from;
    let to = gap.to;
    while (from <= to && isSkippableGapLine(lines[from - 1] || '', lang)) from++;
    while (to >= from && isSkippableGapLine(lines[to - 1] || '', lang)) to--;
    if (from > to) continue;

    const commentLines: string[] = [];
    let hasCode = false;
    for (let ln = from; ln <= to; ln++) {
      const raw = lines[ln - 1] || '';
      if (isSkippableGapLine(raw, lang)) continue;
      if (isCommentGapLine(raw)) {
        const text = stripCommentMarkers(raw);
        if (text) commentLines.push(text);
      } else {
        hasCode = true;
      }
    }

    const next = sorted[gap.nextIdx];
    if (!next) continue;

    // Merge into the node immediately below (comment and/or code/decls/helpers)
    const fileHeaderCommentOnly = !hasCode && from === 1 && rangeStart === 1;
    if (commentLines.length) {
      next.comment = mergeComment(next.comment, commentLines.join('\n'));
    }
    if (!fileHeaderCommentOnly && from < next.startLine) {
      next.startLine = from;
      refreshBlockBody(next, lines);
    }
  }

  return sorted;
}

function fillStructureGaps(
  blocks: CodeBlock[],
  lines: string[],
  filePath: string,
  lang: ExtractLanguage,
): CodeBlock[] {
  if (!blocks.length) return blocks;

  // Language extractors may already return a file root
  if (blocks.length === 1 && blocks[0].type === 'file') {
    const root = blocks[0];
    const kids = fillChildrenGaps(
      root.children || [],
      lines,
      1,
      lines.length,
      filePath,
      lang,
      root.id,
    );
    return [{ ...root, children: kids, endLine: Math.max(root.endLine, lines.length) }];
  }

  return fillChildrenGaps(blocks, lines, 1, lines.length, filePath, lang, 'root');
}

/**
 * if/else and try/catch stay as siblings ? do NOT expand if/try body to swallow else/catch.
 * (Previously endLine was widened so Details showed else inside the if node.)
 */
function expandControlFlowChains(blocks: CodeBlock[], lines: string[]): CodeBlock[] {
  const sorted = [...blocks].sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
  for (const block of sorted) {
    if (block.children?.length) {
      block.children = expandControlFlowChains(block.children, lines);
    }
  }
  return sorted;
}

function extractControlFlow(
  content: string,
  lines: string[],
  parentStart: number,
  parentEnd: number,
  parentId: string,
): CodeBlock[] {
  const children: CodeBlock[] = [];
  const absOffset = offsetAtLineStart(content, parentStart);
  const absEnd = offsetAfterLine(content, parentEnd);
  let inStr: string | null = null;
  let escape = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = absOffset; i < absEnd; i++) {
    const ch = content[i];
    const next = i + 1 < content.length ? content[i + 1] : '';
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inStr) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\' && inStr !== "'") {
        escape = true;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (isWordChar(content[i - 1])) continue;

    let type: CodeBlockType | null = null;
    let label = '';
    let braceSearchFrom = i;

    const readKeywordCond = (keyword: string, outType: CodeBlockType, labelPrefix?: string) => {
      if (!content.startsWith(keyword, i) || isWordChar(content[i + keyword.length])) return false;
      const cursor = skipInlineSpace(content, i + keyword.length);
      const paren = content[cursor];
      if (paren !== '(') return false;
      const cond = readBalancedParens(content, cursor);
      if (!cond) return false;
      type = outType;
      label = `${labelPrefix || keyword} (${cond.inner})`;
      braceSearchFrom = cond.closeIndex + 1;
      return true;
    };

    if (content.startsWith('else', i) && !isWordChar(content[i + 4])) {
      const afterElse = skipInlineSpace(content, i + 4);
      if (content.startsWith('if', afterElse) && !isWordChar(content[afterElse + 2])) {
        const cursor = skipInlineSpace(content, afterElse + 2);
        const cond = content[cursor] === '(' ? readBalancedParens(content, cursor) : null;
        if (!cond) continue;
        type = 'else';
        label = `else if (${cond.inner})`;
        braceSearchFrom = cond.closeIndex + 1;
      } else {
        type = 'else';
        label = 'else';
        braceSearchFrom = afterElse;
      }
    } else if (readKeywordCond('foreach', 'for', 'foreach')) {
      // handled by helper
    } else if (readKeywordCond('if', 'if')) {
      // handled by helper
    } else if (readKeywordCond('for', 'for')) {
      // handled by helper
    } else if (readKeywordCond('while', 'while')) {
      // handled by helper
    } else if (readKeywordCond('catch', 'catch')) {
      // handled by helper
    } else if (content.startsWith('try', i) && !isWordChar(content[i + 3])) {
      type = 'try';
      label = 'try';
      braceSearchFrom = skipInlineSpace(content, i + 3);
    }

    if (!type) continue;

    const startLine = lineAt(content, i);
    if (startLine < parentStart || startLine >= parentEnd) continue;

    const bracePos = findOpeningBrace(content, braceSearchFrom);
    if (bracePos < 0) continue;
    const endLine = findBlockEnd(content, bracePos + 1);
    if (endLine > parentEnd) continue;

    const body = extractBlockCode(lines, startLine, endLine);
    children.push({
      id: `${parentId}-${type}-${startLine}`,
      type,
      name: label,
      startLine,
      endLine,
      body,
      children: [],
      calls: extractCalls(body),
      signature: `L${startLine}-${endLine}`,
    });

    if (bracePos > i) {
      i = bracePos - 1;
    }
  }

  children.sort((a, b) => a.startLine - b.startLine);
  const seen = new Set<string>();
  const unique = children.filter((c) => {
    const key = `${c.type}-${c.startLine}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const nested = expandControlFlowChains(nestBlocksByRange(unique), lines);
  sanitizeChainBodies(nested);
  return nested;
}

/**
 * Split shared "} else" / "} catch" lines so each peer node body is exclusive.
 * if body keeps only through `}`; else/catch body starts at else/catch (no leading `}`).
 */
function sanitizeChainBodies(blocks: CodeBlock[]): void {
  for (const b of blocks) {
    if (b.body) {
      const bodyLines = b.body.split('\n');
      const last = bodyLines[bodyLines.length - 1] || '';
      const trail = last.match(/^(\s*\})(\s+)(?:else|catch)\b[\s\S]*$/);
      if (trail && (b.type === 'if' || b.type === 'else' || b.type === 'try' || b.type === 'catch')) {
        bodyLines[bodyLines.length - 1] = trail[1];
      }
      if (b.type === 'else' || b.type === 'catch') {
        const first = bodyLines[0] || '';
        const lead = first.match(/^(\s*)\}\s*((?:else|catch)\b[\s\S]*)$/);
        if (lead) bodyLines[0] = `${lead[1]}${lead[2]}`;
      }
      b.body = bodyLines.join('\n');
    }
    if (b.children?.length) sanitizeChainBodies(b.children);
  }
}

function extractJSStructure(
  content: string,
  lines: string[],
  filePath: string,
  lang: ExtractLanguage,
): CodeBlock[] {
  const blocks: CodeBlock[] = [];
  const fileName = filePath.split(/[\\/]/).pop() || filePath;

  // class
  const classRe = /(?:export\s+)?(?:abstract\s+)?class\s+(\w+)/g;
  let match;
  while ((match = classRe.exec(content)) !== null) {
    const name = match[1];
    const startLine = lineAt(content, match.index);
    const bracePos = findOpeningBrace(content, match.index + match[0].length);
    if (bracePos < 0) continue;
    const endLine = findBlockEnd(content, bracePos + 1);
    const body = extractBlockCode(lines, startLine, endLine);
    const id = `class-${name}-${startLine}`;

    // methods inside class
    const methodRe =
      /(?:public|private|protected|static|async|readonly|override|\s)+(\w+)\s*\(([^)]*)\)\s*(?::\s*[^{]+)?\s*\{/g;
    const methods: CodeBlock[] = [];
    let m;
    const regionOffset = offsetAtLineStart(content, startLine + 1);
    const regionEnd = offsetAtLineStart(content, endLine);
    const region = content.slice(regionOffset, regionEnd);
    methodRe.lastIndex = 0;
    while ((m = methodRe.exec(region)) !== null) {
      if (['if', 'for', 'while', 'switch', 'catch', 'constructor'].includes(m[1]) && m[1] !== 'constructor') {
        if (m[1] !== 'constructor') continue;
      }
      const skip = ['if', 'for', 'while', 'switch', 'catch'];
      if (skip.includes(m[1])) continue;
      const abs = regionOffset + m.index;
      const mStart = lineAt(content, abs);
      const mBrace = findOpeningBrace(content, abs + m[0].length - 1);
      if (mBrace < 0) continue;
      const mEnd = findBlockEnd(content, mBrace + 1);
      const mid = `method-${name}.${m[1]}-${mStart}`;
      const mBody = extractBlockCode(lines, mStart, mEnd);
      methods.push({
        id: mid,
        type: 'method',
        name: `${name}.${m[1]}`,
        startLine: mStart,
        endLine: mEnd,
        signature: `${m[1]}(${m[2]})`,
        body: mBody,
        children: extractControlFlow(content, lines, mStart, mEnd, mid),
        calls: extractCalls(mBody),
        comment: extractCommentAbove(lines, mStart),
        language: lang,
        file: filePath,
      });
    }

    blocks.push({
      id,
      type: 'class',
      name,
      startLine,
      endLine,
      signature: `class ${name}`,
      body,
      children: methods.length ? methods : extractControlFlow(content, lines, startLine, endLine, id),
      calls: extractCalls(body),
      comment: extractCommentAbove(lines, startLine),
      language: lang,
      file: filePath,
    });
  }

  // function declarations
  const fnRe = /(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(([^)]*)\)/g;
  while ((match = fnRe.exec(content)) !== null) {
    const name = match[1];
    const startLine = lineAt(content, match.index);
    // skip if inside a class we already captured (rough)
    if (blocks.some((b) => b.type === 'class' && startLine > b.startLine && startLine < b.endLine)) continue;
    const bracePos = findOpeningBrace(content, match.index + match[0].length);
    if (bracePos < 0) continue;
    const endLine = findBlockEnd(content, bracePos + 1);
    const id = `func-${name}-${startLine}`;
    const body = extractBlockCode(lines, startLine, endLine);
    blocks.push({
      id,
      type: 'function',
      name,
      startLine,
      endLine,
      signature: `${name}(${match[2]})`,
      body,
      children: extractControlFlow(content, lines, startLine, endLine, id),
      calls: extractCalls(body),
      comment: extractCommentAbove(lines, startLine),
      language: lang,
      file: filePath,
    });
  }

  // arrow / const fn =
  const arrowRe =
    /(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w]+)\s*(?::\s*[^=]+)?\s*=>/g;
  while ((match = arrowRe.exec(content)) !== null) {
    const name = match[1];
    const startLine = lineAt(content, match.index);
    if (blocks.some((b) => startLine >= b.startLine && startLine <= b.endLine)) continue;
    let endLine = startLine;
    const after = match.index + match[0].length;
    const next = content.slice(after).trimStart();
    if (next.startsWith('{')) {
      const bracePos = findOpeningBrace(content, after);
      endLine = findBlockEnd(content, bracePos + 1);
    } else {
      // single-expression arrow - take until semicolon or newline
      const semi = content.indexOf(';', after);
      const nl = content.indexOf('\n', after);
      const endPos = semi >= 0 ? semi : nl >= 0 ? nl : content.length;
      endLine = lineAt(content, endPos);
    }
    const id = `arrow-${name}-${startLine}`;
    const body = extractBlockCode(lines, startLine, endLine);
    blocks.push({
      id,
      type: 'arrow',
      name,
      startLine,
      endLine,
      signature: `${name} = (...) =>`,
      body,
      children: extractControlFlow(content, lines, startLine, endLine, id),
      calls: extractCalls(body),
      comment: extractCommentAbove(lines, startLine),
      language: lang,
      file: filePath,
    });
  }

  // Wrap under file root for fishbone
  if (blocks.length === 0) return [];
  return [
    {
      id: `file-${fileName}`,
      type: 'file',
      name: fileName,
      startLine: 1,
      endLine: lines.length,
      body: content.slice(0, 200),
      children: blocks,
      file: filePath,
      language: lang,
    },
  ];
}

function extractPythonStructure(content: string, lines: string[], filePath: string): CodeBlock[] {
  const blocks: CodeBlock[] = [];
  const fileName = filePath.split(/[\\/]/).pop() || filePath;

  const getIndent = (line: string) => line.match(/^\s*/)?.[0].length ?? 0;

  function extractPythonControlFlow(
    allLines: string[],
    startLine: number,
    endLine: number,
    parentId: string,
  ): CodeBlock[] {
    const found: CodeBlock[] = [];
    for (let i = startLine; i < endLine; i++) {
      const line = allLines[i];
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const indent = getIndent(line);
      let type: CodeBlockType | null = null;
      let name = '';
      if (/^if\s+/.test(trimmed) && trimmed.endsWith(':')) {
        type = 'if';
        name = trimmed;
      } else if (/^elif\s+/.test(trimmed) && trimmed.endsWith(':')) {
        type = 'else';
        name = trimmed;
      } else if (trimmed === 'else:' || trimmed.startsWith('else:')) {
        type = 'else';
        name = 'else';
      } else if (/^for\s+/.test(trimmed) && trimmed.endsWith(':')) {
        type = 'for';
        name = trimmed;
      } else if (/^while\s+/.test(trimmed) && trimmed.endsWith(':')) {
        type = 'while';
        name = trimmed;
      } else if (trimmed.startsWith('try:')) {
        type = 'try';
        name = 'try';
      } else if (/^except\b/.test(trimmed)) {
        type = 'catch';
        name = trimmed;
      }
      if (!type) continue;
      let end = i + 1;
      while (end < endLine) {
        if (allLines[end].trim() === '') {
          end++;
          continue;
        }
        if (getIndent(allLines[end]) <= indent && allLines[end].trim() !== '') break;
        end++;
      }
      const s = i + 1;
      found.push({
        id: `${parentId}-${type}-${s}`,
        type,
        name,
        startLine: s,
        endLine: end,
        body: extractBlockCode(allLines, s, end),
        children: [],
        signature: `L${s}-${end}`,
      });
    }
    return nestBlocksByRange(found);
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const classM = line.match(/^(\s*)class\s+(\w+)/);
    const defM = line.match(/^(\s*)(?:async\s+)?def\s+(\w+)\s*\(([^)]*)\)/);

    if (classM) {
      const indent = classM[1].length;
      let end = i + 1;
      while (end < lines.length) {
        if (lines[end].trim() === '') {
          end++;
          continue;
        }
        if (getIndent(lines[end]) <= indent && lines[end].trim() !== '') break;
        end++;
      }
      const startLine = i + 1;
      const endLine = end;
      const methods: CodeBlock[] = [];
      for (let j = i + 1; j < end; j++) {
        const mm = lines[j].match(/^(\s*)(?:async\s+)?def\s+(\w+)\s*\(([^)]*)\)/);
        if (!mm) continue;
        const mIndent = mm[1].length;
        let mEnd = j + 1;
        while (mEnd < end) {
          if (lines[mEnd].trim() === '') {
            mEnd++;
            continue;
          }
          if (getIndent(lines[mEnd]) <= mIndent && lines[mEnd].trim() !== '') break;
          mEnd++;
        }
        const mid = `method-${classM[2]}.${mm[2]}-${j + 1}`;
        const mBody = extractBlockCode(lines, j + 1, mEnd);
        methods.push({
          id: mid,
          type: 'method',
          name: `${classM[2]}.${mm[2]}`,
          startLine: j + 1,
          endLine: mEnd,
          signature: `def ${mm[2]}(${mm[3]})`,
          body: mBody,
          calls: extractCalls(mBody),
          children: extractPythonControlFlow(lines, j + 1, mEnd, mid),
          file: filePath,
          language: 'python',
        });
      }
      blocks.push({
        id: `class-${classM[2]}-${startLine}`,
        type: 'class',
        name: classM[2],
        startLine,
        endLine,
        signature: `class ${classM[2]}`,
        body: extractBlockCode(lines, startLine, endLine),
        children: methods,
        file: filePath,
        language: 'python',
        comment: extractCommentAbove(lines, startLine),
      });
    } else if (defM && defM[1].length === 0) {
      const indent = 0;
      let end = i + 1;
      while (end < lines.length) {
        if (lines[end].trim() === '') {
          end++;
          continue;
        }
        if (getIndent(lines[end]) <= indent && lines[end].trim() !== '') break;
        end++;
      }
      const startLine = i + 1;
      const body = extractBlockCode(lines, startLine, end);
      const id = `func-${defM[2]}-${startLine}`;
      blocks.push({
        id,
        type: 'function',
        name: defM[2],
        startLine,
        endLine: end,
        signature: `def ${defM[2]}(${defM[3]})`,
        body,
        calls: extractCalls(body),
        children: extractPythonControlFlow(lines, startLine, end, id),
        file: filePath,
        language: 'python',
        comment: extractCommentAbove(lines, startLine),
      });
    }
  }

  if (!blocks.length) return [];
  return [
    {
      id: `file-${fileName}`,
      type: 'file',
      name: fileName,
      startLine: 1,
      endLine: lines.length,
      children: blocks,
      file: filePath,
      language: 'python',
    },
  ];
}

function extractCSharpStructure(content: string, lines: string[], filePath: string): CodeBlock[] {
  const blocks: CodeBlock[] = [];
  const fileName = filePath.split(/[\\/]/).pop() || filePath;

  const classRe = /(?:public|internal|private|protected)?\s*(?:static\s+|abstract\s+|sealed\s+|partial\s+)*class\s+(\w+)/g;
  let match;
  while ((match = classRe.exec(content)) !== null) {
    const name = match[1];
    const startLine = lineAt(content, match.index);
    const bracePos = findOpeningBrace(content, match.index + match[0].length);
    if (bracePos < 0) continue;
    const endLine = findBlockEnd(content, bracePos + 1);
    const id = `class-${name}-${startLine}`;
    const body = extractBlockCode(lines, startLine, endLine);

    const methodRe =
      /(?:(?:public|private|protected|internal)\s+)?(?:static\s+|async\s+|virtual\s+|override\s+|new\s+)*[\w<>\[\]]+\s+(\w+)\s*\(([^)]*)\)\s*(?:where\s+[^{]+)?\{/g;
    const methods: CodeBlock[] = [];
    const regionStart = offsetAtLineStart(content, startLine);
    const regionEnd = offsetAfterLine(content, endLine);
    const region = content.slice(regionStart, regionEnd);
    let m;
    methodRe.lastIndex = 0;
    while ((m = methodRe.exec(region)) !== null) {
      if (m[1] === name) continue; // ctor handled separately
      const absIndex = regionStart + m.index;
      const mStart = lineAt(content, absIndex);
      if (mStart <= startLine || mStart >= endLine) continue;
      const mBrace = findOpeningBrace(content, absIndex + m[0].length);
      if (mBrace < 0 || mBrace > regionEnd) continue;
      const mEnd = findBlockEnd(content, mBrace + 1);
      const mid = `method-${name}.${m[1]}-${mStart}`;
      const mBody = extractBlockCode(lines, mStart, mEnd);
      methods.push({
        id: mid,
        type: 'method',
        name: `${name}.${m[1]}`,
        startLine: mStart,
        endLine: mEnd,
        signature: `${m[1]}(${m[2]})`,
        body: mBody,
        children: extractControlFlow(content, lines, mStart, mEnd, mid),
        calls: extractCalls(mBody),
        file: filePath,
        language: 'csharp',
        comment: extractCommentAbove(lines, mStart),
      });
    }

    blocks.push({
      id,
      type: 'class',
      name,
      startLine,
      endLine,
      signature: `class ${name}`,
      body,
      children: methods,
      calls: extractCalls(body),
      file: filePath,
      language: 'csharp',
      comment: extractCommentAbove(lines, startLine),
    });
  }

  // Standalone methods / aspx handlers outside class (aspx inline C#)
  // Matches: string foo(...), void Bar(...), public int Baz(...) {
  const skipNames = new Set([
    'if', 'for', 'while', 'switch', 'catch', 'using', 'lock', 'fixed', 'foreach',
    'get', 'set', 'add', 'remove', 'where', 'select', 'from', 'join',
  ]);
  const handlerRe =
    /(?:^|[\r\n])\s*(?:public|private|protected|internal)?\s*(?:static\s+|virtual\s+|override\s+|async\s+|new\s+)*(?:void|string|int|bool|long|double|float|decimal|object|byte|char|[\w\.<>\[\]]+)\s+(\w+)\s*\(([^)]*)\)\s*\{/g;
  while ((match = handlerRe.exec(content)) !== null) {
    const name = match[1];
    if (skipNames.has(name)) continue;
    if (!/^[A-Za-z_]/.test(name)) continue;
    const startLine = lineAt(content, match.index);
    if (blocks.some((b) => startLine > b.startLine && startLine < b.endLine)) continue;
    // already captured as class method
    if (blocks.some((b) => b.children?.some((c) => c.startLine === startLine))) continue;
    const bracePos = findOpeningBrace(content, match.index + match[0].length - 1);
    if (bracePos < 0) continue;
    const endLine = findBlockEnd(content, bracePos + 1);
    if (endLine - startLine > 5000) continue; // skip pathological only
    const id = `func-${name}-${startLine}`;
    if (blocks.some((b) => b.id === id)) continue;
    const body = extractBlockCode(lines, startLine, endLine);
    blocks.push({
      id,
      type: 'function',
      name,
      startLine,
      endLine,
      signature: `${name}(${match[2]})`,
      body,
      children: extractControlFlow(content, lines, startLine, endLine, id),
      calls: extractCalls(body),
      file: filePath,
      language: 'csharp',
      comment: extractCommentAbove(lines, startLine),
    });
  }

  if (!blocks.length) return [];
  return [
    {
      id: `file-${fileName}`,
      type: 'file',
      name: fileName,
      startLine: 1,
      endLine: lines.length,
      children: blocks,
      file: filePath,
      language: 'csharp',
      body: content,
    },
  ];
}

/** Java: classes / methods (brace language, similar to C#). */
function extractJavaStructure(content: string, lines: string[], filePath: string): CodeBlock[] {
  const blocks: CodeBlock[] = [];
  const fileName = filePath.split(/[\\/]/).pop() || filePath;

  const classRe =
    /(?:public|protected|private)?\s*(?:static\s+|final\s+|abstract\s+|sealed\s+)*(?:class|interface|enum)\s+(\w+)/g;
  let match: RegExpExecArray | null;
  while ((match = classRe.exec(content)) !== null) {
    const name = match[1];
    const startLine = lineAt(content, match.index);
    const bracePos = findOpeningBrace(content, match.index + match[0].length);
    if (bracePos < 0) continue;
    const endLine = findBlockEnd(content, bracePos + 1);
    const id = `class-${name}-${startLine}`;
    const body = extractBlockCode(lines, startLine, endLine);

    const methodRe =
      /(?:(?:public|private|protected)\s+)?(?:static\s+|final\s+|synchronized\s+|abstract\s+|native\s+)*(?:[\w.<>\[\]]+\s+)+(\w+)\s*\(([^)]*)\)\s*(?:throws\s+[^{]+)?\{/g;
    const methods: CodeBlock[] = [];
    const regionStart = offsetAtLineStart(content, startLine);
    const regionEnd = offsetAfterLine(content, endLine);
    const region = content.slice(regionStart, regionEnd);
    let m: RegExpExecArray | null;
    methodRe.lastIndex = 0;
    while ((m = methodRe.exec(region)) !== null) {
      if (m[1] === name) continue;
      const absIndex = regionStart + m.index;
      const mStart = lineAt(content, absIndex);
      if (mStart <= startLine || mStart >= endLine) continue;
      const mBrace = findOpeningBrace(content, absIndex + m[0].length);
      if (mBrace < 0 || mBrace > regionEnd) continue;
      const mEnd = findBlockEnd(content, mBrace + 1);
      const mid = `method-${name}.${m[1]}-${mStart}`;
      const mBody = extractBlockCode(lines, mStart, mEnd);
      methods.push({
        id: mid,
        type: 'method',
        name: `${name}.${m[1]}`,
        startLine: mStart,
        endLine: mEnd,
        signature: `${m[1]}(${m[2]})`,
        body: mBody,
        children: extractControlFlow(content, lines, mStart, mEnd, mid),
        calls: extractCalls(mBody),
        file: filePath,
        language: 'java',
        comment: extractCommentAbove(lines, mStart),
      });
    }

    blocks.push({
      id,
      type: 'class',
      name,
      startLine,
      endLine,
      signature: `class ${name}`,
      body,
      children: methods,
      calls: extractCalls(body),
      file: filePath,
      language: 'java',
      comment: extractCommentAbove(lines, startLine),
    });
  }

  if (!blocks.length) return [];
  return [
    {
      id: `file-${fileName}`,
      type: 'file',
      name: fileName,
      startLine: 1,
      endLine: lines.length,
      children: blocks,
      file: filePath,
      language: 'java',
      body: content,
    },
  ];
}

const HTML_VOID = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const MARKUP_MAX_NODES = 5000;

type MarkupMode = 'html' | 'xml' | 'aspx';

/**
 * DOM-element outline (vscode-xml / HTML outline style):
 * - Real startLine/endLine from source offsets
 * - body = exact source slice for the element
 * - Elements only (attrs stay in opening tag / body), like LemMinX default symbols
 */
function extractMarkupStructure(
  content: string,
  lines: string[],
  filePath: string,
  mode: MarkupMode,
): CodeBlock[] {
  const fileName = filePath.split(/[\\/]/).pop() || filePath;
  const language = mode === 'aspx' ? 'aspx' : mode;
  type Frame = {
    tag: string;
    displayTag: string;
    startLine: number;
    children: CodeBlock[];
    id: string;
    matchInsensitive: boolean;
  };
  const rootChildren: CodeBlock[] = [];
  const stack: Frame[] = [];
  let nodeCount = 0;

  // Comments / PI / CDATA / ASPX blocks / tags
  const re =
    mode === 'aspx'
      ? /<!--[\s\S]*?-->|<%[\s\S]*?%>|<\/?([A-Za-z][\w:.-]*)\b[^>]*>/g
      : mode === 'xml'
        ? /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[\s\S]*?>|<\/?([A-Za-z_][\w:.-]*)\b[^>]*>/g
        : /<!--[\s\S]*?-->|<\/?([A-Za-z][\w:-]*)\b[^>]*>/g;

  const attach = (block: CodeBlock) => {
    if (nodeCount >= MARKUP_MAX_NODES) return;
    nodeCount++;
    if (stack.length) stack[stack.length - 1].children.push(block);
    else rootChildren.push(block);
  };

  const closeFrame = (frame: Frame, endLine: number) => {
    attach({
      id: frame.id,
      type: 'code',
      name: `<${frame.displayTag}>`,
      startLine: frame.startLine,
      endLine,
      signature: `<${frame.displayTag}>`,
      body: extractBlockCode(lines, frame.startLine, endLine),
      children: frame.children,
      file: filePath,
      language,
    });
  };

  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    if (nodeCount >= MARKUP_MAX_NODES) break;
    const raw = m[0];
    if (raw.startsWith('<!--') || raw.startsWith('<?') || raw.startsWith('<![') || raw.startsWith('<!DOCTYPE')) {
      continue;
    }

    // ASPX / classic ASP code islands
    if (raw.startsWith('<%')) {
      const startLine = lineAt(content, m.index);
      const endLine = lineAt(content, m.index + raw.length - 1);
      const isDirective = raw.startsWith('<%@');
      const isExpr = raw.startsWith('<%=') || raw.startsWith('<%#');
      const label = isDirective
        ? raw.replace(/\s+/g, ' ').slice(0, 72)
        : isExpr
          ? raw.replace(/\s+/g, ' ').slice(0, 56)
          : `<% code L${startLine} %>`;
      attach({
        id: `aspx-block-${startLine}-${m.index}`,
        type: isDirective ? 'code' : 'function',
        name: label,
        startLine,
        endLine,
        signature: label,
        body: extractBlockCode(lines, startLine, endLine),
        children: [],
        file: filePath,
        language: isDirective ? 'aspx' : 'csharp',
      });
      continue;
    }

    const displayTag = m[1] || '';
    const tagKey = mode === 'xml' ? displayTag : displayTag.toLowerCase();
    const startLine = lineAt(content, m.index);

    if (raw.startsWith('</')) {
      while (stack.length) {
        const frame = stack.pop()!;
        closeFrame(frame, startLine);
        const same = frame.matchInsensitive
          ? frame.tag === tagKey
          : frame.tag === displayTag;
        if (same) break;
      }
      continue;
    }

    const selfClosing =
      /\/>$/.test(raw) || (mode !== 'xml' && HTML_VOID.has(tagKey.toLowerCase()));
    const id = `tag-${tagKey}-${startLine}-${m.index}`;

    if (selfClosing) {
      const idAttr = raw.match(/\b(?:id|ID|Id)\s*=\s*["']([^"']+)["']/);
      const name = idAttr ? `<${displayTag}#${idAttr[1]}/>` : `<${displayTag}/>`;
      attach({
        id,
        type: 'code',
        name,
        startLine,
        endLine: startLine,
        signature: raw.replace(/\s+/g, ' ').slice(0, 80),
        body: lines[startLine - 1] || raw,
        children: [],
        file: filePath,
        language,
      });
      continue;
    }

    const idAttr = raw.match(/\b(?:id|ID|Id|name|Name)\s*=\s*["']([^"']+)["']/);
    const frameDisplay = idAttr ? `${displayTag}#${idAttr[1]}` : displayTag;
    stack.push({
      tag: tagKey,
      displayTag: frameDisplay,
      startLine,
      children: [],
      id,
      matchInsensitive: mode !== 'xml',
    });
  }

  while (stack.length) {
    const frame = stack.pop()!;
    closeFrame(frame, lines.length);
  }

  return [
    {
      id: `file-${fileName}`,
      type: 'file',
      name: fileName,
      startLine: 1,
      endLine: Math.max(1, lines.length),
      body: content,
      children: rootChildren,
      file: filePath,
      language,
    },
  ];
}

/** HTML / markup: nested element outline. */
function extractHtmlStructure(content: string, lines: string[], filePath: string): CodeBlock[] {
  return extractMarkupStructure(content, lines, filePath, 'html');
}

/** XML: element outline with real line spans (vscode-xml Outline style). */
function extractXmlStructure(content: string, lines: string[], filePath: string): CodeBlock[] {
  return extractMarkupStructure(content, lines, filePath, 'xml');
}

/**
 * ASPX / ASCX: markup tree + C# from script runat=server / inline handlers.
 * Inspired by WebForms tooling: page structure for navigation, code islands for logic.
 */
function extractAspxStructure(content: string, lines: string[], filePath: string): CodeBlock[] {
  const markup = extractMarkupStructure(content, lines, filePath, 'aspx');
  const root = markup[0];
  if (!root) return markup;

  const csharp = extractCSharpStructure(content, lines, filePath);
  const csharpKids = (csharp[0]?.type === 'file' ? csharp[0].children : csharp) || [];
  if (!csharpKids.length) return markup;

  // Ranges of <script runat="server">...</script>
  type Range = { start: number; end: number; node?: CodeBlock };
  const scriptRanges: Range[] = [];
  const scriptOpenRe = /<script\b[^>]*\brunat\s*=\s*["']server["'][^>]*>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = scriptOpenRe.exec(content)) !== null) {
    const openEnd = sm.index + sm[0].length;
    const close = content.toLowerCase().indexOf('</script>', openEnd);
    if (close < 0) continue;
    scriptRanges.push({
      start: lineAt(content, sm.index),
      end: lineAt(content, close + '</script>'.length - 1),
    });
  }

  const findMarkupByRange = (blocks: CodeBlock[] | undefined, start: number, end: number): CodeBlock | undefined => {
    if (!blocks) return undefined;
    for (const b of blocks) {
      if (b.startLine === start && b.endLine === end && /^<script/i.test(b.name)) return b;
      const nested = findMarkupByRange(b.children, start, end);
      if (nested) return nested;
    }
    return undefined;
  };

  for (const r of scriptRanges) {
    r.node = findMarkupByRange(root.children, r.start, r.end);
  }

  const placed = new Set<string>();
  for (const cs of csharpKids) {
    const host = scriptRanges.find((r) => cs.startLine >= r.start && cs.endLine <= r.end);
    if (host?.node) {
      host.node.children = [...(host.node.children || []), cs];
      host.node.language = 'csharp';
      placed.add(cs.id);
    }
  }

  const orphans = csharpKids.filter((c) => !placed.has(c.id));
  if (orphans.length) {
    root.children = [...(root.children || []), ...orphans];
  }

  return markup;
}

/** CSS: rule / at-rule blocks. */
function extractCssStructure(content: string, lines: string[], filePath: string): CodeBlock[] {
  const fileName = filePath.split(/[\\/]/).pop() || filePath;
  const blocks: CodeBlock[] = [];
  const re = /\/\*[\s\S]*?\*\/|([^{}@/][^{]*)\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    if (m[0].startsWith('/*') || !m[1]) continue;
    const selector = m[1].trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!selector) continue;
    const startLine = lineAt(content, m.index);
    const bracePos = m.index + m[0].length - 1;
    if (content[bracePos] !== '{') continue;
    const endLine = findBlockEnd(content, bracePos + 1);
    const id = `rule-${startLine}-${m.index}`;
    const body = extractBlockCode(lines, startLine, endLine);
    blocks.push({
      id,
      type: 'code',
      name: selector,
      startLine,
      endLine,
      signature: selector,
      body,
      children: [],
      file: filePath,
      language: 'css',
      comment: extractCommentAbove(lines, startLine),
    });
  }

  return [
    {
      id: `file-${fileName}`,
      type: 'file',
      name: fileName,
      startLine: 1,
      endLine: Math.max(1, lines.length),
      body: content,
      children: nestBlocksByRange(blocks),
      file: filePath,
      language: 'css',
    },
  ];
}

/** Convert code structure tree into plain object for fishbone OR use directly */
export function codeBlocksToHierarchy(blocks: CodeBlock[]): Record<string, unknown> {
  const convert = (b: CodeBlock): Record<string, unknown> => {
    const node: Record<string, unknown> = {
      __codeBlock: true,
      id: b.id,
      type: b.type,
      name: b.name,
      startLine: b.startLine,
      endLine: b.endLine,
      signature: b.signature,
      body: b.body,
      calls: b.calls,
      comment: b.comment,
      file: b.file,
      language: b.language,
    };
    if (b.children?.length) {
      const kids: Record<string, unknown> = {};
      for (const c of b.children) {
        kids[c.name] = convert(c);
      }
      node.children = kids;
    }
    return node;
  };

  if (blocks.length === 1 && blocks[0].type === 'file') {
    return convert(blocks[0]);
  }
  const root: Record<string, unknown> = { __codeStructure: true };
  for (const b of blocks) root[b.name] = convert(b);
  return root;
}

export function getBlockColor(type: string): string {
  switch (type) {
    case 'function':
    case 'arrow':
      return '#3b82f6';
    case 'method':
      return '#8b5cf6';
    case 'class':
      return '#f59e0b';
    case 'if':
    case 'else':
      return '#f97316';
    case 'for':
    case 'while':
      return '#10b981';
    case 'try':
    case 'catch':
      return '#ef4444';
    case 'file':
      return '#ec4899';
    case 'comment':
      return '#22c55e';
    case 'code':
      return '#64748b';
    default:
      return '#6b7280';
  }
}
