import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useAnalysisStore } from '../../../store/analysisStore';
import {
  generateFishboneDiagram,
  flattenNodes,
  flattenEdges,
  layoutFishbone,
  DiagramNode,
  estimateDataNodeWidth,
} from '../../../utils/diagramGenerator';
import { CodeBlock, getBlockColor } from '../../../utils/codeExtractor';
import { FileDependency, dependencyLabel, DependencyKind, summarizeCrossFileLinks, crossLinkKey } from '../../../parser/crossFileLinker';
import { buildFileStructure } from '../../../utils/fileStructure';
import { isCodeDataFormat } from '../../../parser/formatParser';
import { displayFilePath, fileBaseName } from '../../../utils/fileTree';
import { useDiagramState } from '../hooks/useDiagramState';
import { useSearchStore } from '../../../store/searchStore';
import { Download, ZoomIn, ZoomOut, Maximize2, Eye } from 'lucide-react';
import {
  buildDiagramExportSvg,
  svgToPngBytes,
  wrapSvgAsHtml,
  type DiagramExportModel,
} from '../../../utils/diagramExport';
import { MindMapCanvas } from '../../mindmap';

const NODE_W_MIN = 180;
const NODE_W_MAX = 420;
/** Default width for data-mode / empty regions */
const NODE_W = NODE_W_MIN;
const NODE_H = 64;
const TREE_V_GAP = 78;

function treeLeafCount(n: CodeBlock): number {
  if (!n.children?.length) return 1;
  return n.children.reduce((sum, child) => sum + treeLeafCount(child), 0);
}

/** Wide gap between file groups so regions stay distinct */
const COL_GAP = 160;
/** Use shared CSS stack - never SVG textLength (that stretches glyphs) */
const FONT = 'var(--font-ui)';
const FILE_COLORS = ['#3b82f6', '#a855f7', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'];
/** High-contrast vector cursors stay sharp on every DPI scale and dark canvas. */
const OPEN_HAND_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M9 16V7a2 2 0 0 1 4 0v6V5a2 2 0 0 1 4 0v8V6a2 2 0 0 1 4 0v8V8a2 2 0 0 1 4 0v10c0 7-4 11-10 11h-2c-4 0-6-2-8-5l-3-5a2 2 0 0 1 3-3l4 4Z" fill="#f8fafc" stroke="#111827" stroke-width="2" stroke-linejoin="round"/></svg>',
)}) 16 16, grab`;
const GRABBING_HAND_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M7 13V9a2 2 0 0 1 4 0v3V8a2 2 0 0 1 4 0v4V8a2 2 0 0 1 4 0v4V9a2 2 0 0 1 4 0v6c0 8-4 12-10 12h-2c-4 0-6-3-6-7v-7Z" fill="#f8fafc" stroke="#111827" stroke-width="2" stroke-linejoin="round"/></svg>',
)}) 16 16, grabbing`;

function estimateNodeWidth(label: string): number {
  const len = Math.min(48, (label || '').length);
  return Math.min(NODE_W_MAX, Math.max(NODE_W_MIN, Math.ceil(len * 8.4 + 48)));
}

interface LaidOutBlock extends CodeBlock {
  x: number;
  y: number;
  w: number;
  filePath?: string;
  regionColor?: string;
  hasChildrenOrig?: boolean;
  /** Direct children currently folded into this node */
  foldedChildCount?: number;
  foldedChildIds?: string[];
  origChildren?: { id: string; name: string }[];
  isFileRoot?: boolean;
  childCountOrig?: number;
}

interface RegionBox {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  color: string;
  filePath: string;
}

/** Stable unique id per file - prevents collisions across files */
function prefixTree(block: CodeBlock, prefix: string): CodeBlock {
  return {
    ...block,
    id: `${prefix}::${block.id}`,
    file: block.file || prefix,
    children: block.children?.map((c) => prefixTree(c, prefix)),
  };
}

function collectIds(blocks: CodeBlock[]): string[] {
  const ids: string[] = [];
  const walk = (list: CodeBlock[]) => {
    for (const b of list) {
      ids.push(b.id);
      if (b.children) walk(b.children);
    }
  };
  walk(blocks);
  return ids;
}

function findCodeBlock(root: CodeBlock, id: string): CodeBlock | undefined {
  if (root.id === id) return root;
  for (const c of root.children || []) {
    const f = findCodeBlock(c, id);
    if (f) return f;
  }
  return undefined;
}

function idsMatch(nodeId: string, filePath: string, rawId?: string): boolean {
  if (!rawId) return false;
  return nodeId === rawId || nodeId === `${filePath}::${rawId}` || nodeId.endsWith(`::${rawId}`);
}

function resolveVisibleEndpoint(
  nodes: LaidOutBlock[],
  filePath: string,
  rawId: string | undefined,
  line: number | undefined,
  nodesByFile?: Map<string, LaidOutBlock[]>,
): LaidOutBlock | undefined {
  const inFile = nodesByFile?.get(filePath) || nodes.filter((n) => n.filePath === filePath);
  if (!inFile.length) return undefined;
  if (rawId) {
    const exact = inFile.find((n) => idsMatch(n.id, filePath, rawId));
    if (exact) return exact;
  }
  if (line != null && line > 0) {
    const covering = inFile
      .filter((n) => n.startLine <= line && n.endLine >= line)
      .sort((a, b) => {
        const aFile = a.isFileRoot ? 1 : 0;
        const bFile = b.isFileRoot ? 1 : 0;
        if (aFile !== bFile) return aFile - bFile;
        return a.endLine - a.startLine - (b.endLine - b.startLine);
      });
    if (covering[0]) return covering[0];
  }
  return inFile.find((n) => n.isFileRoot) || inFile[0];
}

function linkVisual(kind: DependencyKind): {
  stroke: string;
  width: number;
  dash: string;
  marker: string;
  fill: string;
  opacity: number;
} {
  switch (kind) {
    case 'call':
      return { stroke: '#b45309', width: 1.4, dash: '4 5', marker: 'url(#arrow-call)', fill: '#d97706', opacity: 0.8 };
    case 'include':
      return { stroke: '#0369a1', width: 2, dash: '6 4', marker: 'url(#arrow-include)', fill: '#0284c7', opacity: 0.85 };
    case 'resource':
      return { stroke: '#047857', width: 1.8, dash: '5 4', marker: 'url(#arrow-resource)', fill: '#059669', opacity: 0.85 };
    case 'reference':
      return { stroke: '#6d28d9', width: 2, dash: '6 4', marker: 'url(#arrow-ref)', fill: '#7c3aed', opacity: 0.85 };
    default:
      return { stroke: '#a16207', width: 2.25, dash: '6 4', marker: 'url(#arrow-cross)', fill: '#b45309', opacity: 0.85 };
  }
}

function depTooltip(dep: FileDependency): string {
  const from = (dep.from || '').split(/[\\/]/).pop() || dep.from;
  const to = (dep.to || '').split(/[\\/]/).pop() || dep.to;
  const dest = (dep.functionName || '').split(/[\\/]/).pop() || dep.functionName;
  if (dep.type === 'call') {
    return `${from} L${dep.lineNumber} ${dep.fromFunction || 'caller'} calls ${dep.functionName}()  |  defined ${to} L${dep.definedLine || '?'}`;
  }
  return `${from} L${dep.lineNumber} ${dep.type} ${dest}  ->  ${to}${dep.definedLine ? ` L${dep.definedLine}` : ''}`;
}

function findAncestorIds(root: CodeBlock, id: string): string[] {
  const path: string[] = [];
  const walk = (n: CodeBlock, trail: string[]): boolean => {
    const next = [...trail, n.id];
    if (n.id === id) {
      path.push(...next);
      return true;
    }
    for (const c of n.children || []) {
      if (walk(c, next)) return true;
    }
    return false;
  };
  walk(root, []);
  return path;
}

/** Fold hidden nodes into parent: skip them (and their subtrees) entirely. */
function filterTree(
  blocks: CodeBlock[],
  isExpanded: (id: string) => boolean,
  isHidden: (id: string) => boolean,
): CodeBlock[] {
  const out: CodeBlock[] = [];
  for (const b of blocks) {
    if (isHidden(b.id)) continue;
    const hasKids = !!(b.children && b.children.length);
    if (!hasKids || !isExpanded(b.id)) {
      out.push({ ...b, children: undefined });
    } else {
      out.push({ ...b, children: filterTree(b.children!, isExpanded, isHidden) });
    }
  }
  return out;
}

