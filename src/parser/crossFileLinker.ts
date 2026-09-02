import { CodeBlock, extractCodeStructure } from '../utils/codeExtractor';

export type DependencyKind = 'import' | 'include' | 'call' | 'resource' | 'reference' | 'anchor';

export type MissingReason = 'inactive_target' | 'path_unresolved' | 'no_path_link';

export interface FileDependency {
  from: string;
  to: string;
  functionName: string;
  /** Caller function/method/node name when type === 'call' (also filled for path refs) */
  fromFunction?: string;
  fromNodeId?: string;
  toNodeId?: string;
  lineNumber: number;
  definedLine?: number;
  type: DependencyKind;
  status: 'resolved' | 'missing';
  reason?: MissingReason;
}

function norm(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+/g, '/');
}

function dirname(p: string): string {
  const n = norm(p);
  const i = n.lastIndexOf('/');
  return i >= 0 ? n.slice(0, i) : '';
}

function basename(p: string): string {
  const n = norm(p);
  const i = n.lastIndexOf('/');
  return i >= 0 ? n.slice(i + 1) : n;
}

function resolveRelative(baseDir: string, relative: string): string {
  const parts = baseDir ? baseDir.split('/').filter(Boolean) : [];
  for (const seg of relative.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

const FILE_EXTS = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.cs',
  '.vb',
  '.java',
  '.aspx',
  '.aspx.cs',
  '.ascx',
  '.ashx',
  '.asmx',
  '.asax',
  '.asp',
  '.master',
  '.cshtml',
  '.py',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.less',
  '.xml',
  '.xsl',
  '.xslt',
  '.xsd',
  '.dtd',
  '.json',
  '.jsonc',
  '.config',
  '.resx',
  '.sitemap',
  '.wsdl',
  '.bat',
  '.cmd',
  '.ps1',
  '.psm1',
  '.sh',
  '.bash',
  '.zsh',
  '.sql',
  '.md',
  '.txt',
  '.csv',
  '.tsv',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.ico',
  '.woff',
  '.woff2',
];

function isRemoteOrAnchor(ref: string): boolean {
  return /^(https?:|data:|javascript:|mailto:|#)/i.test(ref.trim());
}

/**
 * Strict path resolve: only match when the reference path points at a loaded file
 * (relative to the referencing file, or exact/suffix path with directories).
 * Bare basenames alone are NOT enough unless they resolve in the same folder.
 */
export function resolvePathReference(
  refRaw: string,
  fromFile: string,
  loadedPaths: string[],
): string | null {
  let ref = refRaw.trim().replace(/^["']|["']$/g, '');
  if (!ref) return null;
  if (isRemoteOrAnchor(ref)) return null;
  // Strip ASP.NET virtual prefix / query / fragment
  ref = ref.replace(/^~\//, '/').replace(/^\.\//, './');
  ref = ref.split('?')[0].split('#')[0].trim();
  if (!ref) return null;

  // Namespaces (using System.Foo) are not file paths
  if (
    /^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)+$/.test(ref) &&
    !ref.includes('/') &&
    !ref.includes('\\') &&
    !/\.\w{1,5}$/.test(ref)
  ) {
    return null;
  }

  const from = norm(fromFile);
  const fromDir = dirname(from);
  const candidates = new Set<string>();

  const add = (p: string) => {
    const n = norm(p).replace(/^\//, '');
    if (n) candidates.add(n);
  };

  if (ref.startsWith('/') || ref.startsWith('~/')) {
    add(ref.replace(/^~\//, '').replace(/^\//, ''));
  } else if (ref.startsWith('.')) {
    add(resolveRelative(fromDir, ref));
  } else if (ref.includes('/') || ref.includes('\\')) {
    add(resolveRelative(fromDir, ref));
    add(ref);
  } else {
    // Bare filename -> only same-directory neighbor
    add(fromDir ? `${fromDir}/${ref}` : ref);
  }

  for (const loaded of loadedPaths) {
    if (loaded === fromFile) continue;
    const fp = norm(loaded);
    const fpNoDrive = fp.replace(/^[A-Za-z]:/, '');
    const fpLower = fp.toLowerCase();
    const fpNoDriveLower = fpNoDrive.toLowerCase();
    for (const c of candidates) {
      for (const ext of FILE_EXTS) {
        const tryPath = !ext || c.toLowerCase().endsWith(ext.toLowerCase()) ? c : c + ext;
        const tryNorm = norm(tryPath);
        const tryLower = tryNorm.toLowerCase();
        if (
          fp === tryNorm ||
          fp.endsWith('/' + tryNorm) ||
          fpNoDrive.endsWith('/' + tryNorm) ||
          fpLower === tryLower ||
          fpLower.endsWith('/' + tryLower) ||
          fpNoDriveLower.endsWith('/' + tryLower)
        ) {
          return loaded;
        }
        if (tryNorm.includes('/')) {
          if (
            fp.endsWith(tryNorm) ||
            fpNoDrive.endsWith(tryNorm) ||
            fpLower.endsWith(tryLower) ||
            fpNoDriveLower.endsWith(tryLower)
          ) {
            return loaded;
          }
        }
      }
    }
  }
  return null;
}

type PathHit = { ref: string; index: number; kind: Exclude<DependencyKind, 'call'> };

function pushHit(out: PathHit[], ref: string, index: number, kind: PathHit['kind']) {
  if (!ref || isRemoteOrAnchor(ref)) return;
  out.push({ ref, index, kind });
}

function collectCssUrls(content: string, out: PathHit[]) {
  const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    pushHit(out, m[2], m.index, 'resource');
  }
}

type AnchorHit = { anchor: string; index: number };

/** Resolve in-document #anchors without treating them as external URLs. */
function collectAnchorRefs(content: string): AnchorHit[] {
  const hits: AnchorHit[] = [];
  const seen = new Set<string>();
  const patterns = [
    /\b(?:href|data-target|data-bs-target)\s*=\s*["']#([^"'#\s]+)["']/gi,
    /\b(?:window\.)?location\.hash\s*=\s*["']#?([^"'#\s]+)["']/gi,
    /\b(?:getElementById|querySelector)\s*\(\s*["']#?([^"'#\s]+)["']/gi,
  ];
  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(content)) !== null) {
      const anchor = match[1];
      const key = `${anchor}\0${match.index}`;
      if (anchor && !seen.has(key)) {
        seen.add(key);
        hits.push({ anchor, index: match.index });
      }
    }
  }
  return hits;
}

function findAnchorIndex(content: string, anchor: string): number {
  const escaped = anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b(?:id|name)\\s*=\\s*["']${escaped}["']`, 'i');
  const match = re.exec(content);
  return match?.index ?? -1;
}

function collectPythonModules(content: string, fromFile: string, searchPaths: string[], out: PathHit[]) {
  const fromRe = /\bfrom\s+(\.*[\w.]+)\s+import\b/g;
  const importRe = /\bimport\s+(\.*[\w.]+)/g;
  const addMod = (mod: string, index: number) => {
    const dotted = mod.replace(/^\.+/, '').replace(/\./g, '/');
    if (!dotted) {
      // relative-only like `from . import x` ? try sibling packages later via `.`
      if (mod.startsWith('.')) pushHit(out, mod, index, 'import');
      return;
    }
    const guesses = [`${dotted}.py`, `${dotted}/__init__.py`, dotted];
    for (const g of guesses) {
      const spec = mod.startsWith('.') ? mod.replace(/\./g, '/') : g;
      if (resolvePathReference(spec, fromFile, searchPaths)) {
        pushHit(out, spec, index, 'import');
        return;
      }
    }
    pushHit(out, dotted.endsWith('.py') ? dotted : `${dotted}.py`, index, 'import');
  };
  let m: RegExpExecArray | null;
  while ((m = fromRe.exec(content)) !== null) addMod(m[1], m.index);
  while ((m = importRe.exec(content)) !== null) addMod(m[1], m.index);
}

function extractDeclaredNamespace(content: string): string | null {
  const m = content.match(/^\s*namespace\s+([\w.]+)/m);
  return m?.[1] ?? null;
}

function extractCSharpUsings(content: string): string[] {
  const usings = new Set<string>();
  const patterns = [
    /^\s*global\s+using\s+(?:static\s+)?(?:global::)?([\w.]+)\s*;/gim,
    /^\s*using\s+(?:static\s+)?(?:global::)?([\w.]+)\s*;/gim,
    /^\s*using\s+[\w]+\s*=\s*(?:global::)?([\w.]+)\s*;/gim,
  ];
  for (const re of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      usings.add(m[1]);
    }
  }
  return [...usings];
}

function resolveNamespaceTargets(usingNs: string, namespaceToFiles: Map<string, string[]>): string[] {
  const out = new Set<string>();
  const candidates = [usingNs];
  const parts = usingNs.split('.');
  if (parts.length > 1) candidates.push(parts.slice(0, -1).join('.'));
  for (const ns of candidates) {
    for (const [declared, paths] of namespaceToFiles) {
      if (declared === ns || declared.startsWith(`${ns}.`)) {
        for (const p of paths) out.add(p);
      }
    }
  }
  return [...out];
}

function isCSharpSource(path: string): boolean {
  return /\.(cs|aspx\.cs)$/i.test(path);
}

function collectShellRefs(content: string, out: PathHit[]) {
  const patterns: Array<{ re: RegExp; kind: PathHit['kind'] }> = [
    { re: /^\s*call\s+["']?([^\s&|><"']+)/gim, kind: 'reference' },
    { re: /^\s*(?:source|\.)\s+["']?([^\s&|;#><"']+)/gim, kind: 'include' },
    { re: /(?:^|\s)(?:bash|sh|zsh|powershell|pwsh)\s+["']?([^\s&|;><"']+)/gim, kind: 'reference' },
    { re: /&\s*['"]([^'"]+)['"]/g, kind: 'reference' },
    { re: /Start-Process\s+(?:-FilePath\s+)?['"]([^'"]+)['"]/gi, kind: 'reference' },
    { re: /Invoke-Expression\s+['"]([^'"]+)['"]/gi, kind: 'reference' },
    { re: /^\s*start\s+["']?([^\s&|><"']+)/gim, kind: 'reference' },
  ];
  for (const { re, kind } of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      pushHit(out, m[1], m.index, kind);
    }
  }
}

function extractJavaPackage(content: string): string | null {
  const m = content.match(/^\s*package\s+([\w.]+)\s*;/m);
  return m?.[1] ?? null;
}

function extractJavaImports(content: string): string[] {
  const imports: string[] = [];
  const re = /^\s*import\s+(?:static\s+)?([\w.*]+)\s*;/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    if (!m[1].endsWith('.*')) imports.push(m[1]);
  }
  return imports;
}

function javaImportToPath(importName: string): string {
  return importName.replace(/\./g, '/') + '.java';
}

function isJavaSource(path: string): boolean {
  return /\.java$/i.test(path);
}

function isVbSource(path: string): boolean {
  return /\.vb$/i.test(path);
}

/** BusinessFormat XML: <!ENTITY> identity + <References><Data folder namespace title>. */
type BusinessFormatHit = {
  folder?: string;
  title?: string;
  namespace?: string;
  index: number;
  label: string;
};

/** Parse <!ENTITY name "value"> declarations from XML DOCTYPE blocks. */
export function extractXmlEntities(content: string): Record<string, string> {
  const entities: Record<string, string> = {};
  const re = /<!ENTITY\s+(\w+)\s+"([^"]*)"\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    entities[m[1].toLowerCase()] = m[2];
  }
  return entities;
}

/** Expand &entity; references using a DOCTYPE ENTITY map (BusinessFormat XML). */
export function expandXmlEntities(value: string, entities: Record<string, string>): string {
  if (!value || !value.includes('&')) return value;
  return value.replace(/&(\w+);/g, (_, name: string) => {
    const v = entities[name.toLowerCase()];
    return v !== undefined ? v : `&${name};`;
  });
}

function parseXmlAttributeString(
  attrs: string,
  entities?: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w:-]+)\s*=\s*["']([^"']*)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrs)) !== null) {
    const raw = m[2];
    out[m[1].toLowerCase()] = entities ? expandXmlEntities(raw, entities) : raw;
  }
  return out;
}

/** Read DOCTYPE BusinessFormat ENTITY declarations from a rule file. */
export function extractBusinessFormatIdentity(
  content: string,
): { folder?: string; title?: string; namespace?: string } | null {
  if (!/<!DOCTYPE\s+BusinessFormat\b/i.test(content)) return null;
  const entities = extractXmlEntities(content);
  if (!entities.title && !entities.namespace && !entities.folder) return null;
  return {
    folder: entities.folder,
    title: entities.title,
    namespace: entities.namespace,
  };
}

function namespaceToFolderPath(ns: string): string {
  return norm(ns.replace(/\./g, '/'));
}

function collectBusinessFormatRefs(content: string): BusinessFormatHit[] {
  if (!/<!DOCTYPE\s+BusinessFormat\b/i.test(content) && !/<References\b/i.test(content)) {
    return [];
  }
  const entities = extractXmlEntities(content);
  const hits: BusinessFormatHit[] = [];
  const re = /<Data\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const attrs = parseXmlAttributeString(m[1], entities);
    const title = attrs.title;
    const folder = attrs.folder;
    const namespace = attrs.namespace;
    if (!title && !folder && !namespace) continue;
    const label =
      namespace && title ? `${namespace} -> ${title}` : title || namespace || folder || 'Data';
    hits.push({ folder, title, namespace, index: m.index, label });
  }
  return hits;
}

/** Path guesses for BusinessFormat: project-root folder + title.xml (primary convention). */
export function businessFormatPathCandidates(hit: Pick<BusinessFormatHit, 'folder' | 'title' | 'namespace'>): string[] {
  const title = hit.title?.trim();
  if (!title) return [];
  const folder = hit.folder?.trim()
    ? norm(hit.folder)
    : hit.namespace?.trim()
      ? namespaceToFolderPath(hit.namespace)
      : '';
  const base = folder ? `${folder}/${title}` : title;
  const out: string[] = [];
  if (!/\.xml$/i.test(base)) out.push(`${base}.xml`);
  out.push(base);
  return out;
}

type BusinessFormatIndex = Map<string, string>;

function bfIndexKey(kind: 'ns' | 'folder' | 'title' | 'cfg', a: string, b?: string): string {
  return b ? `${kind}:${norm(a)}|${b}` : `${kind}:${a}`;
}

/** Index loaded BusinessFormat files by namespace/title ENTITY metadata. */
export function buildBusinessFormatIndex(files: Array<{ path: string; content: string }>): BusinessFormatIndex {
  const index: BusinessFormatIndex = new Map();
  const titleCounts = new Map<string, string[]>();
  for (const file of files) {
    const id = extractBusinessFormatIdentity(file.content);
    if (!id?.title) continue;
    const folder = id.folder ? norm(id.folder) : id.namespace ? namespaceToFolderPath(id.namespace) : '';
    if (id.namespace) index.set(bfIndexKey('ns', id.namespace, id.title), file.path);
    if (folder) index.set(bfIndexKey('folder', folder, id.title), file.path);
    const list = titleCounts.get(id.title) || [];
    list.push(file.path);
    titleCounts.set(id.title, list);
  }
  for (const [title, paths] of titleCounts) {
    if (paths.length === 1) index.set(bfIndexKey('title', title), paths[0]);
  }
  const cfgShortCounts = new Map<string, string[]>();
  for (const file of files) {
    const base = basename(file.path).replace(/\.xml$/i, '');
    const m = /^(Container|Rule)_(.+)$/i.exec(base);
    if (!m) continue;
    const id = extractBusinessFormatIdentity(file.content);
    const folder = id?.folder
      ? norm(id.folder)
      : id?.namespace
        ? namespaceToFolderPath(id.namespace)
        : '';
    const shortName = m[2];
    if (folder) index.set(bfIndexKey('cfg', folder, shortName), file.path);
    const list = cfgShortCounts.get(shortName) || [];
    list.push(file.path);
    cfgShortCounts.set(shortName, list);
  }
  for (const [shortName, paths] of cfgShortCounts) {
    if (paths.length === 1) index.set(bfIndexKey('cfg', shortName), paths[0]);
  }
  return index;
}

function resolveBusinessFormatRef(
  hit: BusinessFormatHit,
  fromFile: string,
  searchPaths: string[],
  index: BusinessFormatIndex,
): string | null {
  for (const candidate of businessFormatPathCandidates(hit)) {
    const resolved = resolvePathReference(candidate, fromFile, searchPaths);
    if (resolved) return resolved;
  }
  const title = hit.title?.trim();
  if (hit.namespace && title) {
    const p = index.get(bfIndexKey('ns', hit.namespace, title));
    if (p && searchPaths.includes(p)) return p;
  }
  const folder = hit.folder ? norm(hit.folder) : hit.namespace ? namespaceToFolderPath(hit.namespace) : '';
  if (folder && title) {
    const p = index.get(bfIndexKey('folder', folder, title));
    if (p && searchPaths.includes(p)) return p;
  }
  if (title) {
    const p = index.get(bfIndexKey('title', title));
    if (p && searchPaths.includes(p)) return p;
  }
  return null;
}

/** BusinessFormat <Config>: ContainerFolderName + ContainerName -> Container_*.xml */
type BusinessFormatConfigHit = {
  folderName: string;
  containerName: string;
  index: number;
  label: string;
};

function folderFromContainerFolderName(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  if (v.includes('/') || v.includes('\\')) return norm(v);
  if (v.includes('.')) return namespaceToFolderPath(v);
  return norm(v);
}

function extractXmlTagText(inner: string, tag: string, entities: Record<string, string>): string | undefined {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const m = re.exec(inner);
  if (!m) return undefined;
  const raw = m[1].replace(/<!--[\s\S]*?-->/g, '').trim();
  return raw ? expandXmlEntities(raw, entities) : undefined;
}

function collectBusinessFormatConfigRefs(content: string): BusinessFormatConfigHit[] {
  if (!/<ContainerFolderName\b/i.test(content) && !/<Config\b/i.test(content)) {
    return [];
  }
  const entities = extractXmlEntities(content);
  const hits: BusinessFormatConfigHit[] = [];
  const pushHit = (folderRaw: string, nameRaw: string, index: number) => {
    const folderName = folderFromContainerFolderName(folderRaw);
    const containerName = nameRaw.trim();
    if (!folderName || !containerName) return;
    hits.push({
      folderName,
      containerName,
      index,
      label: `${folderRaw} -> Container_${containerName}`,
    });
  };

  const configRe = /<Config\b[^>]*>([\s\S]*?)<\/Config>/gi;
  let cm: RegExpExecArray | null;
  let foundConfigBlock = false;
  while ((cm = configRe.exec(content)) !== null) {
    foundConfigBlock = true;
    const folder = extractXmlTagText(cm[1], 'ContainerFolderName', entities);
    const name = extractXmlTagText(cm[1], 'ContainerName', entities);
    if (folder && name) pushHit(folder, name, cm.index);
  }

  if (!foundConfigBlock) {
    const folderM = /<ContainerFolderName\b[^>]*>([\s\S]*?)<\/ContainerFolderName>/i.exec(content);
    const nameM = /<ContainerName\b[^>]*>([\s\S]*?)<\/ContainerName>/i.exec(content);
    if (folderM && nameM) {
      const folder = expandXmlEntities(folderM[1].replace(/<!--[\s\S]*?-->/g, '').trim(), entities);
      const name = expandXmlEntities(nameM[1].replace(/<!--[\s\S]*?-->/g, '').trim(), entities);
      if (folder && name) pushHit(folder, name, folderM.index);
    }
  }
  return hits;
}

/** Path guesses for Config: folder + Container_{name}.xml (then Rule_{name}.xml). */
export function businessFormatConfigPathCandidates(folderName: string, containerName: string): string[] {
  const folder = folderFromContainerFolderName(folderName);
  const short = containerName.trim().replace(/^(Container|Rule)_/i, '');
  if (!short) return [];
  const bases = [`Container_${short}`, `Rule_${short}`];
  const out: string[] = [];
  for (const base of bases) {
    const full = folder ? `${folder}/${base}` : base;
    if (!/\.xml$/i.test(full)) out.push(`${full}.xml`);
    out.push(full);
  }
  return out;
}

function resolveBusinessFormatConfigRef(
  hit: BusinessFormatConfigHit,
  fromFile: string,
  searchPaths: string[],
  index: BusinessFormatIndex,
): string | null {
  for (const candidate of businessFormatConfigPathCandidates(hit.folderName, hit.containerName)) {
    const resolved = resolvePathReference(candidate, fromFile, searchPaths);
    if (resolved) return resolved;
  }
  const short = hit.containerName.trim().replace(/^(Container|Rule)_/i, '');
  const p =
    index.get(bfIndexKey('cfg', hit.folderName, short)) ||
    index.get(bfIndexKey('cfg', short));
  if (p && searchPaths.includes(p)) return p;
  const bfHit: BusinessFormatHit = {
    folder: hit.folderName,
    title: `Container_${short}`,
    namespace: hit.folderName.replace(/\//g, '.'),
    index: hit.index,
    label: hit.label,
  };
  return resolveBusinessFormatRef(bfHit, fromFile, searchPaths, index);
}

function extractVbImports(content: string): string[] {
  const imports: string[] = [];
  const re = /^\s*Imports\s+([\w.]+)/gim;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    imports.push(m[1]);
  }
  return imports;
}

/** Collect file-path references from source (imports, includes, CodeBehind, Src, ...). */
function collectPathRefs(
  content: string,
  fromFile: string,
  loadedPaths: string[],
): PathHit[] {
  const refs: PathHit[] = [];
  const xmlEntities =
    /<!DOCTYPE\s+BusinessFormat\b/i.test(content) || /<!ENTITY\s+\w+\s+"/i.test(content)
      ? extractXmlEntities(content)
      : {};
  const expandRef = (raw: string) =>
    Object.keys(xmlEntities).length ? expandXmlEntities(raw, xmlEntities) : raw;
  const patterns: Array<{ re: RegExp; kind: PathHit['kind'] }> = [
    { re: /\bimport\s+['"]([^'"]+)['"]/g, kind: 'import' },
    { re: /\bimport\s+(?:type\s+)?(?:[\w*\s{},]+)\s+from\s+['"]([^'"]+)['"]/g, kind: 'import' },
    { re: /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, kind: 'import' },
    { re: /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g, kind: 'import' },
    { re: /\bexport\s+[\w*\s{},]*\s+from\s+['"]([^'"]+)['"]/g, kind: 'import' },
    { re: /#\s*include\s+[<"]([^>"]+)[>"]/g, kind: 'include' },
    { re: /\b(?:include|require)(?:_once)?\s*[\(\s]+['"]([^'"]+)['"]/gi, kind: 'include' },
    { re: /CodeBehind\s*=\s*["']([^"']+)["']/gi, kind: 'reference' },
    { re: /MasterPageFile\s*=\s*["']([^"']+)["']/gi, kind: 'reference' },
    { re: /Inherits\s*=\s*["']([^"']+\.aspx[^"']*)["']/gi, kind: 'reference' },
    { re: /#\s*INCLUDE\s+(?:VIRTUAL|FILE)\s*=\s*["']([^"']+)["']/gi, kind: 'include' },
    { re: /<!--\s*#\s*INCLUDE\s+(?:VIRTUAL|FILE)\s*=\s*["']([^"']+)["']\s*-->/gi, kind: 'include' },
    { re: /<%@\s*include\s+file\s*=\s*["']([^"']+)["']/gi, kind: 'include' },
    {
      re: /\b(?:src|Src|href|data)\s*=\s*["']([^"']+\.(?:js|mjs|cjs|ts|tsx|jsx|css|png|jpe?g|gif|svg|ico|woff2?|html?|xml|xsl|xslt|aspx|ascx|cs|vb|master|ashx|bat|cmd|ps1|sh|sql|json|config)(?:\?[^"']*)?)["']/gi,
      kind: 'resource',
    },
    {
      re: /\b(?:Src|src)\s*=\s*["']([^"']+\.(?:aspx|ascx|cs|vb|master|ashx|asmx)(?:\?[^"']*)?)["']/gi,
      kind: 'reference',
    },
    {
      re: /\b(?:file|path|include|configSource|virtualPath|xlink:href)\s*=\s*["']([^"']+)["']/gi,
      kind: 'reference',
    },
    {
      re: /\b(?:Server\.Transfer|Response\.Redirect|Server\.Execute)\s*\(\s*["']([^"']+)["']/gi,
      kind: 'reference',
    },
    {
      re: /\b(?:Server\.MapPath|ResolveUrl|VirtualPathUtility\.ToAbsolute)\s*\(\s*["']([^"']+)["']/gi,
      kind: 'reference',
    },
    { re: /\bLoadControl\s*\(\s*["']([^"']+)["']/gi, kind: 'reference' },
    { re: /\bRegister\s*=\s*["']([^"']+\.ascx)["']/gi, kind: 'reference' },
    { re: /@\s*Register\b[^>]*\bSrc\s*=\s*["']([^"']+)["']/gi, kind: 'reference' },
    { re: /CodeFile\s*=\s*["']([^"']+)["']/gi, kind: 'reference' },
    { re: /Src\s*=\s*["']([^"']+\.ascx)["']/gi, kind: 'reference' },
    { re: /^\s*Imports\s+([\w.]+)/gim, kind: 'import' },
    { re: /^\s*using\s+([\w.]+)\s*;/gim, kind: 'import' },
  ];

  for (const { re, kind } of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      pushHit(refs, expandRef(m[1]), m.index, kind);
    }
  }

  collectCssUrls(content, refs);
  collectPythonModules(content, fromFile, loadedPaths, refs);
  collectShellRefs(content, refs);
  return refs;
}

function lineAt(content: string, index: number): number {
  return content.slice(0, Math.max(0, index)).split(/\r?\n/).length;
}

function findInnermostAtLine(blocks: CodeBlock[], line: number): CodeBlock | undefined {
  let best: CodeBlock | undefined;
  const walk = (list: CodeBlock[]) => {
    for (const b of list) {
      if (line < b.startLine || line > b.endLine) continue;
      const isFile = b.type === 'file';
      if (!best) best = b;
      else {
        const bestSpan = best.endLine - best.startLine;
        const span = b.endLine - b.startLine;
        if (!isFile && (best.type === 'file' || span < bestSpan || (span === bestSpan && b.startLine >= best.startLine))) {
          best = b;
        }
      }
      if (b.children?.length) walk(b.children);
    }
  };
  walk(blocks);
  return best;
}

function findExportNode(blocks: CodeBlock[], name: string, definedLine?: number): CodeBlock | undefined {
  let best: CodeBlock | undefined;
  const short = name.includes('.') ? name.split('.').pop()! : name;
  const walk = (list: CodeBlock[]) => {
    for (const b of list) {
      const bShort = b.name.includes('.') ? b.name.split('.').pop()! : b.name;
      const nameHit = b.name === name || b.name === short || bShort === short || b.name.endsWith('.' + short);
      const lineHit = definedLine != null && b.startLine === definedLine;
      if (nameHit && ['function', 'method', 'class', 'arrow'].includes(b.type)) {
        if (lineHit || !best) best = b;
        if (lineHit) return;
      }
      if (b.children?.length) walk(b.children);
    }
  };
  walk(blocks);
  return best;
}

function extractCallNames(code: string): string[] {
  const calls: string[] = [];
  const seen = new Set<string>();
  const skip = new Set([
    'if',
    'for',
    'while',
    'switch',
    'catch',
    'function',
    'return',
    'typeof',
    'new',
    'await',
    'async',
    'class',
    'else',
    'try',
    'throw',
    'console',
    'Math',
    'Object',
    'Array',
    'String',
    'Number',
    'Boolean',
    'JSON',
    'Promise',
    'base',
    'this',
    'value',
    'nameof',
    'default',
    'lock',
    'foreach',
    'var',
    'const',
    'static',
    'public',
    'private',
    'protected',
    'internal',
    'override',
    'virtual',
    'sealed',
    'partial',
    'ref',
    'out',
    'in',
    'get',
    'set',
    'add',
    'remove',
    'where',
    'select',
    'from',
    'let',
    'into',
    'orderby',
    'group',
    'by',
    'join',
    'on',
    'equals',
    'ascending',
    'descending',
  ]);
  const regex = /\b(?:new\s+)?(?:([A-Za-z_][\w]*)\.)?([A-Za-z_][\w]*)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(code)) !== null) {
    const qual = match[1];
    const name = match[2];
    if (!name || skip.has(name)) continue;
    const full = qual ? `${qual}.${name}` : name;
    for (const key of [name, full]) {
      if (!seen.has(key)) {
        seen.add(key);
        calls.push(key);
      }
    }
  }
  return calls;
}

/**
 * Cross-file links:
 * 1) Path refs (import/require/INCLUDE/resource/...) with caller node + target file root
 * 2) If A->B path link exists AND A calls a function/class exported by B -> type 'call'
 * Unresolved refs are kept as status: 'missing' with a reason (inactive / path / no path-link).
 */
export function analyzeCrossFileDependencies(
  files: Array<{ path: string; content: string }>,
  options?: { inactiveFiles?: Array<{ path: string; content?: string }> },
): FileDependency[] {
  if (!files.length) return [];
  const loadedPaths = files.map((f) => f.path);
  const inactivePaths = (options?.inactiveFiles || []).map((f) => f.path).filter((p) => !loadedPaths.includes(p));
  const searchPaths = [...loadedPaths, ...inactivePaths];
  const dependencies: FileDependency[] = [];
  const seen = new Set<string>();
  const structures = new Map<string, CodeBlock[]>();

  for (const file of files) {
    structures.set(file.path, extractCodeStructure(file.content, file.path));
  }

  const bfFiles = [
    ...files,
    ...(options?.inactiveFiles || [])
      .filter((f) => f.content)
      .map((f) => ({ path: f.path, content: f.content! })),
  ];
  const businessFormatIndex = buildBusinessFormatIndex(bfFiles);

  for (const file of files) {
    const structure = structures.get(file.path) || [];
    const fileRoot = structure.find((b) => b.type === 'file') || structure[0];
    for (const { ref, index, kind } of collectPathRefs(file.content, file.path, searchPaths)) {
      const lineNumber = lineAt(file.content, index);
      const caller = findInnermostAtLine(structure, lineNumber);
      const activeTarget = resolvePathReference(ref, file.path, loadedPaths);
      const inactiveTarget = activeTarget ? null : resolvePathReference(ref, file.path, inactivePaths);
      const target = activeTarget || inactiveTarget;
      const missing: MissingReason | undefined = activeTarget
        ? undefined
        : inactiveTarget
          ? 'inactive_target'
          : 'path_unresolved';
      const key = `${file.path}|${target || ref}|${kind}|${norm(ref)}|${lineNumber}|${missing || 'ok'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const targetStruct = target ? structures.get(target) || [] : [];
      const targetRoot = targetStruct.find((b) => b.type === 'file') || targetStruct[0];
      dependencies.push({
        from: file.path,
        to: target || ref,
        functionName: ref,
        fromFunction: caller?.name,
        fromNodeId: caller?.id,
        toNodeId: missing ? undefined : targetRoot?.id || fileRoot?.id,
        lineNumber,
        definedLine: missing ? undefined : targetRoot?.startLine || 1,
        type: kind,
        status: missing ? 'missing' : 'resolved',
        reason: missing,
      });
    }
    for (const bfHit of collectBusinessFormatRefs(file.content)) {
      const lineNumber = lineAt(file.content, bfHit.index);
      const caller = findInnermostAtLine(structure, lineNumber);
      const activeTarget = resolveBusinessFormatRef(bfHit, file.path, loadedPaths, businessFormatIndex);
      const inactiveTarget = activeTarget
        ? null
        : resolveBusinessFormatRef(bfHit, file.path, inactivePaths, businessFormatIndex);
      const target = activeTarget || inactiveTarget;
      const missing: MissingReason | undefined = activeTarget
        ? undefined
        : inactiveTarget
          ? 'inactive_target'
          : 'path_unresolved';
      const refLabel = bfHit.label;
      const key = `${file.path}|${target || refLabel}|bfref|${norm(refLabel)}|${lineNumber}|${missing || 'ok'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const targetStruct = target ? structures.get(target) || [] : [];
      const targetRoot = targetStruct.find((b) => b.type === 'file') || targetStruct[0];
      dependencies.push({
        from: file.path,
        to: target || refLabel,
        functionName: refLabel,
        fromFunction: caller?.name,
        fromNodeId: caller?.id,
        toNodeId: missing ? undefined : targetRoot?.id || fileRoot?.id,
        lineNumber,
        definedLine: missing ? undefined : targetRoot?.startLine || 1,
        type: 'reference',
        status: missing ? 'missing' : 'resolved',
        reason: missing,
      });
    }
    for (const cfgHit of collectBusinessFormatConfigRefs(file.content)) {
      const lineNumber = lineAt(file.content, cfgHit.index);
      const caller = findInnermostAtLine(structure, lineNumber);
      const activeTarget = resolveBusinessFormatConfigRef(cfgHit, file.path, loadedPaths, businessFormatIndex);
      const inactiveTarget = activeTarget
        ? null
        : resolveBusinessFormatConfigRef(cfgHit, file.path, inactivePaths, businessFormatIndex);
      const target = activeTarget || inactiveTarget;
      const missing: MissingReason | undefined = activeTarget
        ? undefined
        : inactiveTarget
          ? 'inactive_target'
          : 'path_unresolved';
      const refLabel = cfgHit.label;
      const key = `${file.path}|${target || refLabel}|bfconfig|${norm(refLabel)}|${lineNumber}|${missing || 'ok'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const targetStruct = target ? structures.get(target) || [] : [];
      const targetRoot = targetStruct.find((b) => b.type === 'file') || targetStruct[0];
      dependencies.push({
        from: file.path,
        to: target || refLabel,
        functionName: refLabel,
        fromFunction: caller?.name,
        fromNodeId: caller?.id,
        toNodeId: missing ? undefined : targetRoot?.id || fileRoot?.id,
        lineNumber,
        definedLine: missing ? undefined : targetRoot?.startLine || 1,
        type: 'reference',
        status: missing ? 'missing' : 'resolved',
        reason: missing,
      });
    }
    for (const { anchor, index } of collectAnchorRefs(file.content)) {
      const lineNumber = lineAt(file.content, index);
      const caller = findInnermostAtLine(structure, lineNumber);
      const targetIndex = findAnchorIndex(file.content, anchor);
      const target = targetIndex >= 0 ? findInnermostAtLine(structure, lineAt(file.content, targetIndex)) : undefined;
      const key = `${file.path}|#${anchor}|anchor|${lineNumber}|${target ? 'ok' : 'missing'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      dependencies.push({
        from: file.path,
        to: file.path,
        functionName: `#${anchor}`,
        fromFunction: caller?.name,
        fromNodeId: caller?.id,
        toNodeId: target?.id,
        lineNumber,
        definedLine: target?.startLine,
        type: 'anchor',
        status: target ? 'resolved' : 'missing',
        reason: target ? undefined : 'path_unresolved',
      });
    }
  }

  const namespaceToFiles = new Map<string, string[]>();
  for (const file of files) {
    if (!isCSharpSource(file.path)) continue;
    const ns = extractDeclaredNamespace(file.content);
    if (!ns) continue;
    const list = namespaceToFiles.get(ns) || [];
    list.push(file.path);
    namespaceToFiles.set(ns, list);
  }

  for (const file of files) {
    if (!isCSharpSource(file.path)) continue;
    const structure = structures.get(file.path) || [];
    const fileRoot = structure.find((b) => b.type === 'file') || structure[0];
    for (const usingNs of extractCSharpUsings(file.content)) {
      for (const target of resolveNamespaceTargets(usingNs, namespaceToFiles)) {
        if (target === file.path) continue;
        const key = `${file.path}|${target}|import|${usingNs}|0|ok`;
        if (seen.has(key)) continue;
        seen.add(key);
        const targetStruct = structures.get(target) || [];
        const targetRoot = targetStruct.find((b) => b.type === 'file') || targetStruct[0];
        dependencies.push({
          from: file.path,
          to: target,
          functionName: usingNs,
          fromFunction: fileRoot?.name,
          fromNodeId: fileRoot?.id,
          toNodeId: targetRoot?.id,
          lineNumber: 1,
          definedLine: targetRoot?.startLine || 1,
          type: 'import',
          status: 'resolved',
        });
      }
    }
  }

  const javaPackageToFiles = new Map<string, string[]>();
  for (const file of files) {
    if (!isJavaSource(file.path)) continue;
    const pkg = extractJavaPackage(file.content);
    if (!pkg) continue;
    const list = javaPackageToFiles.get(pkg) || [];
    list.push(file.path);
    javaPackageToFiles.set(pkg, list);
  }

  for (const file of files) {
    if (!isJavaSource(file.path)) continue;
    const structure = structures.get(file.path) || [];
    const fileRoot = structure.find((b) => b.type === 'file') || structure[0];
    for (const imp of extractJavaImports(file.content)) {
      const rel = javaImportToPath(imp);
      const activeTarget = resolvePathReference(rel, file.path, loadedPaths);
      const inactiveTarget = activeTarget ? null : resolvePathReference(rel, file.path, inactivePaths);
      const target = activeTarget || inactiveTarget;
      const missing: MissingReason | undefined = activeTarget
        ? undefined
        : inactiveTarget
          ? 'inactive_target'
          : 'path_unresolved';
      const key = `${file.path}|${target || rel}|import|${imp}|0|${missing || 'ok'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const targetStruct = target ? structures.get(target) || [] : [];
      const targetRoot = targetStruct.find((b) => b.type === 'file') || targetStruct[0];
      dependencies.push({
        from: file.path,
        to: target || rel,
        functionName: imp,
        fromFunction: fileRoot?.name,
        fromNodeId: fileRoot?.id,
        toNodeId: missing ? undefined : targetRoot?.id,
        lineNumber: 1,
        definedLine: missing ? undefined : targetRoot?.startLine || 1,
        type: 'import',
        status: missing ? 'missing' : 'resolved',
        reason: missing,
      });
    }
  }

  for (const file of files) {
    if (!isVbSource(file.path)) continue;
    const structure = structures.get(file.path) || [];
    const fileRoot = structure.find((b) => b.type === 'file') || structure[0];
    for (const imp of extractVbImports(file.content)) {
      if (!imp.includes('.') && !imp.includes('/')) continue;
      const rel = imp.replace(/\./g, '/') + '.vb';
      const activeTarget = resolvePathReference(rel, file.path, loadedPaths);
      const inactiveTarget = activeTarget ? null : resolvePathReference(rel, file.path, inactivePaths);
      const target = activeTarget || inactiveTarget;
      const missing: MissingReason | undefined = activeTarget
        ? undefined
        : inactiveTarget
          ? 'inactive_target'
          : 'path_unresolved';
      const key = `${file.path}|${target || rel}|import|${imp}|0|${missing || 'ok'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const targetStruct = target ? structures.get(target) || [] : [];
      const targetRoot = targetStruct.find((b) => b.type === 'file') || targetStruct[0];
      dependencies.push({
        from: file.path,
        to: target || rel,
        functionName: imp,
        fromFunction: fileRoot?.name,
        fromNodeId: fileRoot?.id,
        toNodeId: missing ? undefined : targetRoot?.id,
        lineNumber: 1,
        definedLine: missing ? undefined : targetRoot?.startLine || 1,
        type: 'import',
        status: missing ? 'missing' : 'resolved',
        reason: missing,
      });
    }
  }

  const linkedPairs = new Set(
    dependencies
      .filter((d) => d.type !== 'call' && d.status === 'resolved')
      .map((d) => `${d.from}|${d.to}`),
  );

  type ExportHit = {
    filePath: string;
    lineNumber: number;
    fullName: string;
    shortName: string;
    nodeId: string;
  };
  const exportIndex = new Map<string, ExportHit[]>();

  for (const file of files) {
    const structure = structures.get(file.path) || [];
    const walkExports = (blocks: CodeBlock[]) => {
      for (const b of blocks) {
        if (['function', 'method', 'class', 'arrow'].includes(b.type)) {
          const short = b.name.includes('.') ? b.name.split('.').pop()! : b.name;
          const hit: ExportHit = {
            filePath: file.path,
            lineNumber: b.startLine,
            fullName: b.name,
            shortName: short,
            nodeId: b.id,
          };
          for (const key of [short, b.name]) {
            const list = exportIndex.get(key) || [];
            list.push(hit);
            exportIndex.set(key, list);
          }
        }
        if (b.children) walkExports(b.children);
      }
    };
    walkExports(structure);
  }

  for (const file of files) {
    const structure = structures.get(file.path) || [];
    const walkCalls = (blocks: CodeBlock[]) => {
      for (const b of blocks) {
        if (b.type === 'file' && b.children?.length) {
          walkCalls(b.children);
          continue;
        }
        const names = new Set([...(b.calls || []), ...extractCallNames(b.body || '')]);
        for (const call of names) {
          const targets = exportIndex.get(call) || exportIndex.get(call.split('.').pop() || call);
          if (!targets) continue;
          for (const t of targets) {
            // Calls resolved inside the current file need no import/include path.
            // This supports the common "main calls a function defined below" layout.
            const sameFile = t.filePath === file.path;
            const hasPath = sameFile || linkedPairs.has(`${file.path}|${t.filePath}`);
            const key = `${file.path}|${t.filePath}|call|${call}|${b.id}|${b.startLine}|${hasPath ? 'ok' : 'nopath'}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (!hasPath) {
              dependencies.push({
                from: file.path,
                to: t.filePath,
                functionName: t.fullName || call,
                fromFunction: b.name,
                fromNodeId: b.id,
                toNodeId: undefined,
                lineNumber: b.startLine,
                definedLine: t.lineNumber,
                type: 'call',
                status: 'missing',
                reason: 'no_path_link',
              });
              continue;
            }
            const defNode = findExportNode(structures.get(t.filePath) || [], t.fullName, t.lineNumber);
            dependencies.push({
              from: file.path,
              to: t.filePath,
              functionName: t.fullName || call,
              fromFunction: b.name,
              fromNodeId: b.id,
              toNodeId: defNode?.id || t.nodeId,
              lineNumber: b.startLine,
              definedLine: t.lineNumber,
              type: 'call',
              status: 'resolved',
            });
          }
        }
        if (b.children) walkCalls(b.children);
      }
    };
    walkCalls(structure);
  }

  return dependencies;
}

/** Mark blocks that reference external files via path-based deps */
export function annotateExternalCalls(
  blocks: CodeBlock[],
  deps: FileDependency[],
  currentFile: string,
): CodeBlock[] {
  const outgoing = deps.filter((d) => d.from === currentFile && d.status === 'resolved');
  const externalNames = new Set(outgoing.map((d) => d.functionName));
  const callerIds = new Set(outgoing.map((d) => d.fromNodeId).filter(Boolean) as string[]);

  const walk = (list: CodeBlock[]): CodeBlock[] =>
    list.map((b) => {
      const bodyHit = [...externalNames].some((ref) => (b.body || '').includes(ref));
      const callHit = (b.calls || []).some((c) => externalNames.has(c));
      const idHit = callerIds.has(b.id);
      return {
        ...b,
        externalCall: outgoing.length > 0 && (bodyHit || callHit || idHit),
        children: b.children ? walk(b.children) : undefined,
      };
    });

  return walk(blocks);
}

export function crossLinkKey(dep: Pick<FileDependency, 'from' | 'to' | 'type' | 'lineNumber' | 'functionName'>): string {
  return `${dep.from}\0${dep.to}\0${dep.type}\0${dep.lineNumber}\0${dep.functionName}`;
}

export function dependencyLabel(dep: FileDependency): string {
  const dest = basename(dep.functionName).replace(/['"]/g, '') || basename(dep.to);
  if (dep.type === 'call') {
    const from = (dep.fromFunction || '').split('.').pop() || 'call';
    const to = (dep.functionName || '').split('.').pop() || dest;
    return `${from} -> ${to}`;
  }
  if (dep.type === 'include') return `#INCLUDE ${dest}`;
  if (dep.type === 'anchor') return dep.functionName;
  if (dep.type === 'resource') return dest;
  if (dep.type === 'reference') return dest;
  return dest;
}

export function missingReasonLabel(reason?: MissingReason): string {
  switch (reason) {
    case 'inactive_target':
      return 'file loaded but not checked';
    case 'path_unresolved':
      return 'path not found';
    case 'no_path_link':
      return 'no import/include path';
    default:
      return 'unresolved';
  }
}

export function summarizeCrossFileLinks(deps: FileDependency[]): {
  resolved: number;
  missing: number;
  inactive: number;
  pathUnresolved: number;
  noPathLink: number;
} {
  let resolved = 0;
  let missing = 0;
  let inactive = 0;
  let pathUnresolved = 0;
  let noPathLink = 0;
  for (const d of deps) {
    if (d.status === 'resolved') {
      resolved += 1;
      continue;
    }
    missing += 1;
    if (d.reason === 'inactive_target') inactive += 1;
    else if (d.reason === 'path_unresolved') pathUnresolved += 1;
    else if (d.reason === 'no_path_link') noPathLink += 1;
  }
  return { resolved, missing, inactive, pathUnresolved, noPathLink };
}
