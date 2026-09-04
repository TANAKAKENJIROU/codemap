/**
 * Full regression suite for CodeMap core logic (no Electron UI).
 * Run: npx tsx scripts/regression-test.ts
 */
import * as fs from 'fs';
import * as path from 'path';
import * as iconv from 'iconv-lite';
import { detectEncoding, decodeBytes, encodeText } from '../electron/encoding';
import { isSupportedSourceFile } from '../electron/supportedFiles';
import {
  analyzeCrossFileDependencies,
  resolvePathReference,
  summarizeCrossFileLinks,
  extractBusinessFormatIdentity,
  businessFormatPathCandidates,
  buildBusinessFormatIndex,
  businessFormatConfigPathCandidates,
  extractXmlEntities,
  expandXmlEntities,
} from '../src/parser/crossFileLinker';
import { extractCodeStructure, CodeBlock, detectExtractLanguage, resolveNodeFullSource } from '../src/utils/codeExtractor';
import { prettyPrintContent } from '../src/utils/prettyPrint';
import { detectFormat, isCodeDataFormat } from '../src/parser/formatParser';
import { resolveNodeAfterReparse } from '../src/store/analysisStore';
import { buildExplorerTree, commonParentDir, flattenTree, collectFolderPaths, revealFoldersForFile, findVisiblePathRowIndex, displayFilePath } from '../src/utils/fileTree';
import { rankQuickOpen } from '../src/utils/quickOpen';
import { crossLinkKey } from '../src/parser/crossFileLinker';
import { splitHighlightParts } from '../src/utils/searchHighlight';
import { buildWorkspaceSnapshot, parseWorkspaceSnapshot } from '../src/utils/workspaceSession';
import { nextDisplayedPercent } from '../src/utils/smoothProgress';
import {
  createEmptyMindMap,
  serializeMindMap,
  parseMindMap,
  addChild,
  addSibling,
  layoutMindMap,
  deleteNode,
  updateNode,
  snapNodePosition,
  alignBoxes,
  nodesInRange,
  nearestNodeInDirection,
  snapshotExactLayout,
  measureText,
  addSiblingSmart,
  cutNodesPromoteChildren,
  insertBeforeSmart,
  insertAfterSmart,
  smartBeautifyLayout,
  addChildSmart,
  distanceGuidesAround,
  snapNodeSize,
  pasteNodesReplace,
  deleteNodesSmart,
  cloneSelectionSubtrees,
} from '../src/features/mindmap/mindmapModel';
import { buildDiagramExportSvg } from '../src/utils/diagramExport';
import {
  buildSvgClipboardHtml,
  buildSvgClipboardPayload,
  clipboardHasRasterFormat,
  clipboardHasSvgFormat,
} from '../src/utils/svgClipboard';

const fixtures = path.join(__dirname, '../test-fixtures');
const root = path.join(__dirname, '..');

let passed = 0;
let failed = 0;
const failures: string[] = [];

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) {
    console.log('  PASS:', msg);
    passed++;
  } else {
    console.error('  FAIL:', msg);
    failed++;
    failures.push(msg);
  }
}

function walkBlocks(blocks: CodeBlock[], visit: (b: CodeBlock) => void) {
  for (const b of blocks) {
    visit(b);
    if (b.children) walkBlocks(b.children, visit);
  }
}

function section(title: string) {
  console.log(`\n=== ${title} ===`);
}

/* -------------------- Encoding -------------------- */
section('Encoding detect / roundtrip');
{
  const utf8 = fs.readFileSync(path.join(fixtures, 'data.json'));
  assert(detectEncoding(new Uint8Array(utf8)) === 'UTF-8', 'data.json -> UTF-8');

  const declared = Buffer.from('<?xml version="1.0" encoding="Shift_JIS"?><a/>', 'utf8');
  assert(detectEncoding(new Uint8Array(declared)) === 'CP932', 'declared Shift_JIS -> CP932');

  const bomUtf8 = Buffer.from([0xef, 0xbb, 0xbf, 0x41]);
  assert(detectEncoding(new Uint8Array(bomUtf8)) === 'UTF-8', 'UTF-8 BOM');

  const bomUtf16 = Buffer.from([0xff, 0xfe, 0x41, 0x00]);
  assert(detectEncoding(new Uint8Array(bomUtf16)) === 'UTF-16', 'UTF-16 LE BOM');

  const noDecl = Buffer.from('hello world', 'utf8');
  assert(detectEncoding(new Uint8Array(noDecl)) === 'UTF-8', 'no charset -> UTF-8');

  const jp = '\u65e5\u672c\u8a9e\u30c6\u30b9\u30c8';
  for (const enc of ['UTF-8', 'CP932', 'Shift_JIS'] as const) {
    const buf = encodeText(jp, enc);
    const back = decodeBytes(new Uint8Array(buf), enc);
    assert(back.includes('\u65e5\u672c\u8a9e'), `roundtrip ${enc}`);
  }

  const sjisPath = path.join(fixtures, 'japanese_sjis.txt');
  if (fs.existsSync(sjisPath)) {
    const buf = fs.readFileSync(sjisPath);
    assert(detectEncoding(new Uint8Array(buf)) === 'CP932', 'sjis fixture without charset -> CP932 heuristic');
    const text = decodeBytes(new Uint8Array(buf), 'CP932');
    assert(text.length > 0 && !text.includes('\uFFFD') && text.includes('\u30c6\u30b9\u30c8'), 'auto CP932 decode sjis fixture');
  }

  const aspxPath = path.join(fixtures, '4204', 'product_left_result.aspx');
  if (fs.existsSync(aspxPath)) {
    const buf = fs.readFileSync(aspxPath);
    assert(detectEncoding(new Uint8Array(buf)) === 'CP932', '4204 aspx without charset -> CP932 heuristic');
    const text = decodeBytes(new Uint8Array(buf), 'CP932');
    assert(text.includes('\u30d5\u30ea\u30fc'), '4204 aspx shows freegana');
  }

  const vnUtf8 = Buffer.from('Xin ch\u00e0o th\u1ebf gi\u1edbi, Nguy\u1ec5n V\u0103n A', 'utf8');
  assert(detectEncoding(new Uint8Array(vnUtf8)) === 'UTF-8', 'Vietnamese UTF-8 stays UTF-8');
  assert(decodeBytes(new Uint8Array(vnUtf8), 'UTF-8').includes('Nguy\u1ec5n'), 'Vietnamese UTF-8 roundtrip');

  const vn1258 = encodeText('Xin ch\u00e0o V\u0103n', 'Windows-1258');
  assert(detectEncoding(new Uint8Array(vn1258)) === 'Windows-1258', 'Vietnamese Windows-1258 is auto-detected');
  assert(decodeBytes(new Uint8Array(vn1258), 'Windows-1258').includes('ch\u00e0o'), 'Windows-1258 Vietnamese roundtrip');

  const declaredVn = Buffer.from('<?xml version="1.0" encoding="windows-1258"?><a/>', 'utf8');
  assert(detectEncoding(new Uint8Array(declaredVn)) === 'Windows-1258', 'declared windows-1258');
}