function layoutTreeInColumn(
  root: CodeBlock,
  originX: number,
  originY: number,
  filePath: string,
  regionColor: string,
  rawRoot: CodeBlock,
  isHidden: (id: string) => boolean,
  isFileRoot: boolean,
): LaidOutBlock[] {
  const H_GAP = 56;
  const out: LaidOutBlock[] = [];
  const originalById = new Map<string, CodeBlock>();
  const leafCounts = new Map<string, number>();
  const indexOriginal = (node: CodeBlock) => {
    originalById.set(node.id, node);
    node.children?.forEach(indexOriginal);
  };
  const leafCount = (node: CodeBlock): number => {
    const cached = leafCounts.get(node.id);
    if (cached != null) return cached;
    const count = node.children?.length ? node.children.reduce((sum, child) => sum + leafCount(child), 0) : 1;
    leafCounts.set(node.id, count);
    return count;
  };
  indexOriginal(rawRoot);

  const maxWidthAtDepth = new Map<number, number>();
  const measure = (n: CodeBlock, depth: number) => {
    maxWidthAtDepth.set(
      depth,
      Math.max(maxWidthAtDepth.get(depth) || NODE_W_MIN, estimateNodeWidth(codeNodeLabel(n))),
    );
    n.children?.forEach((c) => measure(c, depth + 1));
  };
  measure(root, 0);

  const xAtDepth = (depth: number) => {
    let x = originX;
    for (let d = 0; d < depth; d++) {
      x += (maxWidthAtDepth.get(d) || NODE_W_MIN) + H_GAP;
    }
    return x;
  };

  const assign = (n: CodeBlock, depth: number, yCenter: number, fileRoot: boolean) => {
    const orig = originalById.get(n.id);
    const foldedChildIds = (orig?.children || []).filter((c) => isHidden(c.id)).map((c) => c.id);
    const w = maxWidthAtDepth.get(depth) || NODE_W_MIN;
    out.push({
      ...n,
      x: xAtDepth(depth),
      y: originY + yCenter,
      w,
      filePath,
      regionColor,
      hasChildrenOrig: !!(orig?.children && orig.children.length > 0),
      childCountOrig: orig?.children?.length || 0,
      foldedChildCount: foldedChildIds.length,
      foldedChildIds,
      origChildren: (orig?.children || []).map((c) => ({ id: c.id, name: c.name })),
      isFileRoot: fileRoot,
    });
    if (!n.children?.length) return;
    const weights = n.children.map(leafCount);
    const total = weights.reduce((a, b) => a + b, 0);
    let cursor = yCenter - ((total - 1) * TREE_V_GAP) / 2;
    n.children.forEach((child, i) => {
      const span = (weights[i] - 1) * TREE_V_GAP;
      assign(child, depth + 1, cursor + span / 2, false);
      cursor += weights[i] * TREE_V_GAP;
    });
  };

  assign(root, 0, Math.max(leafCount(root) * TREE_V_GAP, 160) / 2, isFileRoot);
  return out;
}

function flattenCodeEdges(root: CodeBlock): { sourceId: string; targetId: string }[] {
  const edges: { sourceId: string; targetId: string }[] = [];
  const walk = (n: CodeBlock) => {
    n.children?.forEach((c) => {
      edges.push({ sourceId: n.id, targetId: c.id });
      walk(c);
    });
  };
  walk(root);
  return edges;
}

/** Parent-child curves stay on screen when either endpoint, or the span between them, crosses the view. */
function parentChildEdgeCrossesView(
  source: { x: number; y: number; w: number },
  target: { x: number; y: number },
  view: { left: number; top: number; right: number; bottom: number },
): boolean {
  const x1 = source.x + source.w;
  const y1 = source.y + NODE_H / 2;
  const x2 = target.x;
  const y2 = target.y + NODE_H / 2;
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);
  return right >= view.left && left <= view.right && bottom >= view.top && top <= view.bottom;
}

function treeDepth(n: CodeBlock): number {
  if (!n.children?.length) return 1;
  return 1 + Math.max(...n.children.map(treeDepth));
}

function codeNodeLabel(node: CodeBlock): string {
  const raw = String(node.name || node.id)
    .replace(/\s+/g, ' ')
    .replace(/\s+\)/g, ')')
    .trim();
  // Keep diagram labels readable; full name stays in <title> / Details
  if (raw.length <= 42) return raw;
  return `${raw.slice(0, 41)}...`;
}

function fullNodeLabel(node: CodeBlock): string {
  return String(node.name || node.id)
    .replace(/\s+/g, ' ')
    .replace(/\s+\)/g, ')')
    .trim();
}

