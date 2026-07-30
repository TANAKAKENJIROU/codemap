import { ParsedFunction, FileAnalysis, ImportInfo } from '../types';

function getLineNumber(code: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < code.length; i++) {
    if (code[i] === '\n') line++;
  }
  return line;
}

function extractComment(code: string, declarationIndex: number): string | undefined {
  const before = code.substring(0, declarationIndex);
  const lines = before.split('\n');

  const commentLines: string[] = [];

  for (let i = lines.length - 1; i >= 0; i--) {
    const trimmed = lines[i].trim();
    if (trimmed === '') {
      if (commentLines.length > 0) break;
      continue;
    }
    if (trimmed.startsWith('///') || trimmed.startsWith('//')) {
      commentLines.unshift(trimmed);
    } else if (trimmed.endsWith('*/')) {
      // Collect block comment
      commentLines.unshift(trimmed);
      for (let j = i - 1; j >= 0; j--) {
        const bl = lines[j].trim();
        commentLines.unshift(bl);
        if (bl.startsWith('/*')) break;
      }
      break;
    } else {
      break;
    }
  }

  if (commentLines.length === 0) return undefined;
  return commentLines.join('\n');
}

function extractCSharpCalls(body: string): string[] {
  const calls = new Set<string>();
  const patterns = [
    /\bthis\.(\w+)\s*\(/g,
    /\b([A-Z]\w*)\.(\w+)\s*\(/g,
    /\b([a-z_]\w*)\.(\w+)\s*\(/g,
    /\bnew\s+(\w+)\s*\(/g,
    /\b([a-zA-Z_]\w*)\s*\(/g,
  ];

  const builtins = new Set([
    'if', 'for', 'foreach', 'while', 'switch', 'catch', 'return', 'throw',
    'typeof', 'sizeof', 'nameof', 'lock', 'using', 'await', 'yield',
  ]);

  // this.Method()
  let m: RegExpExecArray | null;
  const p0 = patterns[0];
  while ((m = p0.exec(body)) !== null) calls.add(m[1]);

  // ClassName.StaticMethod()
  const p1 = patterns[1];
  while ((m = p1.exec(body)) !== null) calls.add(`${m[1]}.${m[2]}`);

  // variable.Method()
  const p2 = patterns[2];
  while ((m = p2.exec(body)) !== null) calls.add(m[2]);

  // new ClassName()
  const p3 = patterns[3];
  while ((m = p3.exec(body)) !== null) calls.add(`new ${m[1]}`);

  // plain function calls
  const p4 = patterns[4];
  while ((m = p4.exec(body)) !== null) {
    if (!builtins.has(m[1])) calls.add(m[1]);
  }

  return Array.from(calls);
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

export function parseCSharp(code: string, filePath: string): FileAnalysis {
  const functions: ParsedFunction[] = [];
  const imports: ImportInfo[] = [];

  // Using statements
  const usingRe = /^using\s+([^;]+);/gm;
  let m: RegExpExecArray | null;
  while ((m = usingRe.exec(code)) !== null) {
    const source = m[1].trim();
    imports.push({
      source,
      specifiers: [source.split('.').pop() || source],
      line: getLineNumber(code, m.index),
    });
  }

  // Namespace tracking
  const namespaceRe = /namespace\s+([\w.]+)/g;
  while ((m = namespaceRe.exec(code)) !== null) {
    functions.push({
      name: m[1],
      type: 'class',
      line: getLineNumber(code, m.index),
      file: filePath,
      calls: [],
      imports: [],
      codeType: 'csharp',
    });
  }

  // Classes, interfaces, structs, enums
  const classNames: string[] = [];
  const classRe = /(public|private|internal)?\s*(abstract|sealed|static|partial)?\s*(class|interface|struct|enum)\s+(\w+)(?:<[^>]+>)?(?:\s*:\s*([^\{]+))?\s*\{/g;
  while ((m = classRe.exec(code)) !== null) {
    const className = m[4];
    classNames.push(className);
    const bodyStart = m.index + m[0].length - 1;
    const bodyEnd = findMatchingBrace(code, bodyStart);
    const classBody = code.substring(bodyStart + 1, bodyEnd);
    const comment = extractComment(code, m.index);
    const classCalls: string[] = [];

    if (m[5]) {
      m[5].split(',').map(s => s.trim()).filter(Boolean).forEach(base => {
        classCalls.push(base);
      });
    }

    functions.push({
      name: className,
      type: 'class',
      line: getLineNumber(code, m.index),
      file: filePath,
      calls: classCalls,
      imports: [],
      comment,
      codeType: 'csharp',
    });

    // Methods inside class
    const methodRe = /(public|private|protected|internal)?\s*(static)?\s*(async)?\s*(virtual|override|abstract)?\s*(\w+(?:<[^>]+>)?)\s+(\w+)\s*\(([^)]*)\)\s*\{/g;
    let mm: RegExpExecArray | null;
    while ((mm = methodRe.exec(classBody)) !== null) {
      const returnType = mm[5];
      const methodName = mm[6];

      if (['if', 'for', 'foreach', 'while', 'switch', 'catch', 'lock'].includes(methodName)) continue;

      const isConstructor = methodName === className;
      const methodBodyStart = mm.index + mm[0].length - 1;
      const methodBodyEnd = findMatchingBrace(classBody, methodBodyStart);
      const methodBody = classBody.substring(methodBodyStart + 1, methodBodyEnd);
      const methodComment = extractComment(classBody, mm.index);

      functions.push({
        name: isConstructor ? `${className}.constructor` : methodName,
        type: 'method',
        line: getLineNumber(code, bodyStart + 1 + mm.index),
        file: filePath,
        calls: extractCSharpCalls(methodBody),
        imports: [],
        comment: methodComment,
        codeType: 'csharp',
      });
    }

    // Properties
    const propRe = /(public|private|protected|internal)?\s*(static)?\s*(virtual|override)?\s*(\w+(?:<[^>]+>)?)\s+(\w+)\s*\{/g;
    while ((mm = propRe.exec(classBody)) !== null) {
      const propName = mm[5];
      const afterBrace = classBody.substring(mm.index + mm[0].length, mm.index + mm[0].length + 50);
      if (!/^\s*(get|set)/.test(afterBrace)) continue;

      const propComment = extractComment(classBody, mm.index);
      functions.push({
        name: propName,
        type: 'method',
        line: getLineNumber(code, bodyStart + 1 + mm.index),
        file: filePath,
        calls: [],
        imports: [],
        comment: propComment,
        codeType: 'csharp',
      });
    }
  }

  return {
    filePath,
    language: 'csharp',
    functions,
    imports,
  };
}

export function parseAspx(code: string, filePath: string): FileAnalysis {
  const functions: ParsedFunction[] = [];
  const imports: ImportInfo[] = [];

  // Page directive ? CodeBehind
  const pageRe = /<%@\s*Page[^%]*CodeBehind\s*=\s*"([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = pageRe.exec(code)) !== null) {
    const codeBehind = m[1];
    imports.push({
      source: codeBehind,
      specifiers: [],
      line: getLineNumber(code, m.index),
    });

    const inheritsMatch = m[0].match(/Inherits\s*=\s*"([^"]+)"/);
    if (inheritsMatch) {
      imports[imports.length - 1].specifiers.push(inheritsMatch[1]);
    }
  }

  // Also check Inherits separately if not in same directive match
  const inheritRe = /<%@\s*Page[^%]*Inherits\s*=\s*"([^"]+)"/g;
  while ((m = inheritRe.exec(code)) !== null) {
    const existing = imports.find(i => i.line === getLineNumber(code, m!.index));
    if (!existing) {
      imports.push({
        source: m[1],
        specifiers: [m[1]],
        line: getLineNumber(code, m.index),
      });
    }
  }

  // Server control events: <asp:Button ... OnClick="Handler" />
  const controlEventRe = /<asp:(\w+)[^>]*\bOn(\w+)\s*=\s*"([^"]+)"/g;
  while ((m = controlEventRe.exec(code)) !== null) {
    const controlType = m[1];
    const eventName = m[2];
    const handlerName = m[3];

    // Extract ID if present
    const idMatch = code.substring(m.index, m.index + m[0].length + 100).match(/\bID\s*=\s*"([^"]+)"/);
    const controlId = idMatch ? idMatch[1] : controlType;

    functions.push({
      name: handlerName,
      type: 'method',
      line: getLineNumber(code, m.index),
      file: filePath,
      calls: [`asp:${controlType}.On${eventName}`],
      imports: [],
      comment: `Event handler for ${controlType}.${eventName}` + (controlId ? ` (${controlId})` : ''),
      codeType: 'aspx',
    });
  }

  // DataBind expressions
  const dataBindRe = /<%#\s*(Eval|Bind)\s*\(\s*"([^"]+)"\s*\)/g;
  while ((m = dataBindRe.exec(code)) !== null) {
    functions.push({
      name: `${m[1]}("${m[2]}")`,
      type: 'method',
      line: getLineNumber(code, m.index),
      file: filePath,
      calls: [`${m[1]}`],
      imports: [],
      codeType: 'aspx',
    });
  }

  // Script runat="server" blocks ? parse as C#
  const scriptRe = /<script[^>]*runat\s*=\s*"server"[^>]*>([\s\S]*?)<\/script>/g;
  while ((m = scriptRe.exec(code)) !== null) {
    const scriptContent = m[1];
    const scriptOffset = m.index + m[0].indexOf(scriptContent);

    const methodRe = /(public|private|protected|internal)?\s*(static)?\s*(async)?\s*(virtual|override|abstract)?\s*(\w+(?:<[^>]+>)?)\s+(\w+)\s*\(([^)]*)\)\s*\{/g;
    let mm: RegExpExecArray | null;
    while ((mm = methodRe.exec(scriptContent)) !== null) {
      const methodName = mm[6];
      if (['if', 'for', 'foreach', 'while', 'switch', 'catch'].includes(methodName)) continue;

      const bodyStart = mm.index + mm[0].length - 1;
      const bodyEnd = findMatchingBrace(scriptContent, bodyStart);
      const body = scriptContent.substring(bodyStart + 1, bodyEnd);

      functions.push({
        name: methodName,
        type: 'method',
        line: getLineNumber(code, scriptOffset + mm.index),
        file: filePath,
        calls: extractCSharpCalls(body),
        imports: [],
        codeType: 'csharp',
      });
    }
  }

  // Inline code blocks <% ... %>
  const inlineRe = /<%(?![@#=])\s*([\s\S]*?)%>/g;
  while ((m = inlineRe.exec(code)) !== null) {
    const inlineCode = m[1].trim();
    if (inlineCode.length > 0) {
      functions.push({
        name: `inline_code_L${getLineNumber(code, m.index)}`,
        type: 'method',
        line: getLineNumber(code, m.index),
        file: filePath,
        calls: extractCSharpCalls(inlineCode),
        imports: [],
        codeType: 'aspx',
      });
    }
  }

  return {
    filePath,
    language: 'aspx',
    functions,
    imports,
  };
}
