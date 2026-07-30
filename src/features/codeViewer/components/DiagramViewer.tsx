import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useAnalysisStore } from '../../../store/analysisStore';
import {
  generateFishboneDiagram,
  flattenNodes,
  flattenEdges,
  layoutFishbone,
  DiagramNode,
} from '../../../utils/diagramGenerator';
import { CodeBlock, getBlockColor, extractCodeStructure } from '../../../utils/codeExtractor';
import { buildFileStructure } from '../../../utils/fileStructure';
import { useDiagramState } from '../hooks/useDiagramState';
import { useSearchStore } from '../../../store/searchStore';
import { Download, ZoomIn, ZoomOut, Maximize2, Eye } from 'lucide-react';

const NODE_W = 200;
const NODE_H = 58;
/** Wide gap between file groups so regions stay distinct */
const COL_GAP = 160;
const FONT = '"Noto Sans JP", "Noto Sans", "Yu Gothic UI", Meiryo, "MS Gothic", sans-serif';
const FILE_COLORS = ['#3b82f6', '#a855f7', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'];

interface LaidOutBlock extends CodeBlock {
  x: number;
  y: number;
  filePath?: string;
  regionColor?: string;
  hasChildrenOrig?: boolean;
  /** Direct children currently folded into this node */
  foldedChildCount?: number;
  foldedChildIds?: string[];
  origChildren?: { id: string; name: string }[];
  isFileRoot?: boolean;
}

interface ChildPickerState {
  parentId: string;
  x: number;
  y: number;
  children: { id: string; name: string; hidden: boolean }[];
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
  const H_GAP = 70;
  const V_GAP = 68;
  const out: LaidOutBlock[] = [];

  const leafCount = (n: CodeBlock): number => {
    if (!n.children?.length) return 1;
    return n.children.reduce((s, c) => s + leafCount(c), 0);
  };

  const assign = (n: CodeBlock, depth: number, yCenter: number, fileRoot: boolean) => {
    const orig = findCodeBlock(rawRoot, n.id);
    const foldedChildIds = (orig?.children || []).filter((c) => isHidden(c.id)).map((c) => c.id);
    out.push({
      ...n,
      x: originX + depth * (NODE_W + H_GAP),
      y: originY + yCenter,
      filePath,
      regionColor,
      hasChildrenOrig: !!(orig?.children && orig.children.length > 0),
      foldedChildCount: foldedChildIds.length,
      foldedChildIds,
      origChildren: (orig?.children || []).map((c) => ({ id: c.id, name: c.name })),
      isFileRoot: fileRoot,
    });
    if (!n.children?.length) return;
    const weights = n.children.map(leafCount);
    const total = weights.reduce((a, b) => a + b, 0);
    let cursor = yCenter - ((total - 1) * V_GAP) / 2;
    n.children.forEach((child, i) => {
      const span = (weights[i] - 1) * V_GAP;
      assign(child, depth + 1, cursor + span / 2, false);
      cursor += weights[i] * V_GAP;
    });
  };

  assign(root, 0, Math.max(leafCount(root) * V_GAP, 160) / 2, isFileRoot);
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

function treeDepth(n: CodeBlock): number {
  if (!n.children?.length) return 1;
  return 1 + Math.max(...n.children.map(treeDepth));
}

function codeNodeLabel(node: CodeBlock): string {
  const name = node.name || node.id;
  if (node.type === 'file') return name.length > 22 ? name.slice(0, 20) + '...' : name;
  return name.length > 18 ? name.slice(0, 16) + '...' : name;
}

function stubFileRoot(path: string, content: string, formatHint?: string): CodeBlock {
  const name = path.split(/[\\/]/).pop() || path;
  try {
    const extracted = extractCodeStructure(content, path, formatHint);
    if (extracted.length) return wrapFileRoot(path, extracted, content);
  } catch {
    /* ignore */
  }
  return {
    id: `file-${name}`,
    type: 'file',
    name,
    startLine: 1,
    endLine: content.split(/\r?\n/).length,
    file: path,
    body: content,
    children: [],
  };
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
    hideIntoParent,
    unhideNodes,
    expandAll,
    collapseAll,
    clearHidden,
    expandNode,
    expandAllRecursive,
    collapseAllRecursive,
    expandedList,
    hiddenList,
  } = useDiagramState();

  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [structureMap, setStructureMap] = useState<Map<string, CodeBlock>>(() => new Map());
  const [picker, setPicker] = useState<ChildPickerState | null>(null);
  const [forceLarge, setForceLarge] = useState(false);
  const seededKey = useRef('');
  const [transform, setTransform] = useState({ x: 24, y: 24, k: 0.7 });
  const dragRef = useRef({ active: false, sx: 0, sy: 0, ox: 0, oy: 0 });
  const searchJumpKey = useRef('');

  useEffect(() => {
    setForceLarge(false);
  }, [selectedFile?.path]);

  const MAX_SAFE_SIZE = 10 * 1024 * 1024;
  const isTooLarge = !!selectedFile && selectedFile.content.length > MAX_SAFE_SIZE && !forceLarge;

  /** EVERY checked file becomes a diagram region */
  const activeFiles = useMemo(() => files.filter((f) => f.active), [files]);
  const activeKey = activeFiles.map((f) => `${f.path}|${f.format}|${f.content.length}|${f.encoding}`).join(';');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const map = new Map<string, CodeBlock>();
      await Promise.all(
        activeFiles.map(async (f) => {
          try {
            map.set(f.path, await buildFileStructure(f.path, f.content, f.format));
          } catch {
            map.set(f.path, stubFileRoot(f.path, f.content, f.format));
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

  const activeDiagramFiles = useMemo(() => {
    return activeFiles.map((f) => ({
      ...f,
      structure: structureMap.get(f.path) ? [structureMap.get(f.path)!] : [stubFileRoot(f.path, f.content, f.format)],
    }));
  }, [activeFiles, structureMap]);

  const isCodeMode = activeFiles.length > 0;
  const previewMode = !!selectedFile && !selectedFile.active && activeFiles.length > 0;

  // Build prefixed roots for EVERY active file
  const prefixedRoots = useMemo(() => {
    const map = new Map<string, CodeBlock>();
    for (const f of activeDiagramFiles) {
      const root = f.structure?.[0];
      if (!root) continue;
      map.set(f.path, prefixTree(root, f.path));
    }
    return map;
  }, [activeDiagramFiles]);

  // Always expand ALL nodes to deepest leaves whenever checked set / structure changes
  useEffect(() => {
    if (activeFiles.length === 0) {
      seededKey.current = '';
      return;
    }
    const ids: string[] = [];
    for (const root of prefixedRoots.values()) {
      ids.push(...collectIds([root]));
    }
    if (!ids.length) return;
    const key = `${activeKey}::${ids.length}::${ids[0]}::${ids[ids.length - 1]}`;
    if (seededKey.current === key) return;
    seededKey.current = key;
    expandAll(ids);
    // Reset camera only when checked files / structure seed changes (not on search pan)
    setTransform({ x: 20, y: 30, k: Math.min(0.85, 2.2 / Math.max(1, prefixedRoots.size)) });
    searchJumpKey.current = '';
  }, [activeKey, activeFiles.length, prefixedRoots, expandAll]);

  const { laidOutCode, codeEdges, regions, allNodeIds } = useMemo(() => {
    const nodes: LaidOutBlock[] = [];
    const edges: { sourceId: string; targetId: string }[] = [];
    const regs: RegionBox[] = [];
    const ids: string[] = [];
    let cursorX = 32;

    let fi = 0;
    for (const f of activeDiagramFiles) {
      const raw = prefixedRoots.get(f.path);
      if (!raw) {
        // Should not happen ? still reserve a labeled empty region
        const color = FILE_COLORS[fi % FILE_COLORS.length];
        fi++;
        regs.push({
          x: cursorX,
          y: 8,
          w: NODE_W + 80,
          h: 100,
          label: f.path.split(/[\\/]/).pop() || f.path,
          color,
          filePath: f.path,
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
          label: `${f.path.split(/[\\/]/).pop()} (folded)`,
          color,
          filePath: f.path,
        });
        cursorX += NODE_W + 80 + COL_GAP;
        continue;
      }

      const fileLaid: LaidOutBlock[] = [];
      let yCursor = 52;
      let maxDepth = 1;
      for (const top of filteredList) {
        maxDepth = Math.max(maxDepth, treeDepth(top));
        const piece = layoutTreeInColumn(top, cursorX + 24, yCursor, f.path, color, raw, isHidden, top.id === raw.id);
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

      const colW = Math.max(maxDepth * (NODE_W + 70) + 64, NODE_W + 120);
      const minY = fileLaid.length ? Math.min(...fileLaid.map((n) => n.y)) : 52;
      const maxY = fileLaid.length ? Math.max(...fileLaid.map((n) => n.y + NODE_H)) : 120;
      const maxX = fileLaid.length ? Math.max(...fileLaid.map((n) => n.x + NODE_W)) : cursorX + colW;
      const w = Math.max(colW, maxX - cursorX + 36);
      regs.push({
        x: cursorX,
        y: Math.min(minY - 44, 4),
        w,
        h: maxY - Math.min(minY - 44, 4) + 48,
        label: f.path.split(/[\\/]/).pop() || f.path,
        color,
        filePath: f.path,
      });
      cursorX += w + COL_GAP;
    }

    return { laidOutCode: nodes, codeEdges: edges, regions: regs, allNodeIds: ids };
  }, [activeDiagramFiles, prefixedRoots, isExpanded, isHidden, expandedList, hiddenList]);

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

  const bounds = useMemo(() => {
    if (isCodeMode) {
      if (!laidOutCode.length && !regions.length) return { w: 900, h: 600 };
      const maxX = Math.max(900, ...laidOutCode.map((n) => n.x + NODE_W), ...regions.map((r) => r.x + r.w));
      const maxY = Math.max(600, ...laidOutCode.map((n) => n.y + NODE_H), ...regions.map((r) => r.y + r.h));
      return { w: maxX + 80, h: maxY + 80 };
    }
    if (!dataNodes.length) return { w: 800, h: 600 };
    return {
      w: Math.max(...dataNodes.map((n) => (n.x || 0) + NODE_W)) + 80,
      h: Math.max(...dataNodes.map((n) => (n.y || 0) + NODE_H)) + 80,
    };
  }, [isCodeMode, laidOutCode, regions, dataNodes]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      setTransform((t) => {
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const nextK = Math.min(3.5, Math.max(0.08, t.k * factor));
        return { k: nextK, x: mx - ((mx - t.x) * nextK) / t.k, y: my - ((my - t.y) * nextK) / t.k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [activeFiles.length, isCodeMode, previewMode]);

  useEffect(() => {
    const m = matches[currentMatchIndex];
    if (!m || !isCodeMode) return;
    const rawId = m.nodeId.includes('::') ? m.nodeId.split('::').slice(1).join('::') : m.nodeId;
    const jumpKey = `${currentMatchIndex}|${m.filePath}|${m.nodeId}|${m.lineNumber}`;
    // Only pan once per match navigation ? do not re-run on every layout/zoom change
    if (searchJumpKey.current === jumpKey) return;
    searchJumpKey.current = jumpKey;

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
      const node = laidOutCode.find(
        (n) =>
          n.id === targetId ||
          n.id === m.nodeId ||
          n.id.endsWith(`::${rawId}`) ||
          (n.filePath === m.filePath && n.startLine === m.lineNumber),
      );
      if (!node || !containerRef.current) return;
      const { width, height } = containerRef.current.getBoundingClientRect();
      setTransform((prev) => ({
        ...prev,
        x: width / 2 - (node.x + NODE_W / 2) * prev.k,
        y: height / 2 - (node.y + NODE_H / 2) * prev.k,
      }));
      setSelectedNode(node);
    }, 80);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMatchIndex, matches, isCodeMode]);

  const fitView = useCallback(() => {
    if (!containerRef.current) return;
    const { width, height } = containerRef.current.getBoundingClientRect();
    const scale = Math.min(width / bounds.w, height / Math.max(bounds.h, 1), 1) * 0.92;
    setTransform({ x: 16, y: 16, k: Math.max(0.08, scale) });
  }, [bounds]);

  const handleExport = async () => {
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    await window.electronAPI?.exportSvg?.(clone.outerHTML);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest?.('[data-expand-btn],[data-hide-btn],[data-node]')) return;
    dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, ox: transform.x, oy: transform.y };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    setTransform((t) => ({
      ...t,
      x: dragRef.current.ox + (e.clientX - dragRef.current.sx),
      y: dragRef.current.oy + (e.clientY - dragRef.current.sy),
    }));
  };
  const onPointerUp = () => {
    dragRef.current.active = false;
  };

  const selectedId = selectedNode && 'id' in selectedNode ? selectedNode.id : null;
  const currentSearchId = matches[currentMatchIndex]?.nodeId;
  const nodeById = new Map(laidOutCode.map((n) => [n.id, n]));

  const crossLinks = useMemo(() => {
    if (prefixedRoots.size < 2) return [];
    const links: { x1: number; y1: number; x2: number; y2: number; label: string }[] = [];
    for (const dep of crossFileDependencies) {
      // Only path-based refs (import / include / CodeBehind / Src Åc)
      if (dep.type !== 'import' && dep.type !== 'reference') continue;
      const fromNodes = laidOutCode.filter((n) => n.filePath === dep.from);
      const toNodes = laidOutCode.filter((n) => n.filePath === dep.to);
      if (!fromNodes.length || !toNodes.length) continue;
      const caller =
        fromNodes.find((n) => n.startLine === dep.lineNumber) ||
        fromNodes.find((n) => n.startLine <= dep.lineNumber && n.endLine >= dep.lineNumber && !n.isFileRoot) ||
        fromNodes.find((n) => n.isFileRoot) ||
        fromNodes[0];
      const callee = toNodes.find((n) => n.isFileRoot) || toNodes[0];
      if (!caller || !callee || caller.id === callee.id) continue;
      const label = dep.functionName.split(/[\\/]/).pop() || dep.functionName;
      links.push({
        x1: caller.x + NODE_W,
        y1: caller.y + NODE_H / 2,
        x2: callee.x,
        y2: callee.y + NODE_H / 2,
        label,
      });
    }
    return links;
  }, [crossFileDependencies, laidOutCode, prefixedRoots.size]);

  // No checked files Å® blank canvas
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
    const folded = node.foldedChildCount || 0;
    const canFoldSelf = !node.isFileRoot;
    const showRear = hasKids || folded > 0;

    const openPicker = (e: React.MouseEvent) => {
      if (!node.origChildren?.length) return;
      const rect = containerRef.current?.getBoundingClientRect();
      const sx = e.clientX - (rect?.left || 0);
      const sy = e.clientY - (rect?.top || 0);
      setPicker({
        parentId: node.id,
        x: sx,
        y: sy,
        children: node.origChildren.map((c) => ({
          id: c.id,
          name: c.name,
          hidden: isHidden(c.id),
        })),
      });
    };

    return (
      <>
        {/* FRONT -: fold this node into parent (appears under parent's rear +) */}
        {canFoldSelf && (
          <g
            data-hide-btn="1"
            transform="translate(4, 20)"
            style={{ cursor: 'pointer' }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              hideIntoParent(node.id);
              setPicker(null);
            }}
          >
            <circle cx={8} cy={8} r={7.5} fill="none" stroke="var(--cm-node-text)" strokeWidth={1.25} opacity={0.85} />
            <text
              x={8}
              y={8}
              textAnchor="middle"
              dominantBaseline="central"
              fill="var(--cm-node-text)"
              fontSize={13}
              fontWeight="700"
              fontFamily={FONT}
              style={{ pointerEvents: 'none' }}
            >
              {'\u2212'}
            </text>
          </g>
        )}
        {/* REAR +/- : expand/collapse + hover to pick children show/hide */}
        {showRear && (
          <g
            data-expand-btn="1"
            transform={`translate(${NODE_W - 22}, 20)`}
            style={{ cursor: 'pointer' }}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseEnter={openPicker}
            onClick={(e) => {
              e.stopPropagation();
              if (e.shiftKey) {
                if (expanded) collapseAllRecursive(node.id, allNodeIds);
                else expandAllRecursive(node.id, allNodeIds);
              } else if (hasKids) {
                toggleNode(node.id);
              }
              openPicker(e);
            }}
          >
            <circle cx={8} cy={8} r={7.5} fill="none" stroke="var(--cm-node-text)" strokeWidth={1.25} opacity={0.85} />
            <text
              x={8}
              y={8}
              textAnchor="middle"
              dominantBaseline="central"
              fill="var(--cm-node-text)"
              fontSize={13}
              fontWeight="700"
              fontFamily={FONT}
              style={{ pointerEvents: 'none' }}
            >
              {folded > 0 || !expanded ? '+' : '\u2212'}
            </text>
          </g>
        )}
      </>
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-gray-950 overflow-hidden min-w-0 relative">
      <div className="px-3 py-2 border-b border-gray-800 bg-gray-900/50 flex items-center justify-between shrink-0 gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white truncate">
            Fishbone | {regions.length}/{activeFiles.length} file regions
          </h2>
          <p className="text-[10px] text-gray-500">
            {laidOutCode.length} nodes
            {crossLinks.length > 0 && ` | ${crossLinks.length} cross-file`}
            {hiddenList.length > 0 && ` | ${hiddenList.length} hidden`}
            {' | '}Front - fold into parent rear + | Hover rear +/- to pick children
          </p>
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
          <button type="button" onClick={handleExport} data-action="export" className="p-1.5 hover:bg-gray-800 rounded text-gray-300">
            <Download size={14} />
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="flex-1 overflow-hidden relative touch-none select-none"
        style={{ cursor: 'grab', userSelect: 'none', WebkitUserSelect: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        <svg
          ref={svgRef}
          className="codemap-diagram w-full h-full select-none"
          style={{
            background: 'radial-gradient(ellipse at center, var(--cm-diagram-bg0) 0%, var(--cm-diagram-bg1) 100%)',
            userSelect: 'none',
            WebkitUserSelect: 'none',
          }}
        >
          <defs>
            <marker id="arrowhead" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill="#6b7280" />
            </marker>
            <marker id="arrow-cross" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill="#f59e0b" />
            </marker>
            <filter id="nodeShadow">
              <feDropShadow dx="0" dy="1" stdDeviation="2" floodOpacity="0.35" />
            </filter>
          </defs>
          <g transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}>
            {isCodeMode ? (
              <>
                {regions.map((r) => (
                  <g key={r.filePath}>
                    <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={10} fill={`${r.color}18`} stroke={r.color} strokeWidth={1.5} strokeDasharray="5 3" />
                    <text x={r.x + 12} y={r.y + 20} fill={r.color} fontSize={13} fontWeight="700" fontFamily={FONT}>
                      {r.label}
                    </text>
                  </g>
                ))}

                {codeEdges.map(({ sourceId, targetId }) => {
                  const s = nodeById.get(sourceId);
                  const t = nodeById.get(targetId);
                  if (!s || !t) return null;
                  const x1 = s.x + NODE_W;
                  const y1 = s.y + NODE_H / 2;
                  const x2 = t.x;
                  const y2 = t.y + NODE_H / 2;
                  const mx = (x1 + x2) / 2;
                  return (
                    <path key={`${sourceId}->${targetId}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke="#4b5563" strokeWidth={1.5} markerEnd="url(#arrowhead)" />
                  );
                })}

                {crossLinks.map((l, i) => {
                  const mx = (l.x1 + l.x2) / 2;
                  const my = (l.y1 + l.y2) / 2 - 36;
                  return (
                    <g key={`x-${i}-${l.label}`}>
                      <path d={`M${l.x1},${l.y1} Q${mx},${my} ${l.x2},${l.y2}`} fill="none" stroke="#f59e0b" strokeWidth={2} strokeDasharray="6 4" markerEnd="url(#arrow-cross)" />
                      <text x={mx} y={my - 4} textAnchor="middle" fill="#fbbf24" fontSize={10} fontFamily={FONT}>
                        {l.label}
                      </text>
                    </g>
                  );
                })}

                {laidOutCode.map((node) => {
                  const selected = selectedId === node.id;
                  const highlighted = highlightedNodeIds.some((hid) => node.id === hid || node.id.endsWith(`::${hid}`));
                  const isSearchCurrent =
                    !!currentSearchId && (node.id === currentSearchId || node.id.endsWith(`::${currentSearchId}`));
                  const color = node.regionColor || getBlockColor(node.type);
                  const label = codeNodeLabel(node);

                  return (
                    <g
                      key={node.id}
                      data-node={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      style={{ cursor: 'pointer' }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        if ((e.target as Element).closest?.('[data-expand-btn],[data-hide-btn]')) return;
                        setSelectedNode(node);
                      }}
                    >
                      <rect
                        width={NODE_W}
                        height={NODE_H}
                        rx={6}
                        fill={
                          selected || isSearchCurrent
                            ? color
                            : highlighted
                              ? 'var(--cm-panel-2)'
                              : 'var(--cm-node-fill)'
                        }
                        stroke={isSearchCurrent ? '#fbbf24' : highlighted ? '#60a5fa' : color}
                        strokeWidth={selected || isSearchCurrent || highlighted ? 3 : 1.5}
                        filter="url(#nodeShadow)"
                      />
                      {renderBtns(node)}
                      <text
                        x={NODE_W / 2}
                        y={22}
                        textAnchor="middle"
                        fill="var(--cm-node-text)"
                        fontSize={11}
                        fontFamily={FONT}
                        fontWeight="600"
                        style={{ pointerEvents: 'none', userSelect: 'none' }}
                      >
                        {label}
                      </text>
                      <text
                        x={NODE_W / 2}
                        y={42}
                        textAnchor="middle"
                        fill="var(--cm-node-sub)"
                        fontSize={9}
                        fontFamily={FONT}
                        style={{ pointerEvents: 'none', userSelect: 'none' }}
                      >
                        {(node.foldedChildCount || 0) > 0
                          ? `${node.type} | +${node.foldedChildCount} folded`
                          : `${node.type} | L${node.startLine}-${node.endLine}`}
                      </text>
                    </g>
                  );
                })}
              </>
            ) : fishbone ? (
              <>
                {dataEdges.map(({ source, target }) => {
                  const x1 = (source.x || 0) + NODE_W;
                  const y1 = (source.y || 0) + NODE_H / 2;
                  const x2 = target.x || 0;
                  const y2 = (target.y || 0) + NODE_H / 2;
                  const mx = (x1 + x2) / 2;
                  return (
                    <path key={`${source.id}->${target.id}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke="#4b5563" strokeWidth={1.5} markerEnd="url(#arrowhead)" />
                  );
                })}
                {dataNodes.map((node) => (
                  <g
                    key={node.id}
                    data-node={node.id}
                    transform={`translate(${node.x || 0}, ${node.y || 0})`}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setSelectedNode(node)}
                  >
                    <rect width={NODE_W} height={NODE_H} rx={6} fill={selectedId === node.id ? node.color || '#3b82f6' : '#1f2937'} stroke={node.color || '#3b82f6'} strokeWidth={selectedId === node.id ? 2.5 : 1.5} />
                    <text x={NODE_W / 2} y={NODE_H / 2 + 1} textAnchor="middle" dominantBaseline="middle" fill="#e5e7eb" fontSize={11} fontFamily={FONT} style={{ pointerEvents: 'none' }}>
                      {String(node.label).length > 20 ? String(node.label).slice(0, 18) + '...' : node.label}
                    </text>
                  </g>
                ))}
              </>
            ) : (
              <text x={40} y={40} fill="#9ca3af" fontFamily={FONT}>
                Checked files have no diagram yet
              </text>
            )}
          </g>
        </svg>
      </div>

      {picker && (
        <div
          className="absolute z-30 min-w-[180px] max-w-[260px] max-h-[240px] overflow-auto rounded-lg border border-gray-600 bg-gray-900 shadow-xl text-[11px]"
          style={{ left: Math.min(picker.x, (containerRef.current?.clientWidth || 400) - 200), top: Math.min(picker.y + 8, (containerRef.current?.clientHeight || 400) - 100) }}
          onMouseLeave={() => setPicker(null)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="px-2 py-1.5 border-b border-gray-700 text-gray-400 font-semibold sticky top-0 bg-gray-900">
            Children (show / hide)
          </div>
          {picker.children.map((c) => (
            <label
              key={c.id}
              className="flex items-center gap-2 px-2 py-1.5 hover:bg-gray-800 cursor-pointer text-gray-200"
            >
              <input
                type="checkbox"
                checked={!c.hidden}
                onChange={() => {
                  if (c.hidden) unhideNodes([c.id]);
                  else hideIntoParent(c.id);
                  setPicker((prev) =>
                    prev
                      ? {
                          ...prev,
                          children: prev.children.map((x) =>
                            x.id === c.id ? { ...x, hidden: !x.hidden } : x,
                          ),
                        }
                      : null,
                  );
                }}
                className="accent-blue-500"
              />
              <span className="truncate" title={c.name}>
                {c.name}
              </span>
            </label>
          ))}
          {picker.children.some((c) => c.hidden) && (
            <button
              type="button"
              className="w-full px-2 py-1.5 border-t border-gray-700 text-emerald-300 hover:bg-gray-800"
              onClick={() => {
                unhideNodes(picker.children.filter((c) => c.hidden).map((c) => c.id));
                setPicker(null);
              }}
            >
              Show all children
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default DiagramViewer;