/** Layout selected files fully expanded for export (ignores on-screen collapse/cull). */
function buildFullExportModel(
  filePaths: string[],
  prefixedRoots: Map<string, CodeBlock>,
  deps: FileDependency[],
): DiagramExportModel {
  const nodes: DiagramExportModel['nodes'] = [];
  const edges: DiagramExportModel['edges'] = [];
  const regions: DiagramExportModel['regions'] = [];
  const pathSet = new Set(filePaths);
  let cursorX = 32;
  let fi = 0;

  for (const filePath of filePaths) {
    const raw = prefixedRoots.get(filePath);
    const color = FILE_COLORS[fi % FILE_COLORS.length];
    fi += 1;
    if (!raw) {
      regions.push({
        x: cursorX,
        y: 8,
        w: NODE_W + 80,
        h: 100,
        label: filePath.split(/[\\/]/).pop() || filePath,
        pathLabel: displayFilePath(filePath),
        color,
        filePath,
      });
      cursorX += NODE_W + 80 + COL_GAP;
      continue;
    }
    const filtered = filterTree([raw], () => true, () => false);
    const fileLaid: LaidOutBlock[] = [];
    let yCursor = 52;
    for (const top of filtered) {
      const piece = layoutTreeInColumn(top, cursorX + 24, yCursor, filePath, color, raw, () => false, top.id === raw.id);
      if (piece.length) {
        const minY = Math.min(...piece.map((n) => n.y));
        const shift = yCursor - minY;
        for (const n of piece) n.y += shift;
        fileLaid.push(...piece);
        yCursor = Math.max(...piece.map((n) => n.y + NODE_H)) + 28;
      }
    }
    const byId = new Map(fileLaid.map((n) => [n.id, n]));
    for (const top of filtered) {
      for (const { sourceId, targetId } of flattenCodeEdges(top)) {
        const s = byId.get(sourceId);
        const t = byId.get(targetId);
        if (!s || !t) continue;
        edges.push({
          x1: s.x + (s.w || NODE_W),
          y1: s.y + NODE_H / 2,
          x2: t.x,
          y2: t.y + NODE_H / 2,
        });
      }
    }

    for (const n of fileLaid) {
      const label = fullNodeLabel(n);
      const lineGuess = Math.min(3, Math.max(1, Math.ceil(label.length / Math.max(18, (n.w || NODE_W) / 7))));
      const h = Math.max(NODE_H, 28 + lineGuess * 14 + 18);
      nodes.push({
        id: n.id,
        x: n.x,
        y: n.y,
        w: n.w || NODE_W_MIN,
        h,
        name: label,
        subtitle: `${n.type} | L${n.startLine}-${n.endLine}`,
        color: /^#INCLUDE\b/i.test(n.name || '') ? '#38bdf8' : n.regionColor || getBlockColor(n.type),
        filePath,
      });
    }

    const colW = Math.max(
      NODE_W_MIN + 120,
      ...(fileLaid.length ? [Math.max(...fileLaid.map((n) => n.x + (n.w || NODE_W))) - cursorX + 36] : [NODE_W + 80]),
    );
    const minY = fileLaid.length ? Math.min(...fileLaid.map((n) => n.y)) : 52;
    const maxY = fileLaid.length ? Math.max(...fileLaid.map((n) => n.y + NODE_H)) : 120;
    const w = Math.max(colW, 200);
    regions.push({
      x: cursorX,
      y: 8,
      w,
      h: Math.max(100, maxY - 8 + 36),
      label: filePath.split(/[\\/]/).pop() || filePath,
      pathLabel: displayFilePath(filePath),
      color,
      filePath,
    });
    void minY;
    cursorX += w + COL_GAP;
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const crossLinks: DiagramExportModel['crossLinks'] = [];
  for (const dep of deps) {
    if (dep.status !== 'resolved') continue;
    if (!pathSet.has(dep.from) || !pathSet.has(dep.to)) continue;
    const fromId = dep.fromNodeId ? `${dep.from}::${dep.fromNodeId}` : '';
    const toId = dep.toNodeId ? `${dep.to}::${dep.toNodeId}` : '';
    const caller =
      (fromId && nodeById.get(fromId)) ||
      nodes.find((n) => n.filePath === dep.from && (n.id.endsWith(`::${dep.fromNodeId}`) || n.id === dep.fromNodeId));
    const callee =
      (toId && nodeById.get(toId)) ||
      nodes.find((n) => n.filePath === dep.to && (n.id.endsWith(`::${dep.toNodeId}`) || n.id === dep.toNodeId));
    if (!caller || !callee) continue;
    const x1 = caller.x + caller.w;
    const y1 = caller.y + caller.h / 2;
    const x2 = callee.x;
    const y2 = callee.y + callee.h / 2;
    crossLinks.push({
      x1,
      y1,
      x2,
      y2,
      ctrlX: (x1 + x2) / 2,
      ctrlY: Math.min(y1, y2) - 40,
      label: dependencyLabel(dep),
      color: dep.type === 'call' ? '#d97706' : dep.type === 'include' ? '#0284c7' : '#7c3aed',
    });
  }

  return { nodes, edges, regions, crossLinks };
}

function stubFileRoot(path: string, content: string): CodeBlock {
  const name = path.split(/[\\/]/).pop() || path;
  // Lightweight placeholder only ? never extract during render
  return {
    id: `file-${name}`,
    type: 'file',
    name,
    startLine: 1,
    endLine: Math.max(1, content.split(/\r?\n/).length),
    file: path,
    body: content,
    children: [],
  };
}

/** Empty root while structureMap is still loading (no sync extract). */
function placeholderFileRoot(path: string): CodeBlock {
  const name = path.split(/[\\/]/).pop() || path;
  return {
    id: `file-${name}`,
    type: 'file',
    name,
    startLine: 1,
    endLine: 1,
    file: path,
    body: '',
    children: [],
  };
}

function structureFingerprint(f: { path: string; format: string; encoding: string; content: string; codeStructure?: CodeBlock[] }): string {
  const root = f.codeStructure?.[0];
  return `${f.path}|${f.format}|${f.encoding}|${f.content.length}|${root?.endLine ?? 0}|${root?.children?.length ?? 0}`;
}

/** One root per file so ALL top-level blocks stay visible */
function wrapFileRoot(path: string, blocks: CodeBlock[], fullContent?: string): CodeBlock {
  const name = path.split(/[\\/]/).pop() || path;
  if (blocks.length === 1 && (blocks[0].type === 'file' || blocks[0].name === name)) {
    return {
      ...blocks[0],
      file: blocks[0].file || path,
      body: blocks[0].body || fullContent,
    };
  }
  return {
    id: `file-root-${name}`,
    type: 'file',
    name,
    startLine: Math.min(...blocks.map((b) => b.startLine), 1),
    endLine: Math.max(...blocks.map((b) => b.endLine), 1),
    file: path,
    body: fullContent,
    children: blocks,
  };
}

const DiagramViewer: React.FC = () => {
  const { selectedData, selectedFile, selectedNode, setSelectedNode, files, crossFileDependencies } =
    useAnalysisStore();
  const { highlightedNodeIds, matches, currentMatchIndex } = useSearchStore();
  const {
    isExpanded,
    isHidden,
    toggleNode,
    expandAll,
    expandNewIds,
    collapseAll,
    clearHidden,
    expandNode,
    expandAllRecursive,
    collapseAllRecursive,
    pruneFilePaths,
    expandedList,
    hiddenList,
  } = useDiagramState();

  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewportObserver = useRef<ResizeObserver | null>(null);
  const [structureMap, setStructureMap] = useState<Map<string, CodeBlock>>(() => new Map());
  const [forceLarge, setForceLarge] = useState(false);
  const seededKey = useRef('');
  const cameraSeed = useRef('');
  const [transform, setTransform] = useState({ x: 24, y: 24, k: 0.7 });
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [selectedLinkKey, setSelectedLinkKey] = useState<string | null>(null);
  const [exportPickerOpen, setExportPickerOpen] = useState(false);
  const [exportPickPaths, setExportPickPaths] = useState<string[]>([]);
  const [exportBusy, setExportBusy] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef({ active: false, moved: false, sx: 0, sy: 0, ox: 0, oy: 0 });
  const searchJumpKey = useRef('');
  const userPickRef = useRef<string | null>(null);
  /** When true, skip next auto-center on selectedFile (diagram node/link pick must not yank the camera). */
  const suppressFileCameraRef = useRef(false);

  useEffect(() => {
    setForceLarge(false);
  }, [selectedFile?.path]);

  /**
   * Measured through a callback ref, not a mount effect: this component has early-return
   * branches, so the pan/zoom container can mount well after first render. A mount effect
   * would bail on the still-null ref and never retry, leaving the viewport at 0x0 and
   * culling nearly every node.
   */
  const attachContainer = useCallback((el: HTMLDivElement | null) => {
    containerRef.current = el;
    viewportObserver.current?.disconnect();
    viewportObserver.current = null;
    if (!el) return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      setViewport({ width: rect.width, height: rect.height });
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    viewportObserver.current = observer;
  }, []);

  useEffect(() => () => viewportObserver.current?.disconnect(), []);

  const MAX_SAFE_SIZE = 10 * 1024 * 1024;
  const isTooLarge = !!selectedFile && selectedFile.content.length > MAX_SAFE_SIZE && !forceLarge;

  /**
   * Checked files only: once a file is checked it is fully hydrated, so the diagram
   * shows that complete file (not a selected-neighborhood / capped subset).
   */
  const activeFiles = useMemo(
    () => files.filter((f) => f.active && f.loaded && f.format !== 'mindmap'),
    [files],
  );
  /** Loaded but unchecked files referenced by active files ? shown as ghost regions so link lines have endpoints. */
  const inactiveReferencedFiles = useMemo(() => {
    const activeSet = new Set(activeFiles.map((f) => f.path));
    const refPaths = new Set<string>();
    for (const dep of crossFileDependencies) {
      if (dep.reason === 'inactive_target' && dep.to && !activeSet.has(dep.to)) {
        refPaths.add(dep.to);
      }
    }
    return files.filter((f) => f.loaded && refPaths.has(f.path) && !activeSet.has(f.path));
  }, [activeFiles, crossFileDependencies, files]);
  const diagramFiles = useMemo(
    () => [...activeFiles, ...inactiveReferencedFiles],
    [activeFiles, inactiveReferencedFiles],
  );
  const checkedPathsKey = useMemo(() => activeFiles.map((f) => f.path).join('\0'), [activeFiles]);
  const diagramPathsKey = useMemo(() => diagramFiles.map((f) => f.path).join('\0'), [diagramFiles]);
  const activeKey = useMemo(() => diagramFiles.map((f) => structureFingerprint(f)).join(';'), [diagramFiles]);
  const activePaths = useMemo(() => diagramFiles.map((f) => f.path), [diagramPathsKey]);
  const activePathSet = useMemo(() => new Set(activeFiles.map((f) => f.path)), [activeFiles]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const map = new Map<string, CodeBlock>();
      await Promise.all(
        diagramFiles.map(async (f) => {
          try {
            // Reuse store structure for code formats ? avoid second full extract after Save/Open
            if (isCodeDataFormat(f.format) && f.codeStructure?.length) {
              map.set(f.path, wrapFileRoot(f.path, f.codeStructure, f.content));
              return;
            }
            map.set(f.path, await buildFileStructure(f.path, f.content, f.format));
          } catch {
            map.set(f.path, stubFileRoot(f.path, f.content));
          }
        }),
      );
      if (!cancelled) setStructureMap(map);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);

  const prefixedRoots = useMemo(() => {
    const map = new Map<string, CodeBlock>();
    for (const path of activePaths) {
      const root = structureMap.get(path) || placeholderFileRoot(path);
      map.set(path, prefixTree(root, path));
    }
    return map;
  }, [activePaths, structureMap]);

  const prevCheckedPaths = useRef<Set<string>>(new Set());

  // Expand newly added files only. Unchecking / closing a region must never expand others.
  useEffect(() => {
    if (activeFiles.length === 0) {
      seededKey.current = '';
      cameraSeed.current = '';
      prevCheckedPaths.current = new Set();
      return;
    }
    const currentPaths = new Set(activePaths);
    const prev = prevCheckedPaths.current;
    const newPaths = activePaths.filter((p) => !prev.has(p));
    const removedPaths = [...prev].filter((p) => !currentPaths.has(p));
    prevCheckedPaths.current = currentPaths;

    if (removedPaths.length) {
      pruneFilePaths(removedPaths);
    }

    // Removals / structure refreshes: do not touch expand state for existing files.
    if (!newPaths.length) {
      if (cameraSeed.current !== checkedPathsKey) {
        cameraSeed.current = checkedPathsKey;
      }
      return;
    }

    const ids: string[] = [];
    for (const p of newPaths) {
      const root = prefixedRoots.get(p);
      if (root) ids.push(...collectIds([root]));
    }
    if (!ids.length) return;

    const expandKey = `${checkedPathsKey}::${ids.length}::${ids[0]}::${ids[ids.length - 1]}`;
    if (seededKey.current === expandKey) return;
    seededKey.current = expandKey;

    // First population only (prev was empty) -> expandAll; otherwise merge new ids.
    if (prev.size === 0) expandAll(ids);
    else expandNewIds(ids);

    if (!cameraSeed.current) {
      cameraSeed.current = checkedPathsKey;
      setTransform({ x: 20, y: 30, k: Math.min(0.85, 2.2 / Math.max(1, prefixedRoots.size)) });
    } else if (cameraSeed.current !== checkedPathsKey) {
      cameraSeed.current = checkedPathsKey;
    }
  }, [checkedPathsKey, activeFiles.length, prefixedRoots, expandAll, expandNewIds, pruneFilePaths]);

  const isCodeMode = activeFiles.length > 0;
  const previewMode = !!selectedFile && !selectedFile.active && activeFiles.length > 0;

  const { laidOutCode, codeEdges, regions, allNodeIds } = useMemo(() => {
    const nodes: LaidOutBlock[] = [];
    const edges: { sourceId: string; targetId: string }[] = [];
    const regs: RegionBox[] = [];
    const ids: string[] = [];
    let cursorX = 32;

    let fi = 0;
    for (const filePath of activePaths) {
      const raw = prefixedRoots.get(filePath);
      if (!raw) {
        // Should not happen ? still reserve a labeled empty region
        const color = FILE_COLORS[fi % FILE_COLORS.length];
        fi++;
        regs.push({
          x: cursorX,
          y: 8,
          w: NODE_W + 80,
          h: 100,
          label: filePath.split(/[\\/]/).pop() || filePath,
          color,
          filePath,
        });
        cursorX += NODE_W + 80 + COL_GAP;
        continue;
      }
      const color = FILE_COLORS[fi % FILE_COLORS.length];
      fi++;
      ids.push(...collectIds([raw]));

      const filteredList = filterTree([raw], isExpanded, isHidden);
      if (!filteredList.length) {
        regs.push({
          x: cursorX,
          y: 8,
          w: NODE_W + 80,
          h: 100,
          label: `${filePath.split(/[\\/]/).pop()} (folded)`,
          color,
          filePath,
        });
        cursorX += NODE_W + 80 + COL_GAP;
        continue;
      }

      const fileLaid: LaidOutBlock[] = [];
      let yCursor = 52;
      let maxDepth = 1;
      for (const top of filteredList) {
        maxDepth = Math.max(maxDepth, treeDepth(top));
        const piece = layoutTreeInColumn(top, cursorX + 24, yCursor, filePath, color, raw, isHidden, top.id === raw.id);
        if (piece.length) {
          const minY = Math.min(...piece.map((n) => n.y));
          const shift = yCursor - minY;
          for (const n of piece) n.y += shift;
          fileLaid.push(...piece);
          const maxY = Math.max(...piece.map((n) => n.y + NODE_H));
          yCursor = maxY + 28;
        }
        edges.push(...flattenCodeEdges(top));
      }
      nodes.push(...fileLaid);

      const colW = Math.max(
        maxDepth * (NODE_W_MIN + 70) + 64,
        NODE_W_MIN + 120,
        ...(fileLaid.length ? [Math.max(...fileLaid.map((n) => n.x + n.w)) - cursorX + 36] : []),
      );
      const minY = fileLaid.length ? Math.min(...fileLaid.map((n) => n.y)) : 52;
      const maxY = fileLaid.length ? Math.max(...fileLaid.map((n) => n.y + NODE_H)) : 120;
      const maxX = fileLaid.length ? Math.max(...fileLaid.map((n) => n.x + n.w)) : cursorX + colW;
      const w = Math.max(colW, maxX - cursorX + 36);
      const headerH = 58;
      regs.push({
        x: cursorX,
        y: Math.min(minY - headerH, 4),
        w,
        h: maxY - Math.min(minY - headerH, 4) + 48,
        label: filePath.split(/[\\/]/).pop() || filePath,
        color,
        filePath,
      });
      cursorX += w + COL_GAP;
    }

    return { laidOutCode: nodes, codeEdges: edges, regions: regs, allNodeIds: ids };
  }, [activePaths, prefixedRoots, isExpanded, isHidden, expandedList, hiddenList]);

  const visibleWorld = useMemo(() => {
    const margin = 260 / Math.max(transform.k, 0.08);
    return {
      left: (-transform.x) / transform.k - margin,
      top: (-transform.y) / transform.k - margin,
      right: (viewport.width - transform.x) / transform.k + margin,
      bottom: (viewport.height - transform.y) / transform.k + margin,
    };
  }, [transform, viewport]);

  const { visibleNodes, visibleRegions } = useMemo(() => {
    // Culling against an unmeasured viewport would hide almost the whole diagram.
    if (!(viewport.width > 0 && viewport.height > 0)) {
      return {
        visibleNodes: laidOutCode,
        visibleRegions: regions,
      };
    }
    const intersects = (x: number, y: number, w: number, h: number) =>
      x + w >= visibleWorld.left &&
      x <= visibleWorld.right &&
      y + h >= visibleWorld.top &&
      y <= visibleWorld.bottom;
    const nodes = laidOutCode.filter((n) => intersects(n.x, n.y, n.w || NODE_W, NODE_H));
    return {
      visibleNodes: nodes,
      visibleRegions: regions.filter((r) => intersects(r.x, r.y, r.w, r.h)),
    };
  }, [laidOutCode, regions, visibleWorld, viewport]);

  const laidOutById = useMemo(() => new Map(laidOutCode.map((n) => [n.id, n])), [laidOutCode]);
  const visibleCodeEdges = useMemo(() => {
    // Parent-child links stay visible at every zoom/pan as long as the curve
    // itself crosses the viewport ? do not drop them just because a parent
    // or child node was culled.
    if (!(viewport.width > 0 && viewport.height > 0)) return codeEdges;
    return codeEdges.filter((edge) => {
      const source = laidOutById.get(edge.sourceId);
      const target = laidOutById.get(edge.targetId);
      if (!source || !target) return false;
      return parentChildEdgeCrossesView(source, target, visibleWorld);
    });
  }, [codeEdges, laidOutById, visibleWorld, viewport]);
  const nodesByFile = useMemo(() => {
    const index = new Map<string, LaidOutBlock[]>();
    for (const node of laidOutCode) {
      const list = index.get(node.filePath || '') || [];
      list.push(node);
      index.set(node.filePath || '', list);
    }
    return index;
  }, [laidOutCode]);
  const highlightedNodeIdSet = useMemo(() => new Set(highlightedNodeIds), [highlightedNodeIds]);

  const fishboneRaw = useMemo(() => {
    if (isTooLarge || isCodeMode) return null;
    if (!selectedData?.data || (selectedData.data as { isMermaid?: boolean }).isMermaid) return null;
    if ((selectedData.data as { error?: boolean }).error) return null;
    return generateFishboneDiagram(selectedData.data, 6);
  }, [selectedData, isTooLarge, isCodeMode]);

  const fishbone = useMemo(() => {
    if (!fishboneRaw) return null;
    const filterData = (node: DiagramNode): DiagramNode | null => {
      if (isHidden(node.id)) return null;
      const hasKids = !!(node.children && node.children.length);
      if (!hasKids || !isExpanded(node.id)) return { ...node, children: undefined };
      return {
        ...node,
        children: node.children!.map(filterData).filter(Boolean) as DiagramNode[],
      };
    };
    const filtered = filterData(fishboneRaw);
    if (!filtered) return null;
    layoutFishbone(filtered);
    return filtered;
  }, [fishboneRaw, isExpanded, isHidden, expandedList, hiddenList]);

  const dataNodes = useMemo(() => (fishbone ? flattenNodes(fishbone) : []), [fishbone]);
  const dataEdges = useMemo(() => (fishbone ? flattenEdges(fishbone) : []), [fishbone]);
  const dataWidthByDepth = useMemo(() => {
    const map = new Map<number, number>();
    for (const node of dataNodes) {
      const depth = node.depth || 0;
      map.set(
        depth,
        Math.max(map.get(depth) || 160, estimateDataNodeWidth(node.label || node.id)),
      );
    }
    return map;
  }, [dataNodes]);

  const bounds = useMemo(() => {
    if (isCodeMode) {
      if (!laidOutCode.length && !regions.length) return { w: 900, h: 600 };
      const maxX = Math.max(900, ...laidOutCode.map((n) => n.x + n.w), ...regions.map((r) => r.x + r.w));
      const maxY = Math.max(600, ...laidOutCode.map((n) => n.y + NODE_H), ...regions.map((r) => r.y + r.h));
      return { w: maxX + 80, h: maxY + 80 };
    }
    if (!dataNodes.length) return { w: 800, h: 600 };
    return {
      w: Math.max(...dataNodes.map((n) => (n.x || 0) + (dataWidthByDepth.get(n.depth || 0) || 160))) + 80,
      h: Math.max(...dataNodes.map((n) => (n.y || 0) + NODE_H)) + 80,
    };
  }, [isCodeMode, laidOutCode, regions, dataNodes, dataWidthByDepth]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      // Ctrl/Meta + wheel = zoom toward cursor
      if (e.ctrlKey || e.metaKey) {
        setTransform((t) => {
          const factor = e.deltaY < 0 ? 1.12 : 0.89;
          const nextK = Math.min(3.5, Math.max(0.08, t.k * factor));
          return {
            k: nextK,
            x: mx - ((mx - t.x) * nextK) / t.k,
            y: my - ((my - t.y) * nextK) / t.k,
          };
        });
        return;
      }

      // Shift + wheel = horizontal pan (use deltaY when trackpad sends vertical)
      if (e.shiftKey) {
        const dx = e.deltaX !== 0 ? e.deltaX : e.deltaY;
        setTransform((t) => ({ ...t, x: t.x - dx }));
        return;
      }

      // Plain wheel = vertical pan (also honor trackpad horizontal delta)
      setTransform((t) => ({ ...t, x: t.x - e.deltaX, y: t.y - e.deltaY }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [activeFiles.length, isCodeMode, previewMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      const zoomIn = e.key === '+' || e.key === '=' || e.code === 'NumpadAdd';
      const zoomOut = e.key === '-' || e.code === 'NumpadSubtract';
      if (!zoomIn && !zoomOut) return;
      e.preventDefault();
      setTransform((t) => ({
        ...t,
        k: Math.min(3.5, Math.max(0.08, t.k * (zoomIn ? 1.15 : 1 / 1.15))),
      }));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const m = matches[currentMatchIndex];
    if (!m || !isCodeMode) return;
    const rawId = m.nodeId.includes('::') ? m.nodeId.split('::').slice(1).join('::') : m.nodeId;
    const jumpKey = `${currentMatchIndex}|${m.filePath}|${m.nodeId}|${m.lineNumber}`;
    // Only pan once per successful match navigation - do not re-run on every zoom change
    if (searchJumpKey.current === jumpKey) return;
    userPickRef.current = null;

    const candidates = allNodeIds.filter(
      (id) =>
        id === m.nodeId ||
        id === `${m.filePath}::${rawId}` ||
        id.endsWith(`::${rawId}`) ||
        (rawId && id.includes(`::${rawId}`)),
    );
    const targetId = candidates[0] || (m.nodeId.includes('::') ? m.nodeId : `${m.filePath}::${m.nodeId}`);
    for (const root of prefixedRoots.values()) {
      findAncestorIds(root, targetId).forEach(expandNode);
    }
    const t = window.setTimeout(() => {
      if (userPickRef.current) return;
      const node = laidOutCode.find(
        (n) =>
          n.id === targetId ||
          n.id === m.nodeId ||
          n.id.endsWith(`::${rawId}`) ||
          (n.filePath === m.filePath && n.startLine === m.lineNumber),
      );
      if (!node || !containerRef.current) {
        // Layout not ready yet ? keep jumpKey unset so laidOutCode updates retry the pan.
        return;
      }
      searchJumpKey.current = jumpKey;
      const { width, height } = containerRef.current.getBoundingClientRect();
      setTransform((prev) => ({
        ...prev,
        x: width / 2 - (node.x + node.w / 2) * prev.k,
        y: height / 2 - (node.y + NODE_H / 2) * prev.k,
      }));
      setSelectedNode(node);
    }, 16);
    return () => clearTimeout(t);
    // Retry when layout/ids arrive after a search click (file just hydrated / expanded).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMatchIndex, matches, isCodeMode, laidOutCode, allNodeIds]);

  // Quick Open / file-tree selection: center the diagram on that file's region.
  // Diagram node/link clicks must NOT yank the camera (suppressFileCameraRef).
  useEffect(() => {
    if (!isCodeMode || !selectedFile?.path || !containerRef.current) return;
    const focusKey = `file|${selectedFile.path}`;
    if (suppressFileCameraRef.current) {
      suppressFileCameraRef.current = false;
      // Mark this file as "already focused" so region layout refreshes do not re-center later.
      searchJumpKey.current = focusKey;
      return;
    }
    if (matches.length > 0 && matches[currentMatchIndex]?.filePath === selectedFile.path) return;
    const region = regions.find((r) => r.filePath === selectedFile.path);
    if (!region) return;
    // Avoid fighting an in-progress Ctrl+F jump to a node in this file.
    if (typeof searchJumpKey.current === 'string' && searchJumpKey.current.includes(`|${selectedFile.path}|`)) return;
    if (searchJumpKey.current === focusKey) return;
    searchJumpKey.current = focusKey;
    const { width, height } = containerRef.current.getBoundingClientRect();
    setTransform((prev) => ({
      ...prev,
      x: width / 2 - (region.x + region.w / 2) * prev.k,
      y: height / 2 - (region.y + Math.min(region.h, 240) / 2) * prev.k,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFile?.path, regions, isCodeMode]);

  const fitView = useCallback(() => {
    if (!containerRef.current) return;
    const { width, height } = containerRef.current.getBoundingClientRect();
    const scale = Math.min(width / bounds.w, height / Math.max(bounds.h, 1), 1) * 0.92;
    setTransform({ x: 16, y: 16, k: Math.max(0.08, scale) });
  }, [bounds]);

  const handleExport = async () => {
    if (!activeFiles.length) {
      window.alert('Check at least one file in the file tree before exporting the diagram.');
      return;
    }
    setExportPickPaths(activeFiles.map((f) => f.path));
    setExportPickerOpen(true);
  };

  const confirmExport = async () => {
    const selected = exportPickPaths.filter((p) => activeFiles.some((f) => f.path === p));
    if (!selected.length) {
      window.alert('Select at least one checked file to export.');
      return;
    }
    const api = window.electronAPI;
    if (!api?.exportDiagramDialog || !api.exportDiagramWrite) {
      window.alert('Export is only available in the desktop app.');
      return;
    }
    setExportBusy(true);
    try {
      // Save dialog opens immediately after confirming file selection.
      const choice = await api.exportDiagramDialog();
      if (!choice.success || !choice.path || !choice.format) return;
      const model = buildFullExportModel(selected, prefixedRoots, crossFileDependencies);
      const { svg, width, height } = buildDiagramExportSvg(model);
      if (choice.format === 'png') {
        const png = await svgToPngBytes(svg, width, height, 2);
        await api.exportDiagramWrite(choice.path, { format: 'png', content: Array.from(png) });
      } else if (choice.format === 'html') {
        await api.exportDiagramWrite(choice.path, { format: 'html', content: wrapSvgAsHtml(svg) });
      } else {
        await api.exportDiagramWrite(choice.path, { format: 'svg', content: svg });
      }
      setExportPickerOpen(false);
    } catch (error) {
      console.error('Failed to export diagram:', error);
      window.alert('Export failed. See console for details.');
    } finally {
      setExportBusy(false);
    }
  };

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onMenuExport) return;
    const onExport = () => {
      void handleExport();
    };
    api.onMenuExport(onExport);
  }, [activeFiles.length]);

  const uncheckFileRegion = useCallback(
    (filePath: string) => {
      const state = useAnalysisStore.getState();
      const idx = state.files.findIndex((f) => f.path === filePath);
      if (idx < 0) return;
      // Only uncheck ? never toggle back on if state already flipped.
      if (!state.files[idx]?.active) return;
      state.toggleFileActive(idx);
    },
    [],
  );

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest?.('[data-expand-btn],[data-hide-btn],[data-node],[data-cross-link],[data-region-btn]')) return;
    dragRef.current = { active: true, moved: false, sx: e.clientX, sy: e.clientY, ox: transform.x, oy: transform.y };
    setIsDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.sx;
    const dy = e.clientY - dragRef.current.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) dragRef.current.moved = true;
    setTransform((t) => ({
      ...t,
      x: dragRef.current.ox + dx,
      y: dragRef.current.oy + dy,
    }));
  };
  const onPointerUp = () => {
    if (dragRef.current.active && !dragRef.current.moved) setSelectedLinkKey(null);
    dragRef.current.active = false;
    setIsDragging(false);
  };

  const selectedId = selectedNode && 'id' in selectedNode ? selectedNode.id : null;
  const currentSearchId = matches[currentMatchIndex]?.nodeId;
  const nodeById = new Map(laidOutCode.map((n) => [n.id, n]));

  const panToLaidOut = useCallback((node: LaidOutBlock) => {
    if (!containerRef.current) return;
    const { width, height } = containerRef.current.getBoundingClientRect();
    setTransform((prev) => ({
      ...prev,
      x: width / 2 - (node.x + node.w / 2) * prev.k,
      y: height / 2 - (node.y + NODE_H / 2) * prev.k,
    }));
  }, []);

  const selectDiagramNode = useCallback(
    (node: LaidOutBlock | CodeBlock) => {
      userPickRef.current = node.id;
      // Node pick must keep the current viewport; file-centering effect is suppressed.
      suppressFileCameraRef.current = true;
      expandNode(node.id);
      setSelectedNode(node);
      // If selectedFile/regions do not change, the suppress effect never runs ? clear leftover.
      window.setTimeout(() => {
        suppressFileCameraRef.current = false;
      }, 0);
    },
    [expandNode, setSelectedNode],
  );

  const focusCrossLink = useCallback((dep: FileDependency, _caller: LaidOutBlock, _callee: LaidOutBlock) => {
    // Highlight the link only: keep camera, do not select/expand endpoints (avoids layout + file-center jumps).
    setSelectedLinkKey(crossLinkKey(dep));
  }, []);

  const findBlockById = useCallback(
    (id: string): CodeBlock | undefined => {
      for (const root of prefixedRoots.values()) {
        const hit = findCodeBlock(root, id);
        if (hit) return hit;
      }
      return undefined;
    },
    [prefixedRoots],
  );

  /**
   * Tree navigation on visible nodes:
   * Left = parent, Right = horizontally nearest child, Up/Down = siblings.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const left = e.key === 'ArrowLeft';
      const right = e.key === 'ArrowRight';
      const up = e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K';
      const down = e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J';
      if (!left && !right && !up && !down) return;
      if (!laidOutCode.length) return;

      e.preventDefault();

      const visible = new Set(laidOutCode.map((n) => n.id));
      const parentOf = new Map<string, string>();
      const kidsOf = new Map<string, string[]>();
      for (const ege of codeEdges) {
        if (!visible.has(ege.sourceId) || !visible.has(ege.targetId)) continue;
        parentOf.set(ege.targetId, ege.sourceId);
        const list = kidsOf.get(ege.sourceId) || [];
        list.push(ege.targetId);
        kidsOf.set(ege.sourceId, list);
      }
      const laidKids = (ids: string[]) =>
        [...ids]
          .map((id) => nodeById.get(id))
          .filter((n): n is LaidOutBlock => !!n);

      const byY = (ids: string[]) => laidKids(ids).sort((a, b) => a.y - b.y || a.x - b.x);

      const nearestByY = (nodes: LaidOutBlock[], y: number) => {
        if (!nodes.length) return undefined;
        const cy = y + NODE_H / 2;
        return nodes.reduce((best, n) =>
          Math.abs(n.y + NODE_H / 2 - cy) < Math.abs(best.y + NODE_H / 2 - cy) ? n : best,
        );
      };

      const matchCurrent = (): LaidOutBlock | undefined => {
        if (!selectedId) return undefined;
        return (
          laidOutCode.find((n) => n.id === selectedId) ||
          laidOutCode.find((n) => n.id.endsWith(`::${selectedId}`) || selectedId.endsWith(`::${n.id}`))
        );
      };

      const roots = laidOutCode.filter((n) => !parentOf.has(n.id)).sort((a, b) => a.y - b.y || a.x - b.x);
      const current = matchCurrent();

      const go = (node: LaidOutBlock | CodeBlock | undefined) => {
        if (!node) return;
        selectDiagramNode(node);
        const laid = 'x' in node ? (node as LaidOutBlock) : nodeById.get(node.id);
        if (laid) panToLaidOut(laid);
      };

      if (!current) {
        go(down || right ? roots[0] || laidOutCode[0] : roots[roots.length - 1] || laidOutCode[laidOutCode.length - 1]);
        return;
      }

      if (left) {
        const pid = parentOf.get(current.id);
        go(pid ? nodeById.get(pid) : current);
        return;
      }

      if (right) {
        const visKids = laidKids(kidsOf.get(current.id) || []);
        if (visKids.length) {
          go(nearestByY(visKids, current.y));
          return;
        }
        if (current.hasChildrenOrig && current.origChildren?.length) {
          expandNode(current.id);
          const origLaid = current.origChildren
            .map((c) => nodeById.get(c.id))
            .filter((n): n is LaidOutBlock => !!n);
          if (origLaid.length) {
            go(nearestByY(origLaid, current.y));
            return;
          }
          const orig = findBlockById(current.id);
          const kids = orig?.children || [];
          if (!kids.length) return;
          const weights = kids.map(treeLeafCount);
          const total = weights.reduce((a, b) => a + b, 0);
          let cursor = current.y - ((total - 1) * TREE_V_GAP) / 2;
          let best = kids[0];
          let bestDist = Infinity;
          kids.forEach((child, i) => {
            const cy = cursor + ((weights[i] - 1) * TREE_V_GAP) / 2;
            const dist = Math.abs(cy - current.y);
            if (dist < bestDist) {
              bestDist = dist;
              best = child;
            }
            cursor += weights[i] * TREE_V_GAP;
          });
          go(best);
        }
        return;
      }

      const pid = parentOf.get(current.id);
      const siblings = pid ? byY(kidsOf.get(pid) || []) : roots;
      const idx = siblings.findIndex((n) => n.id === current.id);
      const at = idx < 0 ? 0 : idx;
      if (down) go(siblings[Math.min(siblings.length - 1, at + 1)] || current);
      else go(siblings[Math.max(0, at - 1)] || current);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [laidOutCode, codeEdges, selectedId, selectDiagramNode, expandNode, panToLaidOut, findBlockById]);

  const crossLinks = useMemo(() => {
    const links: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      label: string;
      tooltip: string;
      kind: DependencyKind;
      dep: FileDependency;
      caller: LaidOutBlock;
      callee: LaidOutBlock;
      inactive?: boolean;
    }[] = [];

    for (const dep of crossFileDependencies) {
      if (dep.status === 'missing' && dep.reason !== 'inactive_target') continue;
      const caller = resolveVisibleEndpoint(laidOutCode, dep.from, dep.fromNodeId, dep.lineNumber, nodesByFile);
      const callee = resolveVisibleEndpoint(
        laidOutCode,
        dep.to,
        dep.toNodeId,
        dep.definedLine ?? (dep.type === 'call' ? undefined : 1),
        nodesByFile,
      );
      if (!caller || !callee || caller.id === callee.id) continue;
      links.push({
        x1: caller.x + caller.w,
        y1: caller.y + NODE_H / 2,
        x2: callee.x,
        y2: callee.y + NODE_H / 2,
        label: dependencyLabel(dep),
        tooltip: depTooltip(dep),
        kind: dep.type,
        dep,
        caller,
        callee,
        inactive: dep.reason === 'inactive_target',
      });
    }
    return links;
  }, [crossFileDependencies, laidOutCode, nodesByFile]);

  const linkSummary = useMemo(
    () => summarizeCrossFileLinks(crossFileDependencies),
    [crossFileDependencies],
  );
  // Curve geometry is bound to the link itself so selection re-ordering never moves a line.
  const positionedCrossLinks = useMemo(
    () =>
      [...crossLinks]
        .sort(
          (a, b) =>
            a.caller.y - b.caller.y ||
            a.dep.lineNumber - b.dep.lineNumber ||
            a.callee.y - b.callee.y ||
            a.label.localeCompare(b.label),
        )
        .map((link, i) => {
        const bump = (i % 5) * 8 + (link.kind === 'call' ? 18 : 32);
        // Quadratic B?zier midpoint: this places the horizontal tick directly on its link.
        const tickX = (link.x1 + 2 * ((link.x1 + link.x2) / 2) + link.x2) / 4;
        const tickY = (link.y1 + 2 * ((link.y1 + link.y2) / 2 - bump) + link.y2) / 4;
        return {
          ...link,
          key: crossLinkKey(link.dep),
          bump,
          ctrlX: (link.x1 + link.x2) / 2,
          ctrlY: (link.y1 + link.y2) / 2 - bump,
          tickX,
          tickY,
        };
      }),
    [crossLinks],
  );
  // Cross-file links stay visible at every zoom level (never viewport-culled).
  const orderedCrossLinks = useMemo(() => {
    if (!selectedLinkKey) return positionedCrossLinks;
    const rest: typeof positionedCrossLinks = [];
    let selected: (typeof positionedCrossLinks)[number] | null = null;
    for (const link of positionedCrossLinks) {
      if (link.key === selectedLinkKey) selected = link;
      else rest.push(link);
    }
    return selected ? [...rest, selected] : rest;
  }, [positionedCrossLinks, selectedLinkKey]);
  // No checked files -> blank canvas (mind maps use their own editor)
  if (selectedFile?.format === 'mindmap' && selectedFile.loaded) {
    return <MindMapCanvas filePath={selectedFile.path} content={selectedFile.content} />;
  }

  if (activeFiles.length === 0) {
    return <div className="flex-1 bg-gray-950 min-w-0" />;
  }

  if (previewMode && selectedFile) {
    const name = selectedFile.path.split(/[\\/]/).pop() || selectedFile.path;
    const lines = selectedFile.content.split(/\r?\n/);
    return (
      <div className="flex-1 flex flex-col bg-gray-950 overflow-hidden min-w-0 select-none">
        <div className="px-3 py-2 border-b border-gray-800 bg-amber-950/40 shrink-0">
          <h2 className="text-sm font-semibold text-amber-100 truncate">Quick preview | {name}</h2>
          <p className="text-[10px] text-amber-200/70">
            File is not checked - check the box to add it to the diagram. Format: {selectedFile.format.toUpperCase()} |{' '}
            {lines.length} lines
          </p>
        </div>
        <pre
          className="flex-1 overflow-auto p-4 text-[11px] leading-relaxed text-gray-200 whitespace-pre"
          style={{ fontFamily: FONT, userSelect: 'text' }}
        >
          {selectedFile.content}
        </pre>
      </div>
    );
  }

  if (!isCodeMode) {
    return <div className="flex-1 bg-gray-950 min-w-0" />;
  }

  const renderBtns = (node: LaidOutBlock) => {
    const expanded = isExpanded(node.id);
    const hasKids = !!node.hasChildrenOrig;
    const childN = node.childCountOrig || 0;
    if (!hasKids) return null;

    return (
      <g
        data-expand-btn="1"
        transform={`translate(14, ${NODE_H / 2})`}
        style={{ cursor: 'pointer' }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (e.shiftKey) {
            if (expanded) collapseAllRecursive(node.id, allNodeIds);
            else expandAllRecursive(node.id, allNodeIds);
          } else {
            toggleNode(node.id);
          }
        }}
      >
        {/* Expand/collapse: geometrically centered +/- inside circle */}
        <circle cx={0} cy={0} r={8} fill="var(--cm-node-fill)" stroke="var(--cm-node-text)" strokeWidth={1.25} opacity={0.95} />
        {expanded ? (
          <line
            x1={-4}
            y1={0}
            x2={4}
            y2={0}
            stroke="var(--cm-node-text)"
            strokeWidth={2}
            strokeLinecap="round"
            style={{ pointerEvents: 'none' }}
          />
        ) : (
          <>
            <line
              x1={-4}
              y1={0}
              x2={4}
              y2={0}
              stroke="var(--cm-node-text)"
              strokeWidth={2}
              strokeLinecap="round"
              style={{ pointerEvents: 'none' }}
            />
            <line
              x1={0}
              y1={-4}
              x2={0}
              y2={4}
              stroke="var(--cm-node-text)"
              strokeWidth={2}
              strokeLinecap="round"
              style={{ pointerEvents: 'none' }}
            />
          </>
        )}
        {!expanded && childN > 0 && (
          <title>{`${childN} children - click to expand`}</title>
        )}
      </g>
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-gray-950 overflow-hidden min-w-0 relative">
      {exportPickerOpen && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-4">
          <div className="w-[min(480px,94vw)] max-h-[80vh] flex flex-col rounded-lg border border-gray-700 bg-gray-900 shadow-2xl">
            <div className="px-4 py-3 border-b border-gray-800">
              <h3 className="text-sm font-semibold text-white">Export diagram</h3>
              <p className="text-[11px] text-gray-400 mt-1">
                Check the files to include. Export builds a full vector (SVG/HTML) or PNG screenshot with nodes, labels, and parent-child links.
              </p>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-2 min-h-0">
              {activeFiles.length === 0 ? (
                <p className="text-xs text-amber-300 px-1 py-4">No checked files. Check files in the tree first.</p>
              ) : (
                activeFiles.map((f) => {
                  const checked = exportPickPaths.includes(f.path);
                  return (
                    <label
                      key={f.path}
                      className="flex items-start gap-2 px-2 py-1.5 rounded hover:bg-gray-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={checked}
                        onChange={() => {
                          setExportPickPaths((prev) =>
                            checked ? prev.filter((p) => p !== f.path) : [...prev, f.path],
                          );
                        }}
                      />
                      <span className="min-w-0">
                        <span className="block text-[12px] text-white truncate">{fileBaseName(f.path)}</span>
                        <span className="block text-[10px] text-gray-500 truncate" title={f.path}>
                          {displayFilePath(f.path)}
                        </span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>
            <div className="px-3 py-2 border-t border-gray-800 flex items-center justify-between gap-2">
              <div className="flex gap-1">
                <button
                  type="button"
                  className="px-2 py-1 text-[10px] rounded bg-gray-800 text-gray-300 hover:bg-gray-700"
                  onClick={() => setExportPickPaths(activeFiles.map((f) => f.path))}
                >
                  All
                </button>
                <button
                  type="button"
                  className="px-2 py-1 text-[10px] rounded bg-gray-800 text-gray-300 hover:bg-gray-700"
                  onClick={() => setExportPickPaths([])}
                >
                  None
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="px-3 py-1.5 text-xs rounded bg-gray-800 text-gray-300 hover:bg-gray-700"
                  disabled={exportBusy}
                  onClick={() => setExportPickerOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="px-3 py-1.5 text-xs rounded bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50"
                  disabled={exportBusy || exportPickPaths.length === 0}
                  onClick={() => void confirmExport()}
                >
                  {exportBusy ? 'Exporting...' : 'Save...'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <div className="px-3 py-2 border-b border-gray-800 bg-gray-900/50 flex items-center justify-between shrink-0 gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white truncate">
            Fishbone | {regions.length}/{activeFiles.length} file regions
          </h2>
          <p className="text-[10px] text-gray-500">
            {laidOutCode.length} nodes
            {linkSummary.resolved > 0 && ` | ${crossLinks.length} links`}
            {linkSummary.missing > 0 && ` | ${linkSummary.missing} unresolved`}
            {hiddenList.length > 0 && ` | ${hiddenList.length} hidden`}
          </p>
          {linkSummary.missing > 0 && (
            <p className="text-[10px] text-amber-400/90 truncate" title="Check both files are enabled and the import/include path is correct">
              Enable both files / check the path
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={() => expandAll(allNodeIds)} className="px-2 py-1 text-[10px] bg-blue-700/80 hover:bg-blue-600 rounded text-white">
            Expand All
          </button>
          <button type="button" onClick={() => collapseAll()} className="px-2 py-1 text-[10px] bg-gray-700 hover:bg-gray-600 rounded text-white">
            Collapse
          </button>
          {hiddenList.length > 0 && (
            <button type="button" onClick={() => clearHidden()} className="px-2 py-1 text-[10px] bg-rose-800 hover:bg-rose-700 rounded text-white flex items-center gap-1">
              <Eye size={12} /> Show hidden
            </button>
          )}
          <button type="button" onClick={() => setTransform((t) => ({ ...t, k: Math.min(3.5, t.k * 1.2) }))} className="p-1.5 hover:bg-gray-800 rounded text-gray-300">
            <ZoomIn size={14} />
          </button>
          <span className="text-[10px] text-gray-500 w-9 text-center">{Math.round(transform.k * 100)}%</span>
          <button type="button" onClick={() => setTransform((t) => ({ ...t, k: Math.max(0.08, t.k / 1.2) }))} className="p-1.5 hover:bg-gray-800 rounded text-gray-300">
            <ZoomOut size={14} />
          </button>
          <button type="button" onClick={fitView} className="p-1.5 hover:bg-gray-800 rounded text-gray-300">
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            onClick={handleExport}
            data-action="export"
            className="p-1.5 hover:bg-gray-800 rounded text-gray-300"
            title="Export diagram (SVG / PNG / HTML) - Ctrl+E"
          >
            <Download size={14} />
          </button>
        </div>
      </div>

      <div
        ref={attachContainer}
        className="flex-1 overflow-hidden relative touch-none select-none"
        style={{
          cursor: isDragging ? GRABBING_HAND_CURSOR : OPEN_HAND_CURSOR,
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        <svg
          ref={svgRef}
          className="codemap-diagram w-full h-full select-none"
          overflow="visible"
          style={{
            background: 'radial-gradient(ellipse at center, var(--cm-diagram-bg0) 0%, var(--cm-diagram-bg1) 100%)',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            overflow: 'visible',
          }}
        >
          <defs>
            <marker id="arrowhead" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill="#6b7280" />
            </marker>
            <marker id="arrow-cross" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill="#a16207" />
            </marker>
            <marker id="arrow-call" markerWidth="7" markerHeight="5" refX="7" refY="2.5" orient="auto">
              <polygon points="0 0, 7 2.5, 0 5" fill="#b45309" fillOpacity="0.9" />
            </marker>
            <marker id="arrow-include" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill="#0369a1" />
            </marker>
            <marker id="arrow-resource" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill="#047857" />
            </marker>
            <marker id="arrow-ref" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill="#6d28d9" />
            </marker>
            <marker id="arrow-selected" markerWidth="9" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 9 3.5, 0 7" fill="#fde047" />
            </marker>
            <filter id="nodeShadow">
              <feDropShadow dx="0" dy="1" stdDeviation="2" floodOpacity="0.35" />
            </filter>
          </defs>
          <g transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}>
            {isCodeMode ? (
              <>
                {visibleRegions.map((r) => {
                  const root = prefixedRoots.get(r.filePath);
                  const pathLabel = displayFilePath(r.filePath);
                  const nameLabel = fileBaseName(r.filePath);
                  const pad = 14 / Math.max(transform.k, 0.08);
                  const stickyY = Math.max(
                    r.y + 16,
                    Math.min(visibleWorld.top + pad, r.y + Math.max(28, r.h - 28)),
                  );
                  const isGhostRegion = !activePathSet.has(r.filePath);
                  return (
                  <g key={r.filePath}>
                    <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={10} fill={`${r.color}${isGhostRegion ? '10' : '18'}`} stroke={r.color} strokeWidth={1.5} strokeDasharray={isGhostRegion ? '4 4' : '5 3'} strokeOpacity={isGhostRegion ? 0.55 : 1} />
                    <rect
                      x={r.x + 4}
                      y={stickyY - 14}
                      width={Math.max(80, r.w - 8)}
                      height={40}
                      rx={6}
                      fill="var(--cm-diagram-bg0)"
                      fillOpacity={0.88}
                    />
                    <text x={r.x + 12} y={stickyY} fill={r.color} fontSize={14} fontWeight="700" fontFamily={FONT}>
                      {nameLabel}
                    </text>
                    <text
                      x={r.x + 12}
                      y={stickyY + 16}
                      fill="var(--cm-node-sub)"
                      fontSize={11}
                      fontFamily={FONT}
                    >
                      {pathLabel}
                    </text>
                    <g
                      data-region-btn="1"
                      transform={`translate(${r.x + r.w - 40}, ${stickyY - 2})`}
                      style={{ cursor: 'pointer' }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (root) collapseAllRecursive(root.id, allNodeIds);
                      }}
                    >
                      <title>Collapse file</title>
                      <rect x={-8} y={-8} width={16} height={16} rx={3} fill="#111827" stroke="#9ca3af" strokeWidth={1} />
                      <path d="M-4 0 H4" stroke="#e5e7eb" strokeWidth={1.6} strokeLinecap="round" />
                    </g>
                    <g
                      data-region-btn="1"
                      data-hide-file-btn="1"
                      transform={`translate(${r.x + r.w - 18}, ${stickyY - 2})`}
                      style={{ cursor: 'pointer' }}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        // Same as unchecking the file in the file tree ? never expands other files.
                        uncheckFileRegion(r.filePath);
                      }}
                    >
                      <title>Hide file (uncheck)</title>
                      <rect x={-8} y={-8} width={16} height={16} rx={3} fill="#111827" stroke="#f87171" strokeWidth={1} />
                      <path d="M-3.5 -3.5 L3.5 3.5 M3.5 -3.5 L-3.5 3.5" stroke="#fca5a5" strokeWidth={1.6} strokeLinecap="round" />
                    </g>
                  </g>
                  );
                })}

                {visibleCodeEdges.map(({ sourceId, targetId }) => {
                  const s = nodeById.get(sourceId);
                  const t = nodeById.get(targetId);
                  if (!s || !t) return null;
                  const x1 = s.x + (s.w || NODE_W);
                  const y1 = s.y + NODE_H / 2;
                  const x2 = t.x;
                  const y2 = t.y + NODE_H / 2;
                  const mx = (x1 + x2) / 2;
                  return (
                    <path key={`${sourceId}->${targetId}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke="#4b5563" strokeWidth={1.5} vectorEffect="non-scaling-stroke" markerEnd="url(#arrowhead)" />
                  );
                })}

                {orderedCrossLinks.map((l, i) => {
                  const selected = selectedLinkKey === l.key;
                  const vis = linkVisual(l.kind);
                  const mx = l.ctrlX;
                  const my = l.ctrlY;
                  const dimmed = (!!selectedLinkKey && !selected) || !!l.inactive;
                  const linkOpacity = selected ? 1 : l.inactive ? 0.42 : dimmed ? 0.18 : 1;
                  return (
                    <g
                      key={`x-${i}-${l.kind}-${l.dep.from}-${l.dep.to}-${l.label}`}
                      data-cross-link="1"
                      data-selected-link={selected ? '1' : undefined}
                      style={{ cursor: 'pointer' }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        focusCrossLink(l.dep, l.caller, l.callee);
                      }}
                    >
                      <title>{l.tooltip}</title>
                      <path
                        d={`M${l.x1},${l.y1} Q${mx},${my} ${l.x2},${l.y2}`}
                        fill="none"
                        stroke={selected ? '#fde047' : vis.stroke}
                        strokeWidth={(selected ? vis.width + 6 : vis.width) + 8}
                        strokeOpacity={0}
                      />
                      <path
                        d={`M${l.x1},${l.y1} Q${mx},${my} ${l.x2},${l.y2}`}
                        fill="none"
                        stroke={selected ? '#fde047' : vis.stroke}
                        strokeWidth={selected ? vis.width + 2.2 : vis.width}
                        strokeOpacity={linkOpacity}
                        strokeDasharray={selected ? undefined : vis.dash}
                        markerEnd={selected ? 'url(#arrow-selected)' : vis.marker}
                      />
                    </g>
                  );
                })}

                {visibleNodes.map((node) => {
                  const selected = selectedId === node.id;
                  const onSelectedLink =
                    !!selectedLinkKey &&
                    orderedCrossLinks.some(
                      (l) =>
                        crossLinkKey(l.dep) === selectedLinkKey &&
                        (l.caller.id === node.id || l.callee.id === node.id),
                    );
                  const highlighted =
                    highlightedNodeIdSet.has(node.id) ||
                    [...highlightedNodeIdSet].some((hid) => node.id.endsWith(`::${hid}`));
                  const isSearchCurrent =
                    !!currentSearchId && (node.id === currentSearchId || node.id.endsWith(`::${currentSearchId}`));
                  const color = /^#INCLUDE\b/i.test(node.name || '')
                    ? '#38bdf8'
                    : node.regionColor || getBlockColor(node.type);
                  const label = codeNodeLabel(node);
                  const nw = node.w || NODE_W_MIN;

                  return (
                    <g
                      key={node.id}
                      data-node={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      style={{ cursor: 'pointer' }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        if ((e.target as Element).closest?.('[data-expand-btn],[data-hide-btn]')) return;
                        selectDiagramNode(node);
                      }}
                    >
                      <title>{node.name || node.id}</title>
                      <rect
                        width={nw}
                        height={NODE_H}
                        rx={6}
                        fill={
                          selected || isSearchCurrent
                            ? color
                            : highlighted
                              ? 'var(--cm-panel-2)'
                              : 'var(--cm-node-fill)'
                        }
                        stroke={
                          onSelectedLink
                            ? '#fde047'
                            : isSearchCurrent
                              ? '#fbbf24'
                              : highlighted
                                ? '#60a5fa'
                                : color
                        }
                        strokeWidth={selected || isSearchCurrent || highlighted || onSelectedLink ? 3 : 1.5}
                        filter="url(#nodeShadow)"
                      />
                      {renderBtns(node)}
                      <text
                        x={nw / 2}
                        y={26}
                        textAnchor="middle"
                        fill="var(--cm-node-text)"
                        fontSize={13}
                        fontFamily={FONT}
                        fontWeight="600"
                        style={{ pointerEvents: 'none', userSelect: 'none' }}
                      >
                        {label}
                      </text>
                      <text
                        x={nw / 2}
                        y={46}
                        textAnchor="middle"
                        fill="var(--cm-node-sub)"
                        fontSize={11}
                        fontFamily={FONT}
                        style={{ pointerEvents: 'none', userSelect: 'none' }}
                      >
                        {(node.childCountOrig || 0) > 0 && !isExpanded(node.id)
                          ? `${node.type} | ${node.childCountOrig} keys`
                          : `${node.type} | L${node.startLine}-${node.endLine}`}
                      </text>
                    </g>
                  );
                })}
              </>
            ) : fishbone ? (
              <>
                {dataEdges.map(({ source, target }) => {
                  const sw = dataWidthByDepth.get(source.depth || 0) || 160;
                  const x1 = (source.x || 0) + sw;
                  const y1 = (source.y || 0) + NODE_H / 2;
                  const x2 = target.x || 0;
                  const y2 = (target.y || 0) + NODE_H / 2;
                  const mx = (x1 + x2) / 2;
                  return (
                    <path key={`${source.id}->${target.id}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke="#4b5563" strokeWidth={1.5} markerEnd="url(#arrowhead)" />
                  );
                })}
                {dataNodes.map((node) => {
                  const nw = dataWidthByDepth.get(node.depth || 0) || 160;
                  return (
                  <g
                    key={node.id}
                    data-node={node.id}
                    transform={`translate(${node.x || 0}, ${node.y || 0})`}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setSelectedNode(node)}
                  >
                    <title>{String(node.label)}</title>
                    <rect width={nw} height={NODE_H} rx={6} fill={selectedId === node.id ? node.color || '#3b82f6' : '#1f2937'} stroke={node.color || '#3b82f6'} strokeWidth={selectedId === node.id ? 2.5 : 1.5} />
                    <text x={nw / 2} y={NODE_H / 2 + 1} textAnchor="middle" dominantBaseline="middle" fill="#e5e7eb" fontSize={13} fontFamily={FONT} style={{ pointerEvents: 'none' }}>
                      {(() => {
                        const raw = String(node.label).replace(/\s+/g, ' ').trim();
                        return raw.length > 36 ? `${raw.slice(0, 35)}...` : raw;
                      })()}
                    </text>
                  </g>
                  );
                })}

                {/* One red horizontal tick is stamped directly on every link.
                    The source-code order is retained in positionedCrossLinks, so
                    earlier calls appear above later calls when the diagram is read top-to-bottom. */}
                {positionedCrossLinks.map((link) => {
                  const selected = selectedLinkKey === link.key;
                  return (
                    <g
                      key={`tick-${link.key}`}
                      data-link-annotations="1"
                      data-cross-link="1"
                      style={{ cursor: 'pointer' }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        focusCrossLink(link.dep, link.caller, link.callee);
                      }}
                    >
                      <title>{link.tooltip}</title>
                      <line
                        x1={link.tickX - 9}
                        y1={link.tickY}
                        x2={link.tickX + 9}
                        y2={link.tickY}
                        stroke={selected ? '#fde047' : '#f43f5e'}
                        strokeWidth={selected ? 3.2 : 2}
                        strokeLinecap="round"
                      />
                    </g>
                  );
                })}
              </>
            ) : (
              <text x={40} y={40} fill="#9ca3af" fontFamily={FONT}>
                Checked files have no diagram yet
              </text>
            )}
          </g>
        </svg>
      </div>
    </div>
  );
};

export default React.memo(DiagramViewer);