/* -------------------- Cross-file path links -------------------- */
section('Cross-file strict path links');
{
  const dir = path.join(root, 'tmp-reg-cross');
  fs.mkdirSync(dir, { recursive: true });
  const a = path.join(dir, 'a.ts');
  const b = path.join(dir, 'b.ts');
  const c = path.join(dir, 'c.ts');
  fs.writeFileSync(a, `import { foo } from './b';\nexport function use() { foo(); helper(); }\n`);
  fs.writeFileSync(b, `export function foo() { return 1; }\n`);
  fs.writeFileSync(c, `export function helper() { return 2; }\n`);

  const files = [
    { path: a, content: fs.readFileSync(a, 'utf8') },
    { path: b, content: fs.readFileSync(b, 'utf8') },
    { path: c, content: fs.readFileSync(c, 'utf8') },
  ];
  const deps = analyzeCrossFileDependencies(files);

  assert(
    deps.some((d) => d.from === a && d.to === b && d.type === 'import'),
    'a.ts -> b.ts via import path',
  );
  assert(
    deps.some(
      (d) =>
        d.from === a &&
        d.to === b &&
        d.type === 'call' &&
        d.functionName === 'foo' &&
        d.fromFunction === 'use',
    ),
    'a.ts use() -> b.ts foo() call link when import exists',
  );
  assert(
    !deps.some((d) => d.from === a && d.to === c && d.status === 'resolved'),
    'a.ts must NOT draw a resolved link to c.ts (only shared call name, no path)',
  );
  assert(
    deps.some((d) => d.from === a && d.to === c && d.status === 'missing' && d.reason === 'no_path_link'),
    'a.ts helper() without import is diagnosed as no_path_link',
  );
  const local = path.join(dir, 'local.ts');
  fs.writeFileSync(local, `function main() { later(); }\nfunction later() { return 1; }\n`);
  const localDeps = analyzeCrossFileDependencies([{ path: local, content: fs.readFileSync(local, 'utf8') }]);
  assert(
    localDeps.some((d) => d.from === local && d.to === local && d.type === 'call' && d.functionName === 'later' && d.status === 'resolved'),
    'same-file call resolves even when the target function is defined below',
  );
  const anchors = path.join(dir, 'anchors.html');
  fs.writeFileSync(anchors, `<a href="#details">Open</a>\n<section id="details">Details</section>\n`);
  const anchorDeps = analyzeCrossFileDependencies([{ path: anchors, content: fs.readFileSync(anchors, 'utf8') }]);
  assert(
    anchorDeps.some((d) => d.from === anchors && d.to === anchors && d.type === 'anchor' && d.functionName === '#details' && d.status === 'resolved'),
    '#hash anchor references resolve to their local target',
  );

  // ASPX include
  const page = path.join(dir, 'page.aspx');
  const inc = path.join(dir, 'partial.aspx');
  fs.writeFileSync(
    page,
    `<!-- #INCLUDE FILE="partial.aspx" -->\n<% CodeBehind="page.aspx.cs" %>\n`,
  );
  fs.writeFileSync(inc, `<div>partial</div>\n`);
  const cs = path.join(dir, 'page.aspx.cs');
  fs.writeFileSync(cs, `public class Page {}\n`);

  const aspxDeps = analyzeCrossFileDependencies([
    { path: page, content: fs.readFileSync(page, 'utf8') },
    { path: inc, content: fs.readFileSync(inc, 'utf8') },
    { path: cs, content: fs.readFileSync(cs, 'utf8') },
  ]);
  assert(
    aspxDeps.some((d) => d.from === page && d.to === inc),
    'ASPX INCLUDE FILE resolves to partial.aspx',
  );
  assert(
    aspxDeps.some((d) => d.from === page && d.to === cs),
    'CodeBehind resolves to page.aspx.cs',
  );

  // C# using namespace -> call resolution
  const utilCs = path.join(dir, 'Util.cs');
  const mainCs = path.join(dir, 'Main.cs');
  fs.writeFileSync(
    utilCs,
    `namespace MyApp.Utils {\n  public class Helper {\n    public static int Run() { return 1; }\n  }\n}\n`,
  );
  fs.writeFileSync(
    mainCs,
    `using MyApp.Utils;\nnamespace MyApp {\n  public class Main {\n    public void Go() { Helper.Run(); }\n  }\n}\n`,
  );
  const csDeps = analyzeCrossFileDependencies([
    { path: utilCs, content: fs.readFileSync(utilCs, 'utf8') },
    { path: mainCs, content: fs.readFileSync(mainCs, 'utf8') },
  ]);
  assert(
    csDeps.some((d) => d.from === mainCs && d.to === utilCs && d.type === 'import' && d.status === 'resolved'),
    'C# using namespace creates import link between files',
  );
  assert(
    csDeps.some(
      (d) =>
        d.from === mainCs &&
        d.to === utilCs &&
        d.type === 'call' &&
        d.status === 'resolved' &&
        (d.functionName === 'Helper.Run' || d.functionName === 'Run'),
    ),
    'C# call resolves across files via using namespace link',
  );

  const globalCs = path.join(dir, 'GlobalUsings.cs');
  const staticCs = path.join(dir, 'StaticUse.cs');
  const aliasCs = path.join(dir, 'AliasUse.cs');
  fs.writeFileSync(
    globalCs,
    `global using MyApp.Utils;\nnamespace MyApp { public class Boot { public void Go() { Helper.Run(); } } }\n`,
  );
  fs.writeFileSync(
    staticCs,
    `using static MyApp.Utils.Helper;\nnamespace MyApp { public class StaticMain { public void Go() { Run(); } } }\n`,
  );
  fs.writeFileSync(
    aliasCs,
    `using H = MyApp.Utils.Helper;\nnamespace MyApp { public class AliasMain { public void Go() { H.Run(); } } }\n`,
  );
  const modernCsDeps = analyzeCrossFileDependencies([
    { path: utilCs, content: fs.readFileSync(utilCs, 'utf8') },
    { path: globalCs, content: fs.readFileSync(globalCs, 'utf8') },
    { path: staticCs, content: fs.readFileSync(staticCs, 'utf8') },
    { path: aliasCs, content: fs.readFileSync(aliasCs, 'utf8') },
  ]);
  assert(
    modernCsDeps.some((d) => d.from === globalCs && d.to === utilCs && d.type === 'import'),
    'C# global using creates import link',
  );
  assert(
    modernCsDeps.some((d) => d.from === staticCs && d.to === utilCs && d.type === 'import'),
    'C# using static creates import link',
  );
  assert(
    modernCsDeps.some((d) => d.from === aliasCs && d.to === utilCs && d.type === 'import'),
    'C# using alias creates import link to aliased namespace',
  );

  // ASP.NET redirect / transfer paths
  const redirectPage = path.join(dir, 'redirect.aspx.cs');
  const targetPage = path.join(dir, 'target.aspx');
  fs.writeFileSync(redirectPage, `public class RedirectPage {\n  void Go() { Response.Redirect("target.aspx"); }\n}\n`);
  fs.writeFileSync(targetPage, `<html></html>\n`);
  const redirectDeps = analyzeCrossFileDependencies([
    { path: redirectPage, content: fs.readFileSync(redirectPage, 'utf8') },
    { path: targetPage, content: fs.readFileSync(targetPage, 'utf8') },
  ]);
  assert(
    redirectDeps.some((d) => d.from === redirectPage && d.to === targetPage && d.status === 'resolved'),
    'Response.Redirect resolves to target.aspx',
  );

  // Fuzzy basename alone must fail across folders
  const other = path.join(dir, 'sub', 'b.ts');
  fs.mkdirSync(path.dirname(other), { recursive: true });
  fs.writeFileSync(other, `export function foo(){}\n`);
  const loose = resolvePathReference('b.ts', path.join(dir, 'x', 'y.ts'), [a, b, other]);
  // from x/y.ts bare b.ts -> x/b.ts which does not exist; must not match sub/b.ts or root b.ts by basename alone
  assert(loose === null, 'bare basename does not fuzzy-match distant files');

  const sameDir = resolvePathReference('./b', a, [a, b, c]);
  assert(sameDir === b, 'relative ./b resolves to sibling b.ts');

  const callDep = deps.find((d) => d.type === 'call' && d.functionName === 'foo');
  assert(!!callDep?.fromNodeId, 'call stores caller node id');
  assert(!!callDep?.toNodeId, 'call stores callee node id');
  assert(callDep?.definedLine === 1, 'call stores definition line');

  // HTML / CSS / XML resources
  const html = path.join(dir, 'page.html');
  const appjs = path.join(dir, 'app.js');
  const css = path.join(dir, 'style.css');
  const img = path.join(dir, 'logo.png');
  const xmlA = path.join(dir, 'root.xml');
  const xmlB = path.join(dir, 'child.xml');
  fs.writeFileSync(html, `<html><script src="app.js"></script><link href="style.css" rel="stylesheet"><img src="logo.png"></html>\n`);
  fs.writeFileSync(appjs, `export function boot() { return 1; }\n`);
  fs.writeFileSync(css, `body { background: url("./logo.png"); }\n`);
  fs.writeFileSync(img, 'PNG');
  fs.writeFileSync(xmlA, `<root file="child.xml"></root>\n`);
  fs.writeFileSync(xmlB, `<child/>\n`);
  const webDeps = analyzeCrossFileDependencies([
    { path: html, content: fs.readFileSync(html, 'utf8') },
    { path: appjs, content: fs.readFileSync(appjs, 'utf8') },
    { path: css, content: fs.readFileSync(css, 'utf8') },
    { path: img, content: fs.readFileSync(img, 'utf8') },
    { path: xmlA, content: fs.readFileSync(xmlA, 'utf8') },
    { path: xmlB, content: fs.readFileSync(xmlB, 'utf8') },
  ]);
  assert(
    webDeps.some((d) => d.from === html && d.to === appjs && d.type === 'resource'),
    'html script src -> app.js resource',
  );
  assert(
    webDeps.some((d) => d.from === html && d.to === css && d.type === 'resource'),
    'html link href -> style.css resource',
  );
  assert(
    webDeps.some((d) => d.from === html && d.to === img && d.type === 'resource'),
    'html img src -> logo.png resource',
  );
  assert(
    webDeps.some((d) => d.from === css && d.to === img && d.type === 'resource'),
    'css url() -> logo.png resource',
  );
  assert(
    webDeps.some((d) => d.from === xmlA && d.to === xmlB && (d.type === 'reference' || d.type === 'import')),
    'xml file= attribute -> child.xml',
  );

  // Python same-folder import + call
  const pyA = path.join(dir, 'main.py');
  const pyB = path.join(dir, 'helper.py');
  fs.writeFileSync(pyA, `from helper import greet\ndef run():\n    greet()\n`);
  fs.writeFileSync(pyB, `def greet():\n    return 1\n`);
  const pyDeps = analyzeCrossFileDependencies([
    { path: pyA, content: fs.readFileSync(pyA, 'utf8') },
    { path: pyB, content: fs.readFileSync(pyB, 'utf8') },
  ]);
  assert(
    pyDeps.some((d) => d.from === pyA && d.to === pyB && d.type === 'import'),
    'python from helper import resolves helper.py',
  );
  assert(
    pyDeps.some((d) => d.from === pyA && d.to === pyB && d.type === 'call' && d.functionName === 'greet'),
    'python run() -> helper.greet() call link',
  );

  // ASPX include typed + CodeBehind typed + method call
  const page2 = path.join(dir, 'form.aspx');
  const cs2 = path.join(dir, 'form.aspx.cs');
  fs.writeFileSync(
    page2,
    `<%@ Page CodeBehind="form.aspx.cs" %>\n<% Save(); %>\n`,
  );
  fs.writeFileSync(
    cs2,
    `public class FormPage {\n  public void Save() {\n  }\n}\n`,
  );
  const formDeps = analyzeCrossFileDependencies([
    { path: page2, content: fs.readFileSync(page2, 'utf8') },
    { path: cs2, content: fs.readFileSync(cs2, 'utf8') },
  ]);
  assert(
    formDeps.some((d) => d.from === page2 && d.to === cs2 && d.type === 'reference'),
    'CodeBehind is a reference link',
  );
  assert(
    formDeps.some((d) => d.from === page2 && d.to === cs2 && d.type === 'call' && /Save/i.test(d.functionName)),
    'aspx Save() calls code-behind Save',
  );
  assert(
    aspxDeps.some((d) => d.from === page && d.to === inc && d.type === 'include'),
    'ASPX INCLUDE typed as include',
  );

  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

/* -------------------- Code extract + brace + gaps -------------------- */
section('Code structure / braces / gap coverage');
{
  const sample = `// file header comment
import { x } from './x';

/** docs for alpha */
function alpha() {
  const a = 1;
  if (a > 0) {
    // inside if
    return a;
  }
  return 0;
}

// middle comment between functions
const ignored = 42;

function beta() {
  return "brace in string { } should not end";
}

function gamma(v) {
  if (v > 10) {
    return 10;
  } else if (v > 5) {
    return 5;
  } else {
    return 0;
  }
}
`;
  const blocks = extractCodeStructure(sample, 'C:/proj/sample.ts', 'ts');
  assert(blocks.length === 1 && blocks[0].type === 'file', 'root is file node');
  const root = blocks[0];
  assert(!!root.children && root.children.length > 0, 'file has children');

  const names: string[] = [];
  walkBlocks(blocks, (b) => names.push(`${b.type}:${b.name}`));
  assert(names.some((n) => n.includes('function:alpha')), 'has function alpha');
  assert(names.some((n) => n.includes('function:beta')), 'has function beta');
  assert(!names.some((n) => n.startsWith('comment:')), 'no comment nodes on diagram');
  // Orphan comment + code above beta merges into beta (node below)
  assert(
    !names.some((n) => n.includes('variable:ignored') || n.includes('code:ignored')),
    'gap const ignored is NOT a separate node',
  );
  let beta: CodeBlock | null = null;
  walkBlocks(blocks, (b) => {
    if (b.type === 'function' && b.name === 'beta') beta = b;
  });
  assert(!!beta, 'beta found');
  assert(!!(beta!.body && beta!.body.includes('const ignored = 42')), 'ignored merges into beta body');
  assert(
    !!(beta!.comment && /middle comment/i.test(beta!.comment)) ||
      !!(beta!.body && /middle comment/i.test(beta!.body)),
    'gap comment merges into node below',
  );

  // Brace: beta end must include closing of function, string braces ignored
  assert(beta!.body!.includes('should not end'), 'beta body intact despite string braces');
  assert(beta!.endLine > beta!.startLine, 'beta has multi-line range');

  // Nested if under alpha
  let alpha: CodeBlock | null = null;
  walkBlocks(blocks, (b) => {
    if (b.type === 'function' && b.name === 'alpha') alpha = b;
  });
  assert(!!alpha, 'alpha found');
  let foundIf = false;
  let gammaIf: CodeBlock | null = null;
  walkBlocks([alpha!], (b) => {
    if (b.type === 'if') foundIf = true;
  });
  walkBlocks(blocks, (b) => {
    if (b.type === 'if' && b.name === 'if (v > 10)') gammaIf = b;
  });
  assert(foundIf, 'alpha contains if control-flow');
  assert(!!(alpha!.comment && alpha!.comment.length >= 0), 'alpha comment metadata field ok');
  assert(!!gammaIf, 'gamma top if found');
  assert(!gammaIf!.body!.includes('else if (v > 5)'), 'if node body excludes else-if');
  assert(!gammaIf!.body!.includes('else {'), 'if node body excludes final else');
  assert(!!(gammaIf!.body && gammaIf!.body.includes('return 10')), 'if node keeps own branch');

  // if / else if / else must be siblings under gamma (not else nested under if)
  let gammaFn: CodeBlock | null = null;
  walkBlocks(blocks, (b) => {
    if (b.type === 'function' && b.name === 'gamma') gammaFn = b;
  });
  assert(!!gammaFn, 'gamma function found');
  const gammaKids = gammaFn!.children || [];
  assert(gammaKids.some((c) => c.type === 'if' && c.name === 'if (v > 10)'), 'gamma child if');
  assert(gammaKids.some((c) => c.type === 'else' && c.name.startsWith('else if')), 'gamma child else-if sibling');
  assert(gammaKids.some((c) => c.type === 'else' && c.name === 'else'), 'gamma child else sibling');
  assert(
    !(gammaIf!.children || []).some((c) => c.type === 'else'),
    'else must not be nested under if',
  );
  const gammaElseIf = gammaKids.find((c) => c.type === 'else' && c.name.startsWith('else if'));
  assert(!!(gammaElseIf?.body && gammaElseIf.body.includes('return 5')), 'else-if has own body');

  // Nested if/else inside outer if: inner else sibling of inner if; outer else sibling of outer if
  const nestSample = `function outer(a,b) {
  if (a) {
    if (b) { return 1; } else { return 2; }
  } else {
    return 3;
  }
}
`;
  const nestBlocks = extractCodeStructure(nestSample, 'C:/proj/nest.ts', 'ts');
  let outerFn: CodeBlock | null = null;
  walkBlocks(nestBlocks, (b) => {
    if (b.type === 'function' && b.name === 'outer') outerFn = b;
  });
  assert(!!outerFn, 'outer function found');
  const outerKids = outerFn!.children || [];
  const outerIf = outerKids.find((c) => c.type === 'if');
  const outerElse = outerKids.find((c) => c.type === 'else');
  assert(!!outerIf && !!outerElse, 'outer if/else are siblings');
  assert(!(outerIf!.body || '').includes('return 3'), 'outer if body excludes outer else');
  const innerKids = outerIf!.children || [];
  assert(innerKids.some((c) => c.type === 'if'), 'inner if under outer if');
  assert(innerKids.some((c) => c.type === 'else'), 'inner else sibling under outer if');
  assert(!(innerKids.find((c) => c.type === 'if')?.children || []).some((c) => c.type === 'else'), 'inner else not child of inner if');

  const crlfBlocks = extractCodeStructure(sample.replace(/\n/g, '\r\n'), 'C:/proj/sample.ts', 'ts');
  let crlfGammaIf: CodeBlock | null = null;
  walkBlocks(crlfBlocks, (b) => {
    if (b.type === 'if' && b.name === 'if (v > 10)') crlfGammaIf = b;
  });
  assert(!!crlfGammaIf, 'CRLF top if found');
  assert(!(crlfGammaIf!.body || '').includes('else {'), 'CRLF if body excludes else');

  // Full names: control-flow / function labels must not be truncated with ...
  walkBlocks(blocks, (b) => {
    assert(!/\.\.\.$/.test(b.name), `node name not ellipsis-truncated: ${b.name}`);
  });
}

/* -------------------- C# / ASPX extract -------------------- */
section('C# structure');
{
  const cs = `
public class Demo {
  public int Add(int a, int b) {
    if (a > 0) { return a + b; }
    return b;
  }
}
`;
  const blocks = extractCodeStructure(cs, 'C:/proj/Demo.cs', 'cs');
  let foundClass = false;
  let foundMethod = false;
  walkBlocks(blocks, (b) => {
    if (b.type === 'class' && b.name === 'Demo') foundClass = true;
    if (b.type === 'method' && b.name.includes('Add')) foundMethod = true;
  });
  assert(foundClass, 'C# class Demo');
  assert(foundMethod, 'C# method Add');
}

/* -------------------- Format + pretty -------------------- */
section('Format detect + pretty print');
{
  assert(detectFormat(fs.readFileSync(path.join(fixtures, 'data.json'), 'utf8'), 'data.json') === 'json', 'detect json');
  assert(detectFormat(fs.readFileSync(path.join(fixtures, 'config.yaml'), 'utf8'), 'config.yaml') === 'yaml', 'detect yaml');
  assert(detectFormat(fs.readFileSync(path.join(fixtures, 'feed.xml'), 'utf8'), 'feed.xml') === 'xml', 'detect xml');
  assert(detectFormat('<xsl:stylesheet version="1.0"/>', 'transform.xsl') === 'xml', 'detect xsl as xml');
  assert(detectFormat('<xsl:transform version="1.0"/>', 'skin.xslt') === 'xml', 'detect xslt as xml');
  assert(detectFormat(fs.readFileSync(path.join(fixtures, 'data.csv'), 'utf8'), 'data.csv') === 'csv', 'detect csv');
  assert(detectFormat(fs.readFileSync(path.join(fixtures, 'script.js'), 'utf8'), 'script.js') === 'code' || detectFormat('function a(){}', 'script.js') === 'code' || ['js','ts','code'].includes(detectFormat('function a(){}', 'a.js') as string), 'detect js/code');
  assert(detectFormat('<!DOCTYPE html><html><body><div>x</div></body></html>', 'page.html') === 'html', 'detect html by ext');
  assert(detectFormat('body { color: red; }\n.h1 { font-size: 12px; }', 'app.css') === 'css', 'detect css by ext');
  assert(detectFormat('package com.demo;\npublic class Hello { public void run() {} }', 'Hello.java') === 'java', 'detect java by ext');
  {
    const htmlBlocks = extractCodeStructure('<html><body><div id="a">hi</div></body></html>', 'p.html', 'html');
    assert(htmlBlocks[0]?.type === 'file', 'html file root');
    assert((htmlBlocks[0].children || []).length > 0, 'html has tag children');
  }
  {
    const cssBlocks = extractCodeStructure('.btn { color: #fff; }\n#main { margin: 0; }', 'a.css', 'css');
    assert(cssBlocks[0]?.type === 'file', 'css file root');
    assert((cssBlocks[0].children || []).some((c) => c.name.includes('.btn') || c.name.includes('#main')), 'css has rules');
  }
  {
    const javaBlocks = extractCodeStructure(
      'public class Hello {\n  public void run() {\n    int x = 1;\n  }\n}\n',
      'Hello.java',
      'java',
    );
    assert(javaBlocks[0]?.type === 'file', 'java file root');
    assert(
      (javaBlocks[0].children || []).some((c) => c.type === 'class' && c.name === 'Hello'),
      'java class Hello',
    );
  }

  const ugly = '{"a":1,"b":[2,3]}';
  const pretty = prettyPrintContent(ugly, 'json');
  assert(!!pretty && pretty.includes('\n'), 'pretty JSON has newlines');
  assert(JSON.parse(pretty!) .a === 1, 'pretty JSON still parses');
  // Copy target = entire pretty text (UI copies this string)
  assert(pretty!.trim().startsWith('{'), 'pretty JSON copy source starts with {');
  assert(pretty!.includes('"a": 1') || pretty!.includes('"a":1'), 'pretty JSON retains keys');
}

/* -------------------- Search sort order -------------------- */
section('Search result ordering (top-to-bottom)');
{
  type Match = { filePath: string; lineNumber: number; column: number };
  const matches: Match[] = [
    { filePath: 'b.ts', lineNumber: 1, column: 0 },
    { filePath: 'a.ts', lineNumber: 10, column: 2 },
    { filePath: 'a.ts', lineNumber: 3, column: 5 },
    { filePath: 'a.ts', lineNumber: 3, column: 1 },
  ];
  matches.sort((a, b) => {
    const fp = a.filePath.localeCompare(b.filePath);
    if (fp !== 0) return fp;
    if (a.lineNumber !== b.lineNumber) return a.lineNumber - b.lineNumber;
    return a.column - b.column;
  });
  assert(matches[0].filePath === 'a.ts' && matches[0].lineNumber === 3 && matches[0].column === 1, 'sort 1');
  assert(matches[1].lineNumber === 3 && matches[1].column === 5, 'sort 2');
  assert(matches[2].lineNumber === 10, 'sort 3');
  assert(matches[3].filePath === 'b.ts', 'sort 4');
}

/* -------------------- Save / splice body -------------------- */
section('Node body splice (save semantics)');
{
  const content = ['L1', 'L2', 'func {', '  old', '}', 'L6'].join('\n');
  const startLine = 3;
  const endLine = 5;
  const newBody = 'func {\n  new\n  lines\n}';
  const lines = content.split(/\r?\n/);
  const start = Math.max(0, startLine - 1);
  const end = Math.min(lines.length, endLine);
  const newLines = newBody.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const next = [...lines.slice(0, start), ...newLines, ...lines.slice(end)].join('\n');
  assert(next.includes('new'), 'spliced body has new content');
  assert(!next.includes('old'), 'old body removed');
  assert(next.startsWith('L1'), 'prefix preserved');
  assert(next.endsWith('L6'), 'suffix preserved');

  const sample = ['// header', 'function foo() {', '  return 1;', '}'].join('\n');
  const filePath = 'C:/proj/save-test.ts';
  const blocks = extractCodeStructure(sample, filePath, 'ts');
  let foo: CodeBlock | null = null;
  walkBlocks(blocks, (b) => {
    if (b.name === 'foo') foo = b;
  });
  assert(!!foo, 'foo extracted for save test');
  const prefixedId = `${filePath}::${foo!.id}`;
  const rawId = prefixedId.startsWith(filePath + '::')
    ? prefixedId.slice(filePath.length + 2)
    : prefixedId;
  assert(rawId === foo!.id, 'strip path prefix from node id');
  const flines = sample.split(/\r?\n/);
  const fnext = [
    ...flines.slice(0, foo!.startLine - 1),
    ...'function foo() {\n  return 42;\n}'.split('\n'),
    ...flines.slice(foo!.endLine),
  ].join('\n');
  assert(fnext.includes('return 42'), 'prefixed-id save splice updates body');
  assert(fnext.startsWith('// header'), 'header comment preserved outside node');
}

/* -------------------- Stable selection after reparse -------------------- */
section('Selection stable after save / reparse');
{
  const src = [
    'function keep() {',
    '  return 1;',
    '}',
    'function twin() {',
    '  return 2;',
    '}',
    'function twin() {',
    '  return 3;',
    '}',
  ].join('\n');
  const filePath = 'C:/proj/dup.ts';
  const before = extractCodeStructure(src, filePath, 'ts');
  const nodes: CodeBlock[] = [];
  walkBlocks(before, (b) => nodes.push(b));
  const keep = nodes.find((b) => b.name === 'keep');
  const twins = nodes.filter((b) => b.name === 'twin' && b.type === 'function');
  assert(!!keep, 'keep() extracted');
  assert(twins.length === 2, 'two twin() functions extracted');

  const extra = 'function keep() {\n  return 1;\n  return 1;\n}';
  const lines = src.split('\n');
  const spliced = [...lines.slice(0, keep!.startLine - 1), ...extra.split('\n'), ...lines.slice(keep!.endLine)].join('\n');
  const after = extractCodeStructure(spliced, filePath, 'ts');
  const lineDelta = extra.split('\n').length - (keep!.endLine - keep!.startLine + 1);

  const byId = resolveNodeAfterReparse(after, keep!.id, {
    startLine: keep!.startLine,
    endLine: keep!.endLine + lineDelta,
    name: 'keep',
  });
  assert(byId?.name === 'keep' && byId.id === keep!.id, 'save keeps the same node by id after line delta');

  const firstTwin = resolveNodeAfterReparse(after, twins[0].id, {
    startLine: twins[0].startLine + lineDelta,
    endLine: twins[0].endLine + lineDelta,
    name: 'twin',
  });
  assert(firstTwin?.id === twins[0].id || firstTwin?.startLine === twins[0].startLine + lineDelta, 'duplicate name uses id/range, not first name match');

  const nameOnly = resolveNodeAfterReparse(after, 'missing-id', { name: 'twin' });
  assert(nameOnly === null, 'ambiguous duplicate name does not steal selection');
}

/* -------------------- Cross-file diagnostics -------------------- */
section('Cross-file missing / active / path diagnostics');
{
  const dir = path.join(root, 'tmp-reg-diag');
  fs.mkdirSync(dir, { recursive: true });
  const a = path.join(dir, 'a.ts');
  const b = path.join(dir, 'b.ts');
  const c = path.join(dir, 'c.ts');
  fs.writeFileSync(a, `import { foo } from './b';\nimport './b';\nimport { missing } from './nope';\nexport function use() { foo(); helper(); }\n`);
  fs.writeFileSync(b, `export function foo() { return 1; }\n`);
  fs.writeFileSync(c, `export function helper() { return 2; }\n`);

  const activeOnly = analyzeCrossFileDependencies(
    [
      { path: a, content: fs.readFileSync(a, 'utf8') },
      { path: c, content: fs.readFileSync(c, 'utf8') },
    ],
    { inactiveFiles: [{ path: b, content: fs.readFileSync(b, 'utf8') }] },
  );
  assert(
    activeOnly.some((d) => d.from === a && d.to === b && d.status === 'missing' && d.reason === 'inactive_target'),
    'import of unchecked file is inactive_target',
  );
  assert(
    activeOnly.some((d) => d.status === 'missing' && d.reason === 'path_unresolved' && String(d.functionName).includes('nope')),
    'missing module path is path_unresolved',
  );
  assert(
    activeOnly.some((d) => d.from === a && d.to === c && d.status === 'missing' && d.reason === 'no_path_link'),
    'same-named helper without import is no_path_link',
  );

  const side = analyzeCrossFileDependencies([
    { path: a, content: fs.readFileSync(a, 'utf8') },
    { path: b, content: fs.readFileSync(b, 'utf8') },
  ]);
  assert(
    side.some((d) => d.from === a && d.to === b && d.type === 'import' && d.status === 'resolved' && d.functionName.includes('./b')),
    'side-effect import ./b resolves',
  );
  const summary = summarizeCrossFileLinks(side);
  assert(summary.resolved >= 2, 'resolved import + call counted');
  assert(side.some((d) => d.status === 'missing' && d.reason === 'path_unresolved'), 'unresolved ./nope still reported');

  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

/* -------------------- Extended reference patterns + shell/batch -------------------- */
section('Include/reference lines for shell, C, PHP, and more extensions');
{
  const dir = path.join(root, 'tmp-reg-refs');
  fs.mkdirSync(dir, { recursive: true });
  const mainBat = path.join(dir, 'main.bat');
  const utilBat = path.join(dir, 'util.bat');
  const headerH = path.join(dir, 'header.h');
  const libPhp = path.join(dir, 'lib.php');
  const pagePhp = path.join(dir, 'page.php');
  const mainC = path.join(dir, 'main.c');
  fs.writeFileSync(mainBat, '@echo off\ncall util.bat\n');
  fs.writeFileSync(utilBat, '@echo off\necho util\n');
  fs.writeFileSync(headerH, '#define X 1\n');
  fs.writeFileSync(mainC, '#include "header.h"\nint main() { return 0; }\n');
  fs.writeFileSync(libPhp, '<?php function lib() { return 1; }\n');
  fs.writeFileSync(pagePhp, '<?php include "lib.php"; lib();\n');

  const batDeps = analyzeCrossFileDependencies([
    { path: mainBat, content: fs.readFileSync(mainBat, 'utf8') },
    { path: utilBat, content: fs.readFileSync(utilBat, 'utf8') },
  ]);
  assert(
    batDeps.some((d) => d.from === mainBat && d.to === utilBat && d.status === 'resolved' && d.type === 'reference'),
    'batch call util.bat resolves to a cross-file reference link',
  );

  const cDeps = analyzeCrossFileDependencies([
    { path: mainC, content: fs.readFileSync(mainC, 'utf8') },
    { path: headerH, content: fs.readFileSync(headerH, 'utf8') },
  ]);
  assert(
    cDeps.some((d) => d.from === mainC && d.to === headerH && d.type === 'include' && d.status === 'resolved'),
    'C #include resolves as include link',
  );

  const phpDeps = analyzeCrossFileDependencies([
    { path: pagePhp, content: fs.readFileSync(pagePhp, 'utf8') },
    { path: libPhp, content: fs.readFileSync(libPhp, 'utf8') },
  ]);
  assert(
    phpDeps.some((d) => d.from === pagePhp && d.to === libPhp && d.type === 'include' && d.status === 'resolved'),
    'PHP include resolves as include link',
  );

  assert(detectFormat('@echo off', 'run.bat') === 'shell', 'detectFormat maps .bat to shell');
  assert(detectFormat('Imports System.IO', 'mod.vb') === 'vb', 'detectFormat maps .vb to vb');
  assert(isCodeDataFormat('shell') && isCodeDataFormat('vb'), 'shell and vb build code-structure diagrams');

  const supported = fs.readFileSync(path.join(root, 'electron/supportedFiles.ts'), 'utf8');
  assert(supported.includes("'bat'") && supported.includes("'cmd'") && supported.includes("'ps1'"), 'supported extensions include batch and shell scripts');

  const diagram = fs.readFileSync(path.join(root, 'src/features/codeViewer/components/DiagramViewer.tsx'), 'utf8');
  assert(diagram.includes('inactiveReferencedFiles'), 'diagram shows ghost regions for inactive referenced files');
  assert(diagram.includes("dep.reason !== 'inactive_target'"), 'diagram renders inactive_target reference lines');

  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

/* -------------------- BusinessFormat XML references -------------------- */
section('BusinessFormat references');
{
  const dir = path.join(root, 'tmp-reg-bf');
  fs.mkdirSync(dir, { recursive: true });
  const source = path.join(dir, 'batch/mro_purchaseone/linkage_shipping/Rule_ShippingLinkageForPurchaseOne.xml');
  const target = path.join(dir, 'batch/common/Rule_GetPayLoadID.xml');
  fs.mkdirSync(path.dirname(source), { recursive: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const sourceXml = `<!DOCTYPE BusinessFormat[
<!ENTITY title "Rule_ShippingLinkageForPurchaseOne">
<!ENTITY namespace "batch.mro_purchaseone.linkage_shipping">
<!ENTITY folder "batch\\mro_purchaseone\\linkage_shipping">
]>
<References>
  <Data folder="batch\\common" namespace="batch.common" title="Rule_GetPayLoadID" />
</References>
`;
  const targetXml = `<!DOCTYPE BusinessFormat[
<!ENTITY title "Rule_GetPayLoadID">
<!ENTITY namespace "batch.common">
<!ENTITY folder "batch\\common">
]>
<Rule name="Rule_GetPayLoadID" />
`;
  fs.writeFileSync(source, sourceXml);
  fs.writeFileSync(target, targetXml);

  const id = extractBusinessFormatIdentity(targetXml);
  assert(id?.title === 'Rule_GetPayLoadID' && id?.namespace === 'batch.common', 'extract BusinessFormat ENTITY identity');
  const candidates = businessFormatPathCandidates({ folder: 'batch\\common', title: 'Rule_GetPayLoadID' });
  assert(candidates.includes('batch/common/Rule_GetPayLoadID.xml'), 'folder+title resolves to .xml path candidate');

  const idx = buildBusinessFormatIndex([{ path: target, content: targetXml }]);
  assert(idx.get('ns:batch.common|Rule_GetPayLoadID') === target, 'index by namespace+title');

  const deps = analyzeCrossFileDependencies([
    { path: source, content: sourceXml },
    { path: target, content: targetXml },
  ]);
  assert(
    deps.some(
      (d) =>
        d.from === source &&
        d.to === target &&
        d.type === 'reference' &&
        d.status === 'resolved' &&
        d.functionName.includes('Rule_GetPayLoadID'),
    ),
    'BusinessFormat <Data folder namespace title> resolves to target rule file',
  );

  const nsOnlyXml = `<!DOCTYPE BusinessFormat[]>
<References>
  <Data namespace="batch.common" title="Rule_GetPayLoadID" />
</References>
`;
  const nsDeps = analyzeCrossFileDependencies([
    { path: source, content: nsOnlyXml },
    { path: target, content: targetXml },
  ]);
  assert(
    nsDeps.some((d) => d.to === target && d.status === 'resolved'),
    'namespace+title fallback resolves when folder attribute omitted',
  );

  const inactiveDeps = analyzeCrossFileDependencies(
    [{ path: source, content: sourceXml }],
    { inactiveFiles: [{ path: target, content: targetXml }] },
  );
  assert(
    inactiveDeps.some((d) => d.to === target && d.reason === 'inactive_target'),
    'inactive BusinessFormat target is linked with inactive_target reason',
  );

  const entitySourceXml = `<!DOCTYPE BusinessFormat[
<!ENTITY ref_ns "batch.common">
]>
<References>
  <Data folder="batch\\common" namespace="&ref_ns;" title="Rule_GetPayLoadID" />
</References>
`;
  const entityTargetNs = `<!DOCTYPE BusinessFormat[
<!ENTITY namespace "batch.common">
]>
<References>
  <Data namespace="&namespace;" title="Rule_GetPayLoadID" />
</References>
`;
  const entityDeps = analyzeCrossFileDependencies([
    { path: source, content: entitySourceXml },
    { path: target, content: targetXml },
  ]);
  assert(
    entityDeps.some(
      (d) =>
        d.to === target &&
        d.status === 'resolved' &&
        d.functionName.includes('batch.common') &&
        d.functionName.includes('Rule_GetPayLoadID') &&
        !d.functionName.includes('&namespace;') &&
        !d.functionName.includes('\uFFFD'),
    ),
    'BusinessFormat ENTITY refs expand in Data attributes and labels use ASCII arrow',
  );
  const nsEntityDeps = analyzeCrossFileDependencies([
    { path: source, content: entityTargetNs },
    { path: target, content: targetXml },
  ]);
  assert(
    nsEntityDeps.some((d) => d.to === target && d.status === 'resolved' && !d.functionName.includes('&namespace;')),
    'namespace=&namespace; expands via DOCTYPE ENTITY map',
  );

  const container = path.join(dir, 'batch/mro_purchaseone/linkage_shipping/Container_ShippingLinkageForPurchaseOne.xml');
  const rule = path.join(dir, 'batch/mro_purchaseone/linkage_shipping/Rule_ShippingLinkageForPurchaseOne.xml');
  const containerXml = `<!DOCTYPE BusinessFormat[
<!ENTITY title "ShippingLinkageForPurchaseOne">
<!ENTITY namespace "batch.mro_purchaseone.linkage_shipping">
<!ENTITY folder "batch\\mro_purchaseone\\linkage_shipping">
]>
<Container file="&folder;\\Rule_&title;.xml" />
`;
  const ruleXml = `<!DOCTYPE BusinessFormat[
<!ENTITY title "ShippingLinkageForPurchaseOne">
<!ENTITY namespace "batch.mro_purchaseone.linkage_shipping">
<!ENTITY folder "batch\\mro_purchaseone\\linkage_shipping">
]>
<Rule name="Rule_ShippingLinkageForPurchaseOne" />
`;
  fs.writeFileSync(container, containerXml);
  fs.writeFileSync(rule, ruleXml);
  const containerDeps = analyzeCrossFileDependencies([
    { path: container, content: containerXml },
    { path: rule, content: ruleXml },
  ]);
  assert(
    containerDeps.some((d) => d.from === container && d.to === rule && d.status === 'resolved'),
    'Container file= with ENTITY refs resolves to Rule xml',
  );

  assert(
    expandXmlEntities('&folder;\\Rule_&title;.xml', extractXmlEntities(containerXml)).includes(
      'Rule_ShippingLinkageForPurchaseOne.xml',
    ),
    'expandXmlEntities composes folder/title',
  );

  const configXml = path.join(dir, 'batch/mro_purchaseone/linkage_shipping/app.config.xml');
  const configContent = `<Root>
  <Config>
    <ContainerFolderName>batch.mro_purchaseone.linkage_shipping</ContainerFolderName>
    <ContainerName>ShippingLinkageForPurchaseOne</ContainerName>
    <DeptID>sB000000</DeptID>
    <TraceLevel><Info>1</Info></TraceLevel>
  </Config>
</Root>
`;
  fs.writeFileSync(configXml, configContent);
  const configCandidates = businessFormatConfigPathCandidates(
    'batch.mro_purchaseone.linkage_shipping',
    'ShippingLinkageForPurchaseOne',
  );
  assert(
    configCandidates.includes('batch/mro_purchaseone/linkage_shipping/Container_ShippingLinkageForPurchaseOne.xml'),
    'Config folder+name resolves to Container_*.xml path',
  );
  const configDeps = analyzeCrossFileDependencies([
    { path: configXml, content: configContent },
    { path: container, content: containerXml },
    { path: rule, content: ruleXml },
  ]);
  assert(
    configDeps.some(
      (d) =>
        d.from === configXml &&
        d.to === container &&
        d.type === 'reference' &&
        d.status === 'resolved' &&
        d.functionName.includes('Container_ShippingLinkageForPurchaseOne'),
    ),
    'Config ContainerFolderName+ContainerName resolves to Container xml',
  );

  const linkerSrc = fs.readFileSync(path.join(root, 'src/parser/crossFileLinker.ts'), 'utf8');
  assert(!linkerSrc.includes('\uFFFD'), 'crossFileLinker has no replacement chars');
  assert(linkerSrc.includes(' -> '), 'crossFileLinker labels use ASCII arrow');

  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

/* -------------------- Python extract -------------------- */
section('Python structure');
{
  const py = `# header
def greet(name):
    if name:
        return name
    return "anon"

class Box:
    def size(self):
        return 1
`;
  const blocks = extractCodeStructure(py, 'C:/proj/app.py', 'py');
  let foundDef = false;
  let foundClass = false;
  walkBlocks(blocks, (b) => {
    if (b.type === 'function' && b.name === 'greet') foundDef = true;
    if (b.type === 'class' && b.name === 'Box') foundClass = true;
  });
  assert(foundDef, 'python def greet');
  assert(foundClass, 'python class Box');
}

/* -------------------- buildFileStructure data -------------------- */
async function runAsyncSuites() {
  section('buildFileStructure JSON/YAML');
  const { buildFileStructure } = await import('../src/utils/fileStructure');
  const jsonRoot = await buildFileStructure(
    'C:/data/users.json',
    JSON.stringify({ users: [{ id: 1, name: 'A' }] }, null, 2),
    'json',
  );
  assert(jsonRoot.type === 'file', 'json fishbone file root');
  assert((jsonRoot.children || []).length > 0 || !!jsonRoot.body, 'json has structure');

  const yamlRoot = await buildFileStructure(
    'C:/data/config.yaml',
    'database:\n  port: 5432\n',
    'yaml',
  );
  assert(yamlRoot.type === 'file', 'yaml fishbone file root');
}

/* -------------------- Fixture script.js extract -------------------- */
section('Fixture script.js extract');
{
  const jsPath = path.join(fixtures, 'script.js');
  if (fs.existsSync(jsPath)) {
    const content = fs.readFileSync(jsPath, 'utf8');
    const blocks = extractCodeStructure(content, jsPath, 'js');
    assert(blocks[0]?.type === 'file', 'script.js file root');
    const lineCount = content.split(/\r?\n/).length;
    assert(blocks[0].endLine >= lineCount - 1, 'file endLine covers file');
    let foundFn = false;
    walkBlocks(blocks, (b) => {
      if (b.type === 'function' || b.type === 'class' || b.type === 'method') foundFn = true;
    });
    assert(foundFn, 'script.js has structural nodes');
  } else {
    assert(false, 'script.js missing');
  }
}

/* -------------------- Theme tokens -------------------- */
section('Theme CSS tokens');
{
  const css = fs.readFileSync(path.join(root, 'src/styles/globals.css'), 'utf8');
  for (const token of [
    '--cm-bg',
    '--cm-panel',
    '--cm-text',
    '--cm-muted',
    '--cm-node-fill',
    '--cm-node-text',
    '--cm-code-bg',
  ]) {
    assert(css.includes(token), `theme token ${token}`);
  }
  assert(css.includes('theme-dark') && css.includes('theme-light'), 'dark/light theme selectors');
}

/* -------------------- UI text stays readable -------------------- */
section('UI strings render without mojibake');
{
  const uiFiles = [
    'src/App.tsx',
    'src/components/CodePreviewPanel.tsx',
    'src/components/FileManager.tsx',
    'src/features/codeViewer/components/DiagramViewer.tsx',
  ];
  for (const rel of uiFiles) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    assert(!text.includes('\uFFFD'), `${rel} has no replacement chars`);
  }

  const details = fs.readFileSync(path.join(root, 'src/components/CodePreviewPanel.tsx'), 'utf8');
  const diagram = fs.readFileSync(path.join(root, 'src/features/codeViewer/components/DiagramViewer.tsx'), 'utf8');
  const hint = 'Enable both files / check the path';
  assert(details.includes(hint), 'Details unresolved-link hint is plain ASCII');
  assert(diagram.includes(hint), 'Diagram unresolved-link hint is plain ASCII');
}

/* -------------------- VS Code-style nested file tree -------------------- */
section('VS Code-style nested file tree');
{
  const parent = commonParentDir([
    'C:/Users/me/proj/src/a.ts',
    'C:/Users/me/proj/src/util/b.ts',
    'C:/Users/me/proj/readme.md',
  ]);
  assert(parent === 'C:/Users/me/proj', `common parent is project root (got ${parent})`);

  const { roots } = buildExplorerTree([
    { path: 'C:\\Users\\me\\proj\\src\\a.ts' },
    { path: 'C:\\Users\\me\\proj\\src\\util\\b.ts' },
    { path: 'C:\\Users\\me\\proj\\readme.md' },
    { path: 'untitled://1' },
  ]);
  assert(roots.length === 2, 'untitled and disk roots are separate trees');
  assert(roots[0].name === '(untitled)', 'untitled files form their own root');
  assert(roots[1].name === 'proj', 'disk tree root shows the shared folder name, not the full path');
  assert(roots[1].dirs.has('src'), 'nested src folder exists under proj');
  assert(roots[1].dirs.get('src')!.dirs.has('util'), 'src/util is nested under src');
  assert(roots[1].files.some((f) => f.name === 'readme.md'), 'files in the root folder stay at root depth');

  const inactive = [
    { active: false },
    { active: false },
    { active: false },
    { active: false },
  ];

  const collapsedDefault = flattenTree(roots, new Set(), inactive);
  const collapsedNames = collapsedDefault.map((r) => `${r.type}:${r.name}:${r.depth}`);
  assert(collapsedNames.includes('folder:proj:0'), 'proj folder is depth 0');
  assert(collapsedNames.includes('folder:(untitled):0'), 'untitled root is visible while collapsed');
  assert(
    !collapsedDefault.some((r) => r.type === 'file'),
    'imported tree starts collapsed: no files until a folder is expanded',
  );
  assert(
    !collapsedNames.includes('folder:src:1'),
    'imported tree starts collapsed: nested folders stay hidden',
  );

  const expandedAll = new Set(collectFolderPaths(roots));
  const flat = flattenTree(roots, expandedAll, inactive);
  const names = flat.map((r) => `${r.type}:${r.name}:${r.depth}`);
  assert(names.includes('folder:src:1'), 'src folder is indented under proj');
  assert(names.includes('folder:util:2'), 'util folder is indented under src');
  assert(names.includes('file:b.ts:3'), 'nested file is indented under its folder');
  assert(names.includes('file:readme.md:1'), 'root file is only one level under proj');
  assert(!names.some((n) => n.includes('C:/Users')), 'flattened rows never show absolute path segments as labels');

  const partial = flattenTree(roots, new Set(['C:/Users/me/proj']), inactive);
  assert(
    !partial.some((r) => r.type === 'file' && r.name === 'b.ts'),
    'collapsing a parent folder hides nested files',
  );
  assert(
    !partial.some((r) => r.type === 'folder' && r.name === 'util'),
    'collapsing a parent folder hides nested folders',
  );
  assert(partial.some((r) => r.type === 'file' && r.name === 'readme.md'), 'expanding the root reveals its own files');
  assert(partial.some((r) => r.type === 'folder' && r.name === 'src'), 'expanding the root reveals child folders');

  const ancestors = revealFoldersForFile('C:/Users/me/proj/src/util/b.ts', roots);
  assert(ancestors.includes('C:/Users/me/proj'), 'reveal includes project root');
  assert(ancestors.includes('C:/Users/me/proj/src'), 'reveal includes src');
  assert(ancestors.includes('C:/Users/me/proj/src/util'), 'reveal includes util');
  const revealed = flattenTree(roots, new Set(ancestors), inactive);
  assert(
    revealed.some((r) => r.type === 'file' && r.name === 'b.ts'),
    'revealing ancestors makes the target file visible',
  );

  const listed = [
    { path: 'C:/Users/me/proj/src/a.ts' },
    { path: 'C:/Users/me/proj/src/util/b.ts' },
    { path: 'C:/Users/me/proj/readme.md' },
    { path: 'untitled://1' },
  ];
  const collapsedHit = findVisiblePathRowIndex('C:/Users/me/proj/src/util/b.ts', collapsedDefault, listed);
  assert(collapsedHit >= 0, 'collapsed tree still has a path row to scroll to');
  assert(
    collapsedDefault[collapsedHit]?.type === 'folder' && collapsedDefault[collapsedHit]?.name === 'proj',
    'clicking a node does not require expanding hidden folders to scroll to the path',
  );
  const expandedHit = findVisiblePathRowIndex('C:/Users/me/proj/src/util/b.ts', revealed, listed);
  assert(
    revealed[expandedHit]?.type === 'file' && revealed[expandedHit]?.name === 'b.ts',
    'expanded tree scrolls to the file row itself',
  );
  assert(displayFilePath('C:\\app\\src\\page.aspx') === 'C:/app/src/page.aspx', 'display path keeps the full file location');
}

/* -------------------- Quick Open ranking + diagram link selection -------------------- */
section('Quick Open ranking and diagram link selection');
{
  const files = [
    { path: 'C:/proj/src/regist.aspx' },
    { path: 'C:/proj/src/Condition.xml' },
    { path: 'C:/proj/readme.md' },
    { path: 'C:/proj/util/helper.ts' },
  ];
  const byName = rankQuickOpen(files, 'regist');
  assert(byName[0]?.name === 'regist.aspx', 'Quick Open ranks basename matches first');
  assert(byName[0]?.dir === 'src' || byName[0]?.dir.endsWith('src'), `Quick Open shows a relative path (got ${byName[0]?.dir})`);
  const helper = rankQuickOpen(files, 'helper');
  assert(helper[0]?.name === 'helper.ts', 'Quick Open finds files in nested folders');
  const pathMatch = rankQuickOpen(files, 'util/helper');
  assert(pathMatch[0]?.path.endsWith('util/helper.ts'), 'Quick Open ranks combined folder path and filename matches first');
  const empty = rankQuickOpen(files, '');
  assert(empty.length === files.length, 'empty query lists scanned files');

  const key = crossLinkKey({
    from: 'a.aspx',
    to: 'b.aspx',
    type: 'include',
    lineNumber: 12,
    functionName: 'partial.aspx',
  });
  assert(key.includes('a.aspx') && key.includes('b.aspx'), 'cross-link key includes both endpoints');

  const diagram = fs.readFileSync(path.join(root, 'src/features/codeViewer/components/DiagramViewer.tsx'), 'utf8');
  const store = fs.readFileSync(path.join(root, 'src/store/analysisStore.ts'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  const list = fs.readFileSync(path.join(root, 'src/components/FileManager.tsx'), 'utf8');
  const palette = fs.readFileSync(path.join(root, 'src/features/quickOpen/QuickOpenPalette.tsx'), 'utf8');
  assert(app.includes('QuickOpenPalette'), 'App mounts the Ctrl+P palette');
  assert(app.includes("e.key.toLowerCase() === 'p'"), 'Ctrl+P opens Quick Open');
  assert(palette.includes('Search file name or path'), 'palette prompts for a filename or path');
  assert(palette.includes('hit.name') && palette.includes('hit.dir'), 'palette shows filename and path');
  assert(store.includes('await get().setSelectedFile(index)'), 'openFile selects the chosen file');
  assert(store.includes('hydrateFiles([index], true)'), 'openFile hydrates and checks the chosen file');
  assert(diagram.includes('selectedLinkKey'), 'diagram keeps the selected cross-file link');
  assert(diagram.includes('orderedCrossLinks'), 'selected cross-file link is painted last / on top');
  assert(diagram.includes("data-selected-link={selected ? '1' : undefined}"), 'selected link is marked for highlight');
  assert(
    diagram.includes('Cross-file links stay visible at every zoom level'),
    'cross-file links are not culled when zooming',
  );
  assert(
    !diagram.includes('panToLaidOut(caller)'),
    'clicking a cross-file link highlights without panning the camera',
  );
  assert(
    diagram.includes('Highlight the link only') || diagram.includes('setSelectedLinkKey(crossLinkKey(dep))'),
    'cross-file link click sets selectedLinkKey',
  );
  assert(
    diagram.includes('suppressFileCameraRef'),
    'diagram node picks suppress auto file-centering camera jumps',
  );
  assert(
    !diagram.includes('selectDiagramNode(caller)'),
    'cross-file link click does not select caller (avoids selectedFile camera yank)',
  );
  assert(
    diagram.includes('Highlight the link only'),
    'cross-file link click documents highlight-only camera policy',
  );
  assert(diagram.includes('dragRef.current.active && !dragRef.current.moved'), 'background click clears a link only when not panning');
  assert(diagram.includes('OPEN_HAND_CURSOR') && diagram.includes('GRABBING_HAND_CURSOR'), 'diagram uses crisp open/grabbing hand cursor states');
  assert(diagram.includes('data-link-annotations="1"'), 'link markers are rendered on the diagram canvas');
  assert(diagram.includes("stroke={selected ? '#fde047' : '#f43f5e'}"), 'each link has a red horizontal marker');
  assert(diagram.includes('x1={link.tickX - 9}') && diagram.includes('x2={link.tickX + 9}'), 'link marker is a horizontal tick');
  assert(diagram.includes('a.caller.y - b.caller.y') && diagram.includes('a.dep.lineNumber - b.dep.lineNumber'), 'link ticks follow source code order from top to bottom');
  assert(!diagram.includes('linkLabelCluster'), 'link comments no longer render as a detached cluster');
  assert(diagram.includes('positionedCrossLinks'), 'link curve geometry is stable across selection changes');
  assert(diagram.includes("e.key === '+'") && diagram.includes("e.key === '-'"), 'Ctrl+plus/minus zooms the diagram');
  assert(app.includes("e.key === '+'") && app.includes('setDetailsZoom'), 'Ctrl+plus/minus also zooms the Details panel');
  assert(app.includes('transform: `scale(${detailsZoom})`'), 'details zoom is applied to the panel content');
  assert(app.includes('zoomReset ? 1'), 'Ctrl+0 resets the details zoom');
  assert(!list.includes('data-action="quick-open"'), 'sidebar no longer renders the Go button');
  assert(diagram.includes('data-region-btn'), 'diagram file regions expose collapse/close controls');
  assert(diagram.includes('Hide file (uncheck)'), 'region X unchecks the file');
  assert(diagram.includes('Collapse file'), 'region minus collapses the file');
  assert(store.includes('loadProgress'), 'store tracks file load progress for the status bar');
  assert(store.includes('readFileWithProgress') && store.includes('readBytes / Math.max(1, readTotal)'), 'load progress follows actual streamed source bytes');
  assert(app.includes('Loading {loadPct}%') || app.includes('Loading {loadPct}'), 'status bar shows load percent next to the version');
  assert(app.includes('nextDisplayedPercent'), 'status bar eases the load percent from 0 to 100');
  assert(store.includes('HYDRATE_BATCH') && store.includes('restoreSession'), 'workspace session restore is wired into the store');
  const css = fs.readFileSync(path.join(root, 'src/styles/globals.css'), 'utf8');
  const detailsPanel = fs.readFileSync(path.join(root, 'src/features/codeViewer/components/NodeDetailsPanel.tsx'), 'utf8');
  const preview = fs.readFileSync(path.join(root, 'src/components/CodePreviewPanel.tsx'), 'utf8');
  assert(css.includes('.token.comment') && css.includes('#4ade80'), 'syntax comments use the dedicated green color');
  assert(detailsPanel.includes('text-emerald-100') && preview.includes('text-emerald-50'), 'comment detail panels use the green treatment');
}

section('Smooth load percent, workspace restore, search keyword highlight');
{
  assert(nextDisplayedPercent(0, 100, 16) > 0 && nextDisplayedPercent(0, 100, 16) < 100, 'displayed load percent starts ramping instead of jumping to 100');
  assert(nextDisplayedPercent(90, 100, 16) > 90, 'displayed load percent continues toward 100');
  const snapshot = buildWorkspaceSnapshot({
    folders: ['C:/proj'],
    files: [
      { path: 'C:/proj/src/a.ts', active: true, size: 10 },
      { path: 'C:/other/solo.ts', active: false, size: 4 },
      { path: 'untitled://1', active: true, content: 'hello', encoding: 'UTF-8', format: 'custom' },
    ],
    selectedPath: 'C:/proj/src/a.ts',
  });
  assert(snapshot.folders.includes('C:/proj'), 'workspace snapshot keeps opened folders');
  assert(snapshot.activePaths.includes('C:/proj/src/a.ts'), 'workspace snapshot keeps checked files');
  assert(snapshot.extraFiles.some((f) => f.path.endsWith('solo.ts')), 'files outside opened folders are stored individually');
  assert(snapshot.untitled[0]?.content === 'hello', 'untitled buffers are stored for the next launch');
  const roundtrip = parseWorkspaceSnapshot(JSON.stringify(snapshot));
  assert(roundtrip?.selectedPath === 'C:/proj/src/a.ts', 'workspace snapshot round-trips the selected file');
  const parts = splitHighlightParts('src/util/helper.ts', 'util helper');
  assert(parts.some((p) => p.hit && p.text.toLowerCase() === 'util'), 'file search highlights a folder keyword');
  assert(parts.some((p) => p.hit && p.text.toLowerCase() === 'helper'), 'file search highlights a filename keyword');
  const palette = fs.readFileSync(path.join(root, 'src/features/quickOpen/QuickOpenPalette.tsx'), 'utf8');
  const searchBox = fs.readFileSync(path.join(root, 'src/features/search/components/SearchBox.tsx'), 'utf8');
  const preview = fs.readFileSync(path.join(root, 'src/components/CodePreviewPanel.tsx'), 'utf8');
  assert(palette.includes('splitHighlightParts(hit.name, query)'), 'Quick Open highlights the typed filename/path');
  assert(palette.includes('title={hit.path}'), 'Quick Open shows full path tooltip on hover');
  assert(palette.includes("direction: 'rtl'"), 'Quick Open prefers the end of long truncated paths');
  assert(palette.includes('min(920px,96vw)'), 'Quick Open dialog is wide enough for long paths');
  assert(searchBox.includes('splitHighlightParts(m.text, localQuery)'), 'keyword search highlights the matched text');
  assert(searchBox.includes('title={m.filePath}'), 'Ctrl+F results show full path tooltip on hover');
  assert(preview.includes("data-search-hit"), 'source view marks the current search keyword');
}

/* -------------------- Large workspace architecture guards -------------------- */
section('Large workspace lazy-load guards');
{
  const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'electron/preload.ts'), 'utf8');
  const globalTypes = fs.readFileSync(path.join(root, 'src/global.d.ts'), 'utf8');
  const store = fs.readFileSync(path.join(root, 'src/store/analysisStore.ts'), 'utf8');
  const list = fs.readFileSync(path.join(root, 'src/components/FileManager.tsx'), 'utf8');
  const diagram = fs.readFileSync(
    path.join(root, 'src/features/codeViewer/components/DiagramViewer.tsx'),
    'utf8',
  );
  const worker = fs.readFileSync(path.join(root, 'src/workers/analysisWorker.ts'), 'utf8');

  assert(main.includes("ipcMain.handle('scan-folder-metadata'"), 'main process exposes metadata-only folder scan');
  assert(preload.includes('scanFolderMetadata'), 'preload exposes metadata-only folder scan');
  assert(globalTypes.includes('scanFolderMetadata'), 'renderer types metadata-only folder scan');
  assert(store.includes('addFileMetadataBatch'), 'store registers folder metadata in one batch');
  assert(store.includes('MAX_CONCURRENT_ANALYSIS = 2'), 'analysis worker queue is bounded');
  assert(store.includes('restoreSession'), 'store restores the previous workspace on launch');
  assert(store.includes('persistSession'), 'store persists opened files and folders');
  assert(store.includes('hydrateFiles: async'), 'checking an unloaded file hydrates its source');
  assert(store.includes('window.electronAPI?.readFile(file.path)'), 'lazy selection auto-detects file encoding');
  assert(store.includes('api.readFileWithProgress') && store.includes('await api.readFile(file.path)'), 'checked files stream content while retaining automatic encoding detection');
  assert(worker.includes('self.onmessage'), 'analysis worker receives queued parse jobs');
  assert(list.includes('visibleRows') && list.includes('rowOffsets'), 'file manager renders virtualized rows');
  assert(list.includes('metadata only'), 'file manager reports unloaded metadata rows');
  assert(list.includes("from '../utils/fileTree'"), 'file manager uses nested folder tree helpers');
  assert(list.includes('INDENT_PX'), 'file manager indents nested folders like VS Code');
  assert(store.includes('matchesFolder'), 'folder checkbox activates nested descendants, not only immediate children');
  assert(fs.existsSync(path.join(root, 'src/utils/fileTree.ts')), 'file tree helper module exists');
  assert(list.includes('expandedFolders'), 'file manager tracks expanded folders instead of starting fully open');
  assert(list.includes('revealFoldersForFile'), 'file manager reveals ancestors for Quick Open');
  assert(list.includes('if (!pendingRevealPath) return'), 'diagram node clicks do not auto-expand hidden folders');
  assert(list.includes('findVisiblePathRowIndex'), 'file manager scrolls the list to the selected file path');
  assert(store.includes('openFile: async'), 'store has an atomic openFile action for Quick Open');
  assert(store.includes('pendingRevealPath'), 'store asks the sidebar to reveal an opened file');
  assert(diagram.includes('visibleNodes') && diagram.includes('visibleCodeEdges'), 'diagram culls offscreen nodes and edges');
  assert(diagram.includes('parentChildEdgeCrossesView'), 'parent-child links stay visible when their curve crosses the viewport');
  assert(
    !diagram.includes('visibleNodeIds.has(edge.sourceId) || visibleNodeIds.has(edge.targetId)'),
    'parent-child links are not dropped just because one node was culled',
  );
  assert(
    diagram.includes("files.filter((f) => f.active && f.loaded && f.format !== 'mindmap')"),
    'diagram shows every fully loaded checked file',
  );
  assert(!diagram.includes('scoped.slice(0, 64)'), 'diagram no longer caps checked files to a neighborhood subset');
  assert(store.includes('WORKER_JOB_TIMEOUT_MS'), 'analysis worker jobs time out instead of hanging');
  assert(store.includes('Failed to hydrate checked file'), 'hydrate failures are isolated per file');
  assert(
    store.includes('Fast path after checkbox hydrate') || store.includes('file.codeStructure?.length'),
    'checked files reuse hydrated structure instead of double-parsing',
  );
  assert(
    store.includes('Failed to load checked file:'),
    'checking a file loads its full content then focuses that file',
  );
  assert(!store.includes('const directPaths = ['), 'selection no longer auto-loads only a dependency neighborhood');
}

/* -------------------- Checked file loads its full structure -------------------- */
section('Checked file loads full content and structure');
{
  const store = fs.readFileSync(path.join(root, 'src/store/analysisStore.ts'), 'utf8');

  // Metadata scans guess the format from the path with empty content. Extensions outside
  // the known map guess "custom", which suppresses code-structure extraction entirely.
  assert(detectFormat('', 'legacy/report.txt') === 'custom', 'path-only guess for .txt is custom');
  assert(detectFormat('', 'legacy/default.asp') === 'aspx', 'path-only guess maps .asp to aspx');

  const jsInTxt = 'function alpha() {\n  return 1;\n}\nexport function beta() {\n  return alpha();\n}\n';
  assert(isCodeDataFormat(detectFormat(jsInTxt, 'legacy/report.txt')), '.txt with code content detects a code format');

  const txtStructure = extractCodeStructure(jsInTxt, 'legacy/report.txt', detectFormat(jsInTxt, 'legacy/report.txt'));
  const txtNames: string[] = [];
  walkBlocks(txtStructure, (b) => txtNames.push(b.name));
  assert(txtNames.includes('alpha') && txtNames.includes('beta'), 'content-detected .txt yields full structure');

  assert(store.includes('formatProvisional'), 'store tracks path-only guessed formats');
  assert(
    store.includes('const formatHint = file.formatProvisional ? undefined : file.format;'),
    'hydrate re-detects format from real content instead of reusing the path-only guess',
  );
  assert(
    store.includes('file.formatProvisional ? undefined : file.format,'),
    'selection re-detects format for metadata-only files',
  );
  assert(store.includes('formatProvisional: false'), 'resolved format clears the provisional flag');

  // Large markup must not silently stop emitting nodes partway through the file.
  const bigMarkup = `<root>\n${Array.from({ length: 6000 }, (_, i) => `  <item id="${i}">v${i}</item>`).join('\n')}\n</root>\n`;
  const markupStructure = extractCodeStructure(bigMarkup, 'big.xml', 'xml');
  let markupNodes = 0;
  walkBlocks(markupStructure, () => markupNodes++);
  assert(markupNodes > 5000, `large markup keeps emitting past the old 5000-node cap (got ${markupNodes})`);
  const lastItem = bigMarkup.split(/\r?\n/).length;
  assert(markupStructure[0].endLine >= lastItem - 1, 'markup file root spans the whole file');
}

/* -------------------- Diagram culling / startup panel behaviour -------------------- */
section('Stable diagram culling and manual-open startup');
{
  const diagram = fs.readFileSync(path.join(root, 'src/features/codeViewer/components/DiagramViewer.tsx'), 'utf8');
  const store = fs.readFileSync(path.join(root, 'src/store/analysisStore.ts'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  const panel = fs.readFileSync(path.join(root, 'src/components/CodePreviewPanel.tsx'), 'utf8');
  const resizable = fs.readFileSync(path.join(root, 'src/shared/hooks/useResizable.tsx'), 'utf8');
  const searchBox = fs.readFileSync(path.join(root, 'src/features/search/components/SearchBox.tsx'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'electron/preload.ts'), 'utf8');

  // The pan/zoom container mounts after early-return branches, so a mount effect would
  // measure a null ref once and leave the viewport at 0x0 forever.
  assert(diagram.includes('ref={attachContainer}'), 'diagram measures its viewport through a callback ref');
  assert(
    !/const el = containerRef\.current;\s*\n\s*if \(!el\) return;\s*\n\s*const sync/.test(diagram),
    'diagram no longer measures the viewport in a one-shot mount effect',
  );
  assert(
    diagram.includes('if (!(viewport.width > 0 && viewport.height > 0))'),
    'culling is skipped until the viewport has been measured',
  );
  assert(
    /visibleRegions: regions,\s*\n\s*};/.test(diagram),
    'unmeasured viewport renders every region instead of hiding them',
  );
  assert(
    /\}, \[laidOutCode, regions, visibleWorld, viewport\]\);/.test(diagram),
    'culling recomputes when the measured viewport changes',
  );

  // Opening a folder must stay metadata-only.
  const batchStart = store.indexOf('addFileMetadataBatch: async');
  assert(batchStart > 0, 'addFileMetadataBatch implementation found');
  const batchBody = store.slice(batchStart, store.indexOf('\n  },', batchStart));
  assert(!batchBody.includes('setSelectedFile'), 'folder import does not auto-open any file');
  assert(!batchBody.includes('active: true'), 'folder import does not auto-check any file');
  assert(batchBody.includes('Import stays metadata-only'), 'folder import records the metadata-only intent');
  assert(store.includes('toggleFileActive'), 'files still become active through an explicit check');

  // Details panel is hidden until the user asks for it.
  assert(
    app.includes("usePanelWidth('codemap-right-w', 340, 48, true)"),
    'details panel starts collapsed on launch',
  );
  assert(resizable.includes('initialCollapsed = false'), 'panel hook supports a collapsed default');
  assert(
    app.includes('if (selectedNode) right.setCollapsed(false);'),
    'clicking a node opens the details panel',
  );
  assert(
    app.includes("e.key.toLowerCase() === 'f'") && app.includes('setOpenSearchSignal((n) => n + 1)'),
    'Ctrl+F opens the collapsed details panel',
  );
  assert(
    app.includes("addEventListener('keydown', handleKeyDown, true)"),
    'Ctrl+F is captured globally so it works from any focus target',
  );
  assert(
    app.includes('clearDetailsView') && app.includes('hadActiveRef'),
    'unchecking the last file clears Details and collapses it into the toolbar',
  );
  assert(
    panel.includes('if (openSearchSignal > 0) summonSearch();'),
    'details panel opens search when summoned by Ctrl+F',
  );
  assert(
    panel.includes('focusSelectSignal={searchFocusTick}'),
    'repeat Ctrl+F focuses the search box and selects the query text',
  );
  assert(
    searchBox.includes('focusSelectSignal') && searchBox.includes('el.select()'),
    'search input selects all text so the next keyword can be pasted with Ctrl+V',
  );
  assert(store.includes('clearDetailsView:'), 'store exposes clearDetailsView for empty checkbox state');
  assert(
    main.includes('export-diagram-dialog') && main.includes('export-diagram-write'),
    'export shows a save dialog and supports writing SVG/PNG/HTML',
  );
  assert(
    main.includes('SVG Vector (insert in Word / Excel / PowerPoint)'),
    'export dialog lists SVG as an Office-friendly vector format',
  );
  assert(preload.includes('exportDiagramDialog'), 'preload exposes multi-format diagram export');
  assert(
    main.includes('clipboard-write-svg') && preload.includes('clipboardWriteSvg'),
    'IPC supports writing SVG vector to the system clipboard for Excel paste',
  );
  assert(
    !main.includes('clipboard-write-image') || main.includes('clipboard-write-svg'),
    'clipboard IPC prefers SVG vector over PNG raster',
  );
  assert(
    fs.existsSync(path.join(root, 'electron/clipboardSvg.ts')),
    'electron clipboardSvg helper writes vector formats',
  );
}

/* -------------------- New untitled buffer stays editable -------------------- */
section('Untitled buffer keeps the New file editor mounted');
{
  const store = fs.readFileSync(path.join(root, 'src/store/analysisStore.ts'), 'utf8');
  assert(
    /selectedNode: path\.startsWith\('untitled:\/\/'\) \? null :/.test(store),
    'replaceFileContent does not auto-select a node for untitled buffers',
  );

  const panel = fs.readFileSync(path.join(root, 'src/components/CodePreviewPanel.tsx'), 'utf8');
  assert(
    panel.includes("const isUntitledEditor = !selectedNode && !!selectedFile?.path.startsWith('untitled://')"),
    'New file editor is keyed off untitled path, not empty content',
  );
  assert(panel.includes('value={untitledDraft}'), 'New file textarea is controlled so typing persists');

  const manager = fs.readFileSync(path.join(root, 'src/components/FileManager.tsx'), 'utf8');
  const guarded = manager.match(/if \(loading\) return;/g) || [];
  assert(guarded.length >= 3, 'New / File / Folder actions all guard against overlapping runs');
  assert(manager.includes('const handleNewFile = async () =>'), 'New button clears its busy state after creating');
}

/* -------------------- XML element outline -------------------- */
section('XML element outline (real spans + full body)');
{
  const xmlPath = path.join(fixtures, 'feed.xml');
  const xml = fs.readFileSync(xmlPath, 'utf8');
  const blocks = extractCodeStructure(xml, xmlPath, 'xml');
  assert(blocks[0]?.type === 'file', 'xml file root');
  assert((blocks[0].body || '').includes('<feed>'), 'xml root body is full file');
  let title: ReturnType<typeof extractCodeStructure>[0] | undefined;
  let item: typeof title;
  walkBlocks(blocks, (b) => {
    if (b.name === '<title>' || b.name === '<title') title = b;
    if (b.name === '<item#1>' || b.name === '<item>') {
      if (!item || (b.children || []).length > (item.children || []).length) item = b;
    }
  });
  // title may be nested under feed
  walkBlocks(blocks, (b) => {
    if (/^<title>/i.test(b.name)) title = b;
    if (/^<item#1>/i.test(b.name) || (b.name === '<item>' && b.startLine === 4)) item = b;
  });
  assert(!!title, 'xml has <title> element');
  assert(!!title && title.startLine === 3 && title.endLine === 3, 'title real line span L3');
  assert(!!title && (title.body || '').includes('CodeMap Feed'), 'title body has text');
  assert(!!item && (item.children || []).length >= 2, 'item has child elements');
  assert(isCodeDataFormat('xml'), 'xml is code-structure format');
}

section('XML node source stays inside its own element');
{
  const xml = `<?xml version="1.0"?>
<root>
  <Info>
    <note>hello-info</note>
  </Info>
  <ConditionReferences>
    <target desc="value > 0" name="SearchTarget"/>
    <target name="SearchValue"/>
  </ConditionReferences>
</root>
`;
  const blocks = extractCodeStructure(xml, 'C:/app/config.xml', 'xml');
  let info: CodeBlock | undefined;
  let target: CodeBlock | undefined;
  const walk = (nodes: CodeBlock[]) => {
    for (const b of nodes) {
      if (/^<Info>/i.test(b.name)) info = b;
      if (/SearchTarget/i.test(b.name)) target = b;
      if (b.children) walk(b.children);
    }
  };
  walk(blocks);
  assert(!!info, 'xml <Info> node found');
  assert(!!target, 'xml <target SearchTarget> node found');
  const infoSrc = resolveNodeFullSource(info!, xml);
  assert(infoSrc.text.includes('<Info>'), 'Info source has opening tag');
  assert(infoSrc.text.includes('hello-info'), 'Info source has its child text');
  assert(!infoSrc.text.includes('ConditionReferences'), 'Info source excludes sibling section');
  assert(!infoSrc.text.includes('SearchTarget'), 'Info source excludes later targets');
  const tgtSrc = resolveNodeFullSource(target!, xml);
  assert(tgtSrc.text.includes('SearchTarget'), 'target source has SearchTarget');
  assert(tgtSrc.text.includes('value > 0'), 'target source keeps quoted greater-than');
  assert(!tgtSrc.text.includes('hello-info'), 'target source excludes Info content');
  assert(!tgtSrc.text.includes('SearchValue'), 'target source excludes sibling target');
}

/* -------------------- Full source includes comment above -------------------- */
section('Details source includes comment above node');
{
  const src = `// greeting helper
// keeps name
function greet(name) {
  return name;
}
`;
  const blocks = extractCodeStructure(src, 'C:/app/greet.js', 'js');
  let greet: CodeBlock | undefined;
  walkBlocks(blocks, (b) => {
    if (b.name === 'greet' && b.type === 'function') greet = b;
  });
  assert(!!greet, 'greet function found');
  const full = resolveNodeFullSource(greet!, src);
  assert(full.startLine === 1, 'source starts at comment line 1');
  assert(full.text.includes('// greeting helper'), 'full source includes comment lines');
  assert(full.text.includes('function greet'), 'full source includes function');
  assert((greet!.body || '').includes('function greet'), 'body has function');
  // Truncated body must not win over file slice
  const truncated = { ...greet!, body: 'function greet(name) {' };
  const full2 = resolveNodeFullSource(truncated, src);
  assert(full2.text.includes('return name'), 'file slice preferred over truncated body');
}

/* -------------------- ASPX markup + meaningful nodes -------------------- */
section('ASPX markup + meaningful nodes');
{
  const sample = `<%@ Page Language="C#" Inherits="App.PageBase" %>
<!-- #INCLUDE VIRTUAL="/inc/header.aspx" -->
<%
executePreProcess();
%>
<html>
<body>
<script language="JavaScript">
function switchDisp(objName) {
  var x = 1;
}
</script>
<style type="text/css">
.foo { color: red; }
</style>
<asp:Button ID="btnSave" runat="server" OnClick="Foo" Text="Save" />
</body>
</html>
`;
  const blocks = extractCodeStructure(sample, 'C:/pages/demo.aspx', 'aspx');
  assert(blocks[0]?.type === 'file', 'aspx file root');
  let hasDirective = false;
  let hasInclude = false;
  let hasButton = false;
  let hasSwitch = false;
  let hasPre = false;
  let genericCode = false;
  walkBlocks(blocks, (b) => {
    if (/^@Page/.test(b.name)) hasDirective = true;
    if (/^#INCLUDE/.test(b.name)) hasInclude = true;
    if (/asp:Button/i.test(b.name) || /Button#btnSave/i.test(b.name)) hasButton = true;
    if (b.name === 'switchDisp') hasSwitch = true;
    if (/executePreProcess/.test(b.name)) hasPre = true;
    if (/<% code L\d+ %>/.test(b.name)) genericCode = true;
  });
  assert(hasDirective, 'aspx captures @Page directive');
  assert(hasInclude, 'aspx captures #INCLUDE');
  assert(hasPre, 'aspx names executePreProcess() island');
  assert(hasSwitch, 'aspx nests JS switchDisp under script');
  assert(hasButton, 'aspx captures asp:Button');
  assert(!genericCode, 'aspx has no generic <% code L%> labels');
  assert(detectExtractLanguage('demo.aspx', 'aspx') === 'aspx', 'aspx extract lang');
}

/* -------------------- ASPX fixture if present -------------------- */
section('ASPX fixture extract');
{
  const aspxPath = path.join(fixtures, '4204', 'product_left_result.aspx');
  if (fs.existsSync(aspxPath)) {
    const buf = fs.readFileSync(aspxPath);
    const text = iconv.decode(buf, 'cp932');
    const blocks = extractCodeStructure(text, aspxPath, 'aspx');
    assert(blocks[0]?.type === 'file', 'aspx file root');
    assert((blocks[0].endLine || 0) > 1, 'aspx has lines');
  } else {
    assert(true, 'aspx fixture skipped (missing)');
  }
}

section('Add files without dropping XSL, Vietnamese glyphs, quieter idle links');
{
  assert(isSupportedSourceFile('transform.xsl'), 'folder scan keeps .xsl files');
  assert(isSupportedSourceFile('skin.xslt'), 'folder scan keeps .xslt files');
  assert(isSupportedSourceFile('web.config'), 'folder scan keeps .config files');
  assert(isSupportedSourceFile('Site.master'), 'folder scan keeps .master files');
  const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
  const list = fs.readFileSync(path.join(root, 'src/components/FileManager.tsx'), 'utf8');
  const diagram = fs.readFileSync(path.join(root, 'src/features/codeViewer/components/DiagramViewer.tsx'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/styles/globals.css'), 'utf8');
  const selector = fs.readFileSync(path.join(root, 'src/components/EncodingSelector.tsx'), 'utf8');
  assert(main.includes("'openFile', 'multiSelections'"), 'file dialog allows selecting multiple files');
  assert(main.includes('FILE_DIALOG_FILTERS'), 'file dialog uses the shared supported-extension list');
  assert(list.includes('for (const filePath of result.filePaths)'), 'Add File imports every selected path, not only the first');
  const xsl = extractCodeStructure(
    '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:template match="/"><root/></xsl:template></xsl:stylesheet>\n',
    'C:/app/transform.xsl',
    'xml',
  );
  assert(xsl[0]?.type === 'file', 'xsl file root');
  assert(detectExtractLanguage('transform.xsl', detectFormat('', 'transform.xsl')) === 'xml', 'xsl uses the XML extractor');
  assert(detectFormat('', 'web.config') === 'xml', 'web.config is treated as XML');
  assert(css.includes('"Noto Sans"') && css.includes('vietnamese-400'), 'UI font stack prefers Noto Sans so Vietnamese glyphs render');
  assert(selector.includes('Windows-1258'), 'encoding dropdown includes Vietnamese Windows-1258');
  assert(diagram.includes("stroke: '#b45309'"), 'idle call links use a darker amber');
  assert(diagram.includes("stroke: '#0369a1'"), 'idle include links use a darker sky');
  assert(diagram.includes("stroke: '#047857'"), 'idle resource links use a darker green');
  assert(diagram.includes("stroke: '#6d28d9'"), 'idle reference links use a darker violet');
}

section('Keep parent-child links, scroll to path, show file location');
{
  const diagram = fs.readFileSync(path.join(root, 'src/features/codeViewer/components/DiagramViewer.tsx'), 'utf8');
  const preview = fs.readFileSync(path.join(root, 'src/components/CodePreviewPanel.tsx'), 'utf8');
  const details = fs.readFileSync(path.join(root, 'src/features/codeViewer/components/NodeDetailsPanel.tsx'), 'utf8');
  assert(diagram.includes('parentChildEdgeCrossesView'), 'parent-child edges use viewport-crossing instead of endpoint culling');
  assert(diagram.includes('vectorEffect="non-scaling-stroke"'), 'parent-child strokes stay visible while zooming');
  assert(diagram.includes('displayFilePath(r.filePath)'), 'each file region shows the full path');
  assert(diagram.includes('stickyY'), 'file path stays at the top of the visible file region');
  assert(preview.includes('data-file-path="1"') && preview.includes('detailsFilePath'), 'Details header shows the file path');
  assert(details.includes('displayFilePath(String(node.file'), 'node details include the file path');
}

section('Keep inner content after Ctrl+F then selecting parent');
{
  const diagram = fs.readFileSync(path.join(root, 'src/features/codeViewer/components/DiagramViewer.tsx'), 'utf8');
  const preview = fs.readFileSync(path.join(root, 'src/components/CodePreviewPanel.tsx'), 'utf8');
  const store = fs.readFileSync(path.join(root, 'src/store/analysisStore.ts'), 'utf8');
  assert(diagram.includes('translate(14, ${NODE_H / 2})'), 'expand/collapse control sits on the left, away from the child-facing edge');
  assert(!diagram.includes('translate(${node.w - 18}, ${NODE_H / 2})'), 'expand/collapse control is no longer on the child-facing right edge');
  assert(diagram.includes('const selectDiagramNode'), 'selecting a diagram node goes through a dedicated helper');
  assert(diagram.includes('expandNode(node.id)'), 'selecting a parent keeps that node expanded so children stay visible');
  assert(diagram.includes('userPickRef'), 'a later parent click is not overwritten by the search jump timer');
  assert(diagram.includes('if (userPickRef.current) return'), 'search jump skips setSelectedNode after the user picked another node');
  assert(diagram.includes('Layout not ready yet'), 'Ctrl+F retries pan when diagram layout is not ready yet');
  assert(diagram.includes('laidOutCode, allNodeIds'), 'Ctrl+F pan retries when laidOutCode arrives');
  assert(
    diagram.includes('Unchecking / closing a region must never expand others') ||
      diagram.includes('Removals / structure refreshes: do not touch expand state'),
    'checking more files no longer resets the camera away from the jumped node',
  );
  assert(diagram.includes('uncheckFileRegion'), 'diagram X button unchecks the file instead of expanding others');
  assert(diagram.includes('pruneFilePaths'), 'unchecking a file prunes expand state for that file only');
  assert(diagram.includes('buildFullExportModel') && diagram.includes('buildDiagramExportSvg'), 'export builds a full vector diagram with nodes and links');
  assert(diagram.includes('exportPickerOpen'), 'download asks which checked files to include');
  assert(diagram.includes("focusKey = `file|${selectedFile.path}`"), 'Quick Open / file select centers the diagram on that file region');
  assert(
    diagram.includes('suppressFileCameraRef.current = true'),
    'node/link interaction marks suppress before changing selection',
  );
  assert(
    diagram.includes('skip next auto-center') || diagram.includes('suppressFileCameraRef.current = false'),
    'suppressed file-center is consumed once so layout refresh does not re-jump',
  );
  assert(preview.includes('exactNode: true'), 'search auto-scroll only runs for the matched node, not its parent');
  assert(!preview.includes('markKeywordInElement'), 'Details does not mutate Prism DOM for search keywords');
  assert(preview.includes('key={`${block.id}:${sourceStartLine}:${block.endLine}`}'), 'source highlighter remounts when switching parent/child nodes');
  assert(preview.includes('wrapLines={sourceLines.length <= 2000}'), 'large parent source does not wrap every line (avoids Prism crash)');
  assert(fs.readFileSync(path.join(root, 'src/index.tsx'), 'utf8').includes('AppErrorBoundary'), 'renderer keeps an error boundary so a panel throw cannot blank the window');
  assert(fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8').includes('transform: `scale(${detailsZoom})`'), 'details zoom uses transform scale instead of CSS zoom overlay');
  assert(store.includes('function normalizeSelectedNode'), 'selected nodes are resolved back to the canonical code block');
  assert(store.includes('id: `${file.path}::${canonical.id}`'), 'canonical selection keeps a prefixed id for diagram highlight');
}

section('Mind map (MindMup-style) MVP');
{
  const doc = createEmptyMindMap('Root');
  assert(doc.kind === 'codemap-mindmap', 'mind map doc has codemap kind');
  const raw = serializeMindMap(doc);
  assert(parseMindMap(raw)?.root.text === 'Root', 'mind map round-trips through JSON');
  const withChild = addChild(doc, doc.root.id, 'Child');
  assert(!!withChild && withChild.doc.root.children.length === 1, 'Tab-equivalent addChild creates a child');
  const withSib = addSibling(withChild!.doc, withChild!.nodeId, 'Sibling');
  assert(!!withSib && withSib.doc.root.children.length === 2, 'Enter-equivalent addSibling creates a sibling');
  const laid = layoutMindMap(withSib!.doc.root);
  assert(laid.length === 3, 'layout places root + 2 children');
  assert(laid.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)), 'layout assigns coordinates');
  const long = updateNode(withSib!.doc, withSib!.doc.root.id, { text: 'Very long central idea title text' });
  const laidLong = layoutMindMap(long!.root);
  const short = layoutMindMap(withSib!.doc.root).find((n) => n.id === withSib!.doc.root.id)!;
  const longNode = laidLong.find((n) => n.id === withSib!.doc.root.id)!;
  assert(longNode.w > short.w, 'node width auto-grows with longer text');
  const snapped = snapNodePosition(100, 100, 80, 40, [{ x: 200, y: 108, w: 80, h: 40 }], 10);
  assert(Math.abs(snapped.y - 108) < 0.01, 'snap aligns to horizontal neighbor');
  assert(snapped.guides.some((g) => g.orient === 'h'), 'snap emits a horizontal guide');
  const aligned = alignBoxes(
    [
      { id: 'a', x: 10, y: 10, w: 40, h: 20 },
      { id: 'b', x: 80, y: 50, w: 40, h: 20 },
    ],
    'left',
  );
  assert(aligned.a.x === 10 && aligned.b.x === 10, 'align left docks both boxes to min X');
  const rangeIds = nodesInRange(laidLong, laidLong[0].id, laidLong[laidLong.length - 1].id);
  assert(rangeIds.length >= 2, 'shift-range select covers nodes in bbox');
  const nav = nearestNodeInDirection(laid, withSib!.doc.root.id, 'ArrowRight');
  assert(!!nav, 'arrow navigation finds a rightward neighbor');
  const exportSvg = buildDiagramExportSvg(
    { nodes: [], edges: [], regions: [], crossLinks: [] },
    { background: '#e8eef4' },
  ).svg;
  assert(exportSvg.includes('fill="#e8eef4"'), 'export SVG background follows provided theme color');
  const multi = snapshotExactLayout(withSib!.doc, laid, { id: withSib!.doc.root.id, text: 'Line1\nLine2' });
  assert(multi.root.text.includes('\n'), 'snapshotExactLayout keeps explicit newlines in node text');
  assert(multi.root.x != null && multi.root.y != null, 'snapshotExactLayout freezes node positions');
  const multiExport = buildDiagramExportSvg(
    {
      nodes: [
        {
          id: 'm1',
          x: 0,
          y: 0,
          w: 120,
          h: 56,
          name: 'Line1\nLine2',
          subtitle: '',
          color: '#111',
          fill: '#111',
          textColor: '#fff',
          preserveLineBreaks: true,
          filePath: 'x.mup',
        },
      ],
      edges: [],
      regions: [],
      crossLinks: [],
    },
    { background: '#fff' },
  ).svg;
  assert(multiExport.includes('Line1') && multiExport.includes('Line2'), 'export keeps multiline node text as separate lines');
  assert(!multiExport.includes('Line1 Line2'), 'export does not collapse multiline into one wrapped line');
  const canvasSrc = fs.readFileSync(path.join(root, 'src/features/mindmap/MindMapCanvas.tsx'), 'utf8');
  assert(canvasSrc.includes('var(--cm-diagram-bg0)'), 'mind map canvas uses app theme diagram background');
  assert(canvasSrc.includes('data-mind-resize'), 'mind map supports manual node resize handle');
  assert(canvasSrc.includes('snapNodePosition'), 'mind map snaps dragged nodes to guides');
  assert(canvasSrc.includes('kind: \'marquee\'') || canvasSrc.includes('kind: "marquee"'), 'mind map supports marquee selection');
  assert(canvasSrc.includes('e.altKey') && canvasSrc.includes("kind: 'marquee'"), 'Alt-drag starts marquee selection');
  assert(canvasSrc.includes('e.shiftKey') && canvasSrc.includes('horizontal'), 'Shift+scroll pans horizontally');
  assert(canvasSrc.includes('Shift+Enter') || canvasSrc.includes('!e.shiftKey'), 'Enter finishes edit and Shift+Enter newlines');
  assert(canvasSrc.includes('startEdit(n, e.clientX, e.clientY)'), 'double-click edits at the clicked caret position');
  assert(canvasSrc.includes('applyAlign'), 'mind map exposes align/distribute tools');
  assert(canvasSrc.includes('nearestNodeInDirection'), 'mind map supports arrow-key navigation');
  assert(canvasSrc.includes('readThemeBg') || canvasSrc.includes('--cm-diagram-bg1'), 'mind map export uses app theme background');
  assert(canvasSrc.includes('snapshotExactLayout'), 'mind map freezes layout on edit/save');
  assert(canvasSrc.includes('Find in nodes') && canvasSrc.includes("key.toLowerCase() === 'f'"), 'mind map Ctrl+F finds node text');
  assert(canvasSrc.includes("key.toLowerCase() === 'a'"), 'mind map Ctrl+A selects all nodes');
  assert(!canvasSrc.includes('Marquee select'), 'mind map header no longer shows the long shortcut hint');
  assert(canvasSrc.includes('onDoubleClick'), 'mind map edits text on double-click');
  assert(canvasSrc.includes('distanceGuidesAround') && canvasSrc.includes('snapNodeSize'), 'resize/move shows Figma-like distance guides');
  assert(canvasSrc.includes('onCopy') && canvasSrc.includes('onCut') && canvasSrc.includes('onPaste'), 'mind map supports copy/cut/paste');
  assert(canvasSrc.includes('onInsertBefore') && canvasSrc.includes('onInsertAfter') && canvasSrc.includes('onSmartBeautify'), 'mind map supports insert before/after and smart beautify');
  assert(canvasSrc.includes('onContextMenu') && canvasSrc.includes('Insert before'), 'right-click opens insert before/after menu');
  assert(!canvasSrc.includes('Ctrl+Shift++'), 'mind map no longer binds Ctrl+Shift++ for insert (avoids Details zoom conflict)');
  assert(canvasSrc.includes('seedText') || canvasSrc.includes('startEdit(selected, undefined, undefined, e.key)'), 'typing a key edits the selected node immediately');
  assert(canvasSrc.includes('copyMapToClipboard') && canvasSrc.includes('clipboardWriteSvg'), 'Copy button writes map SVG to system clipboard for Excel');
  assert(canvasSrc.includes('buildSvgClipboardPayload'), 'Copy builds SVG clipboard payload (not PNG raster)');
  assert(canvasSrc.includes('CheckCircle2') && canvasSrc.includes('copyToast'), 'Copy shows a success toast with icon');
  assert(!canvasSrc.includes('clipboardWriteImage'), 'Copy no longer uses PNG image clipboard');
  assert(canvasSrc.includes('addChildSmart'), 'adding nodes uses smart branch spacing');
  assert(canvasSrc.includes('pasteNodesReplace'), 'Ctrl+V replaces from the selected node');
  assert(canvasSrc.includes('deleteNodesSmart'), 'delete reflows parents to stay centered');
  assert(canvasSrc.includes('reflowBranchAndAncestors'), 'add/delete push sibling clusters via ancestor reflow');
  {
    const base = createEmptyMindMap('Root');
    const a = addChildSmart(base, base.root.id, 'A');
    const b = addChildSmart(a!.doc, a!.nodeId, 'B');
    const cut = cutNodesPromoteChildren(b!.doc, [a!.nodeId]);
    assert(!!cut && cut.doc.root.children.some((c) => c.text === 'B'), 'cut promotes child to reconnect with parent');
    assert(cut!.cut.length === 1 && cut!.cut[0].text === 'A', 'cut clipboard keeps the removed node');
    // Rebuild a small tree: Root -> [First, Second]
    let tree = createEmptyMindMap('Root');
    const first = addChildSmart(tree, tree.root.id, 'First');
    tree = first!.doc;
    const second = addSiblingSmart(tree, first!.nodeId, 'Second');
    tree = second!.doc;
    const ins = insertBeforeSmart(tree, second!.nodeId, 'Before');
    assert(
      !!ins &&
        ins.doc.root.children.map((c) => c.text).join(',') === 'First,Before' &&
        ins.doc.root.children[1].children[0]?.text === 'Second',
      'insert-before places a node between parent and target',
    );
    const empty = createEmptyMindMap('Root');
    const wrapRoot = insertBeforeSmart(empty, empty.root.id, 'Parent');
    assert(
      !!wrapRoot && wrapRoot.doc.root.text === 'Parent' && wrapRoot.doc.root.children[0]?.text === 'Root',
      'insert-before on first/root wraps with a new parent',
    );
    const after = insertAfterSmart(ins!.doc, first!.nodeId, 'After');
    assert(
      !!after && after.doc.root.children.map((c) => c.text).includes('After'),
      'insert-after adds a sibling after the target with reflow',
    );
    const pretty = smartBeautifyLayout(ins!.doc);
    assert(pretty.root.children.length >= 2, 'smart beautify keeps the tree intact');
    const dists = distanceGuidesAround(
      { id: 's', x: 100, y: 100, w: 40, h: 30 },
      [{ id: 'o', x: 160, y: 100, w: 40, h: 30 }],
    );
    assert(dists.some((d) => d.label === '20'), 'distance guides report gap between nearby nodes');
    const sized = snapNodeSize(0, 0, 100, 50, [{ x: 108, y: 0, w: 40, h: 80 }], 10);
    assert(Math.abs(sized.w - 108) < 0.01 && sized.guides.some((g) => g.orient === 'v'), 'resize snap can align to neighbor edges');

    // Delete re-centers remaining siblings under parent.
    let t2 = createEmptyMindMap('Root');
    const c1 = addChildSmart(t2, t2.root.id, 'C1');
    t2 = c1!.doc;
    const c2 = addSiblingSmart(t2, c1!.nodeId, 'C2');
    t2 = c2!.doc;
    const c3 = addSiblingSmart(t2, c2!.nodeId, 'C3');
    t2 = c3!.doc;
    const afterDel = deleteNodesSmart(t2, [c2!.nodeId]);
    assert(!!afterDel && afterDel.root.children.length === 2, 'delete removes a node and keeps siblings');
    const laidDel = layoutMindMap(afterDel!.root);
    const rootLaid = laidDel.find((n) => n.id === afterDel!.root.id)!;
    const kidsLaid = laidDel.filter((n) => n.parentId === afterDel!.root.id);
    const midKids = (Math.min(...kidsLaid.map((k) => k.y)) + Math.max(...kidsLaid.map((k) => k.y + k.h))) / 2;
    assert(Math.abs(rootLaid.y + rootLaid.h / 2 - midKids) < 2, 'after delete parent stays centered on remaining children');

    // Paste replaces selected node at that slot.
    let t3 = createEmptyMindMap('Root');
    const x = addChildSmart(t3, t3.root.id, 'X');
    t3 = x!.doc;
    const y = addSiblingSmart(t3, x!.nodeId, 'Y');
    t3 = y!.doc;
    const clip = cloneSelectionSubtrees(t3.root, [x!.nodeId]);
    assert(clip.length === 1 && clip[0].text === 'X' && clip[0].color != null, 'copy keeps visual properties of the node');
    const pasted = pasteNodesReplace(t3, y!.nodeId, clip);
    assert(!!pasted && pasted.doc.root.children.map((c) => c.text).join(',') === 'X,X', 'paste replaces the selected node in place');
  }
  const removed = deleteNode(withSib!.doc, withSib!.nodeId);
  assert(!!removed && removed.root.children.length === 1, 'delete removes a non-root node');
  const fm = fs.readFileSync(path.join(root, 'src/components/FileManager.tsx'), 'utf8');
  const storeMm = fs.readFileSync(path.join(root, 'src/store/analysisStore.ts'), 'utf8');
  const diagramMm = fs.readFileSync(path.join(root, 'src/features/codeViewer/components/DiagramViewer.tsx'), 'utf8');
  assert(fm.includes('handleNewMindMap') && fm.includes('Mind map'), 'New menu offers Mind map');
  assert(storeMm.includes('createUntitledMindMap'), 'store can create an untitled mind map');
  assert(diagramMm.includes('MindMapCanvas'), 'diagram center hosts the mind map editor');
  assert(fs.readFileSync(path.join(root, 'src/parser/formatParser.ts'), 'utf8').includes("'mindmap'"), 'mindmap is a detected format');
}

section('SVG clipboard payload (vector for Excel)');
{
  const sample = buildDiagramExportSvg(
    {
      nodes: [
        {
          id: 'a',
          x: 0,
          y: 0,
          w: 80,
          h: 36,
          name: 'A',
          subtitle: '',
          color: '#4ade80',
          fill: '#4ade80',
          textColor: '#111',
          preserveLineBreaks: true,
          filePath: 'x.mup',
        },
      ],
      edges: [],
      regions: [],
      crossLinks: [],
    },
    { background: '#fff' },
  ).svg;
  const payload = buildSvgClipboardPayload(sample);
  assert(payload.svg.includes('<svg'), 'clipboard payload text is SVG XML');
  assert(payload.html.includes('<!--StartFragment-->') && payload.html.includes('<svg'), 'clipboard HTML wraps SVG fragment');
  assert(buildSvgClipboardHtml(sample).includes('<rect') || buildSvgClipboardHtml(sample).includes('<svg'), 'clipboard HTML keeps vector elements');
  assert(clipboardHasSvgFormat(['text/plain', 'HTML Format', 'image/svg+xml']), 'detects SVG on clipboard format list');
  assert(!clipboardHasRasterFormat(['text/plain', 'HTML Format', 'image/svg+xml']), 'no false raster detection for SVG-only clipboard');
  assert(clipboardHasRasterFormat(['PNG', 'CF_DIB']), 'detects raster formats when present');
  assert(!payload.svg.includes('data:image/png'), 'clipboard payload is not a PNG data URI');
}

runAsyncSuites()
  .then(() => {
    console.log(`\n=== Result: ${passed} passed, ${failed} failed ===\n`);
    if (failures.length) {
      console.error('Failures:');
      for (const f of failures) console.error(' -', f);
    }
    process.exit(failed > 0 ? 1 : 0);
  })
  .catch((err) => {
    console.error('ASYNC FAIL:', err);
    process.exit(1);
  });

