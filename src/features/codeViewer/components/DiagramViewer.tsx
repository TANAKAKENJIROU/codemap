import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useAnalysisStore } from '../../../store/analysisStore';
import {
  generateFishboneDiagram,
  flattenNodes,
  flattenEdges,
  layoutFishbone,
  DiagramNode,
} from '../../../utils/diagramGenerator';
import { CodeBlock, getBlockColor } from '../../../utils/codeExtractor';
import { useDiagramState } from '../hooks/useDiagramState';
import { useSearchStore } from '../../../store/searchStore';
import { Download, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';

const NODE_W = 190;
const NODE_H = 56;
const COL_GAP = 80;
const FONT =
  '"Yu Gothic UI", "Meiryo UI", Meiryo, "MS Gothic", "Segoe UI", "Cascadia Code", Consolas, monospace';

const FILE_COLORS = ['#3b82f6', '#a855f7', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899'];

interface LaidOutBlock extends CodeBlock {
  x: number;
  y: number;
  filePath?: string;
  regionColor?: string;
}

interface RegionBox {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  color: string;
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

function filterCodeByExpanded(blocks: CodeBlock[], isExpanded: (id: string) => boolean): CodeBlock[] {
  return blocks.map((b) => {
    const hasKids = !!(b.children && b.children.length);
    if (!hasKids) return { ...b, children: undefined };
    if (!isExpanded(b.id)) return { ...b, children: undefined };
    return { ...b, children: filterCodeByExpanded(b.children!, isExpanded) };
  });
}

function filterDataByExpanded(node: DiagramNode, isExpanded: (id: string) => boolean): DiagramNode {
  const hasKids = !!(node.children && node.children.length);
  if (!hasKids) return { ...node, children: undefined };
  if (!isExpanded(node.id)) return { ...node, children: undefined };
  return {
    ...node,
    children: node.children!.map((c) => filterDataByExpanded(c, isExpanded)),
  };
}

/** Horizontal fishbone layout inside one file column */
function layoutTreeInColumn(
  root: CodeBlock,
  originX: number,
  originY: number,
  filePath: string,
  regionColor: string,
): LaidOutBlock[] {
  const H_GAP = 64;
  const V_GAP = 66;
  const out: LaidOutBlock[] = [];

  const leafCount = (n: CodeBlock): number => {
    if (!n.children?.length) return 1;
    return n.children.reduce((s, c) => s + leafCount(c), 0);
  };

  const assign = (n: CodeBlock, depth: number, yCenter: number) => {
    out.push({
      ...n,
      x: originX + depth * (NODE_W + H_GAP),
      y: originY + yCenter,
      filePath,
      regionColor,
    });
    if (!n.children?.length) return;
    const weights = n.children.map(leafCount);
    const total = weights.reduce((a, b) => a + b, 0);
    let cursor = yCenter - ((total - 1) * V_GAP) / 2;
    n.children.forEach((child, i) => {
      const span = (weights[i] - 1) * V_GAP;
      assign(child, depth + 1, cursor + span / 2);
      cursor += weights[i] * V_GAP;
    });
  };

  assign(root, 0, Math.max(leafCount(root) * V_GAP, 200) / 2);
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
  if (node.type === 'file') return node.name;
  if (['if', 'else', 'for', 'while', 'try', 'catch'].includes(node.type)) {
    return node.name.length > 24 ? node.name.slice(0, 22) + 'Åc' : node.name;
  }
  return node.name.length > 20 ? node.name.slice(0, 18) + 'Åc' : node.name;
}

function collectDataIds(root: DiagramNode): string[] {
  const ids: string[] = [];
  const walk = (n: DiagramNode) => {
    ids.push(n.id);
    n.children?.forEach(walk);
  };
  walk(root);
  return ids;
}

function dataSummaryLabel(node: DiagramNode): string {
  const v = node.value;
  if (Array.isArray(v)) return `${node.label.replace(/:.*/, '')} [${v.length}]`;
  if (v && typeof v === 'object') {
    const keys = Object.keys(v as object).length;
    const base = node.label.includes(':') ? node.label.split(':')[0] : node.label;
    return `${base} {${keys}}`;
  }
  return String(node.label);
}

const DiagramViewer: React.FC = () => {
  const {
    selectedData,
    selectedFile,
    selectedNode,
    setSelectedNode,
    files,
    crossFileDependencies,
  } = useAnalysisStore();
  const { highlightedNodeIds, matches, currentMatchIndex } = useSearchStore();
  const {
    isExpanded,
    toggleNode,
    expandAll,
    collapseAll,
    expandNode,
    expandAllRecursive,
    collapseAllRecursive,
    expandedList,
  } = useDiagramState();

  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [forceLarge, setForceLarge] = useState(false);
  const seededKey = useRef('');
  const [transform, setTransform] = useState({ x: 40, y: 30, k: 0.8 });
  const dragRef = useRef({ active: false, sx: 0, sy: 0, ox: 0, oy: 0 });

  useEffect(() => {
    setForceLarge(false);
  }, [selectedFile?.path]);

  const MAX_SAFE_SIZE = 10 * 1024 * 1024;
  const isTooLarge = !!selectedFile && selectedFile.content.length > MAX_SAFE_SIZE && !forceLarge;

  const activeCodeFiles = useMemo(
    () => files.filter((f) => f.active && f.codeStructure && f.codeStructure.length > 0),
    [files],
  );
  const isCodeMode = activeCodeFiles.length > 0;

  const fileKey = files.map((f) => `${f.path}:${f.active}`).join('|');

  // Seed expand: file + all functions
  useEffect(() => {
    if (seededKey.current === fileKey) return;
    seededKey.current = fileKey;
    if (!activeCodeFiles.length) return;
    const ids: string[] = [];
    for (const f of activeCodeFiles) {
      const root = f.codeStructure![0];
      if (!root) continue;
      const walk = (n: CodeBlock) => {
        ids.push(n.id);
        if (['file', 'class', 'function', 'method', 'arrow'].includes(n.type)) {
          n.children?.forEach(walk);
        } else {
          n.children?.forEach((c) => ids.push(c.id));
        }
      };
      walk(root);
    }
    expandAll([...new Set(ids)].slice(0, 300));
    setTransform({ x: 30, y: 40, k: 0.75 });
  }, [fileKey, activeCodeFiles, expandAll]);

  const { laidOutCode, codeEdges, regions, allNodeIds, rootsByFile } = useMemo(() => {
    if (!isCodeMode) {
      return {
        laidOutCode: [] as LaidOutBlock[],
        codeEdges: [] as { sourceId: string; targetId: string }[],
        regions: [] as RegionBox[],
        allNodeIds: [] as string[],
        rootsByFile: new Map<string, CodeBlock>(),
      };
    }

    const nodes: LaidOutBlock[] = [];
    const edges: { sourceId: string; targetId: string }[] = [];
    const regs: RegionBox[] = [];
    const ids: string[] = [];
    const roots = new Map<string, CodeBlock>();
    let cursorX = 40;

    activeCodeFiles.forEach((f, fi) => {
      const color = FILE_COLORS[fi % FILE_COLORS.length];
      const raw = f.codeStructure![0];
      if (!raw) return;
      // Remap file id to stable multifile id for multi, keep original for single
      const rootRaw: CodeBlock =
        activeCodeFiles.length > 1
          ? { ...raw, id: `multifile-${f.path}`, name: raw.name || f.path.split(/[\\/]/).pop() || f.path, file: f.path }
          : raw;
      roots.set(f.path, rootRaw);
      ids.push(...collectIds([rootRaw]));

      const filtered = filterCodeByExpanded([rootRaw], isExpanded)[0];
      const depth = treeDepth(filtered);
      const colW = Math.max(depth * (NODE_W + 64) + 40, NODE_W + 80);
      const laid = layoutTreeInColumn(filtered, cursorX + 24, 48, f.path, color);
      nodes.push(...laid);
      edges.push(...flattenCodeEdges(filtered));

      const minY = Math.min(...laid.map((n) => n.y), 48);
      const maxY = Math.max(...laid.map((n) => n.y + NODE_H), 120);
      const maxX = Math.max(...laid.map((n) => n.x + NODE_W), cursorX + colW);
      regs.push({
        x: cursorX,
        y: Math.min(minY - 36, 8),
        w: Math.max(colW, maxX - cursorX + 32),
        h: maxY - Math.min(minY - 36, 8) + 48,
        label: f.path.split(/[\\/]/).pop() || f.path,
        color,
      });
      cursorX += Math.max(colW, maxX - cursorX + 32) + COL_GAP;
    });

    return { laidOutCode: nodes, codeEdges: edges, regions: regs, allNodeIds: ids, rootsByFile: roots };
  }, [isCodeMode, activeCodeFiles, isExpanded, expandedList]);

  const fishboneRaw = useMemo(() => {
    if (isTooLarge || isCodeMode) return null;
    if (!selectedData?.data || (selectedData.data as { isMermaid?: boolean }).isMermaid) return null;
    if ((selectedData.data as { error?: boolean }).error) return null;
    return generateFishboneDiagram(selectedData.data, 6);
  }, [selectedData, isTooLarge, isCodeMode]);

  useEffect(() => {
    if (isCodeMode || !fishboneRaw) return;
    if (seededKey.current === `data:${fileKey}`) return;
    seededKey.current = `data:${fileKey}`;
    expandAll(collectDataIds(fishboneRaw).filter((id) => (id.match(/\./g) || []).length <= 1).slice(0, 50));
  }, [fishboneRaw, isCodeMode, fileKey, expandAll]);

  const fishbone = useMemo(() => {
    if (!fishboneRaw) return null;
    const filtered = filterDataByExpanded(fishboneRaw, isExpanded);
    layoutFishbone(filtered);
    return filtered;
  }, [fishboneRaw, isExpanded, expandedList]);

  const dataNodes = useMemo(() => (fishbone ? flattenNodes(fishbone) : []), [fishbone]);
  const dataEdges = useMemo(() => (fishbone ? flattenEdges(fishbone) : []), [fishbone]);

  const bounds = useMemo(() => {
    if (isCodeMode) {
      if (!laidOutCode.length && !regions.length) return { w: 800, h: 600, minY: 0 };
      const maxX = Math.max(...laidOutCode.map((n) => n.x + NODE_W), ...regions.map((r) => r.x + r.w), 800);
      const maxY = Math.max(...laidOutCode.map((n) => n.y + NODE_H), ...regions.map((r) => r.y + r.h), 600);
      const minY = Math.min(...laidOutCode.map((n) => n.y), ...regions.map((r) => r.y), 0);
      return { w: maxX + 80, h: maxY - minY + 100, minY };
    }
    const nodes = dataNodes.map((n) => ({ x: n.x || 0, y: n.y || 0 }));
    if (!nodes.length) return { w: 800, h: 600, minY: 0 };
    return {
      w: Math.max(...nodes.map((n) => n.x + NODE_W)) + 80,
      h: Math.max(...nodes.map((n) => n.y + NODE_H)) + 80,
      minY: Math.min(...nodes.map((n) => n.y)),
    };
  }, [isCodeMode, laidOutCode, regions, dataNodes]);

  // Wheel zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      setTransform((t) => {
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const nextK = Math.min(3, Math.max(0.1, t.k * factor));
        return {
          k: nextK,
          x: mx - ((mx - t.x) * nextK) / t.k,
          y: my - ((my - t.y) * nextK) / t.k,
        };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [isCodeMode, !!fishbone]);

  // Search jump Å® expand + pan + select
  useEffect(() => {
    const m = matches[currentMatchIndex];
    if (!m || !isCodeMode) return;
    for (const root of rootsByFile.values()) {
      findAncestorIds(root, m.nodeId).forEach(expandNode);
    }
    const t = window.setTimeout(() => {
      const node = laidOutCode.find((n) => n.id === m.nodeId);
      if (!node || !containerRef.current) return;
      const { width, height } = containerRef.current.getBoundingClientRect();
      const k = transform.k;
      setTransform((prev) => ({
        ...prev,
        x: width / 2 - (node.x + NODE_W / 2) * k,
        y: height / 2 - (node.y + NODE_H / 2) * k,
      }));
      setSelectedNode(node);
    }, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMatchIndex, matches, isCodeMode, laidOutCode.length]);

  const fitView = useCallback(() => {
    if (!containerRef.current) return;
    const { width, height } = containerRef.current.getBoundingClientRect();
    const scale = Math.min(width / bounds.w, height / Math.max(bounds.h, 1), 1.1) * 0.9;
    setTransform({ x: 24, y: 24, k: scale });
  }, [bounds]);

  const handleExport = async () => {
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    await window.electronAPI?.exportSvg?.(clone.outerHTML);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest?.('[data-expand-btn],[data-node]')) return;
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

  // Cross-file links between function nodes
  const crossLinks = useMemo(() => {
    if (activeCodeFiles.length < 2) return [];
    const links: { x1: number; y1: number; x2: number; y2: number; label: string }[] = [];
    for (const dep of crossFileDependencies) {
      const callers = laidOutCode.filter(
        (n) =>
          n.filePath === dep.from &&
          (n.name === dep.functionName ||
            n.name.endsWith('.' + dep.functionName) ||
            (n.calls || []).includes(dep.functionName)),
      );
      const callees = laidOutCode.filter(
        (n) =>
          n.filePath === dep.to &&
          (n.name === dep.functionName || n.name.endsWith('.' + dep.functionName) || n.name === dep.functionName),
      );
      // Prefer definition node on target file
      const callee =
        laidOutCode.find(
          (n) =>
            n.filePath === dep.to &&
            (n.name === dep.functionName || n.name.endsWith('.' + dep.functionName)) &&
            ['function', 'method', 'arrow'].includes(n.type),
        ) || callees[0];
      const caller =
        callers.find((n) => ['function', 'method', 'arrow'].includes(n.type)) || callers[0];
      if (!caller || !callee || caller.id === callee.id) continue;
      links.push({
        x1: caller.x + NODE_W,
        y1: caller.y + NODE_H / 2,
        x2: callee.x,
        y2: callee.y + NODE_H / 2,
        label: dep.functionName,
      });
    }
    return links.slice(0, 40);
  }, [crossFileDependencies, laidOutCode, activeCodeFiles.length]);

  if (!selectedData && !isCodeMode) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950 text-gray-500">
        <div className="text-center">
          <p className="text-lg font-medium">No data to visualize</p>
          <p className="text-sm mt-1">Add &amp; check code files to build the fishbone</p>
        </div>
      </div>
    );
  }

  if (isTooLarge && selectedFile && !isCodeMode) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950">
        <button type="button" onClick={() => setForceLarge(true)} className="px-4 py-2 bg-blue-600 rounded-lg text-sm">
          File too large ? analyze anyway
        </button>
      </div>
    );
  }

  const renderExpandBtn = (nodeId: string, expanded: boolean) => (
    <g
      data-expand-btn="1"
      transform="translate(6, 19)"
      style={{ cursor: 'pointer' }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.shiftKey) {
          if (isExpanded(nodeId)) collapseAllRecursive(nodeId, allNodeIds);
          else expandAllRecursive(nodeId, allNodeIds);
        } else toggleNode(nodeId);
      }}
    >
      <rect width={18} height={18} rx={4} fill={expanded ? '#1d4ed8' : '#374151'} stroke="#93c5fd" strokeWidth={1.2} />
      <text x={9} y={13} textAnchor="middle" fill="#fff" fontSize={14} fontWeight="700" fontFamily={FONT} style={{ pointerEvents: 'none' }}>
        {expanded ? '\u2212' : '+'}
      </text>
    </g>
  );

  return (
    <div className="flex-1 flex flex-col bg-gray-950 overflow-hidden min-w-0">
      <div className="px-3 py-2 border-b border-gray-800 bg-gray-900/50 flex items-center justify-between shrink-0 gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white truncate">
            {isCodeMode
              ? `Code fishbone ? ${activeCodeFiles.length} file region${activeCodeFiles.length > 1 ? 's' : ''}`
              : 'Data fishbone'}
          </h2>
          <p className="text-[10px] text-gray-500">
            {isCodeMode ? `${laidOutCode.length} nodes` : `${dataNodes.length} nodes`}
            {crossLinks.length > 0 && ` ? ${crossLinks.length} cross-file links`}
            {' ? '}Drag pan ? Wheel zoom
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={() => expandAll(allNodeIds)} className="px-2 py-1 text-[10px] bg-blue-700/80 hover:bg-blue-600 rounded text-white">
            Expand All
          </button>
          <button type="button" onClick={() => collapseAll()} className="px-2 py-1 text-[10px] bg-gray-700 hover:bg-gray-600 rounded text-white">
            Collapse
          </button>
          <button type="button" onClick={() => setTransform((t) => ({ ...t, k: Math.min(3, t.k * 1.2) }))} className="p-1.5 hover:bg-gray-800 rounded text-gray-300">
            <ZoomIn size={14} />
          </button>
          <span className="text-[10px] text-gray-500 w-9 text-center">{Math.round(transform.k * 100)}%</span>
          <button type="button" onClick={() => setTransform((t) => ({ ...t, k: Math.max(0.1, t.k / 1.2) }))} className="p-1.5 hover:bg-gray-800 rounded text-gray-300">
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
        className="flex-1 overflow-hidden relative touch-none"
        style={{ cursor: 'grab' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        <svg
          ref={svgRef}
          className="codemap-diagram w-full h-full"
          style={{ background: 'radial-gradient(ellipse at center, #111827 0%, #030712 100%)' }}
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
                {/* File region boxes */}
                {regions.map((r) => (
                  <g key={r.label + r.x}>
                    <rect
                      x={r.x}
                      y={r.y}
                      width={r.w}
                      height={r.h}
                      rx={10}
                      fill={`${r.color}14`}
                      stroke={r.color}
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                    />
                    <text x={r.x + 12} y={r.y + 18} fill={r.color} fontSize={12} fontWeight="700" fontFamily={FONT}>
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
                    <path
                      key={`${sourceId}->${targetId}`}
                      d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
                      fill="none"
                      stroke="#4b5563"
                      strokeWidth={1.5}
                      markerEnd="url(#arrowhead)"
                    />
                  );
                })}

                {crossLinks.map((l, i) => {
                  const mx = (l.x1 + l.x2) / 2;
                  const my = (l.y1 + l.y2) / 2 - 40;
                  return (
                    <g key={`cross-${i}-${l.label}`}>
                      <path
                        d={`M${l.x1},${l.y1} Q${mx},${my} ${l.x2},${l.y2}`}
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth={2}
                        strokeDasharray="6 4"
                        markerEnd="url(#arrow-cross)"
                        opacity={0.9}
                      />
                      <text x={mx} y={my - 6} textAnchor="middle" fill="#fbbf24" fontSize={10} fontFamily={FONT}>
                        {l.label}()
                      </text>
                    </g>
                  );
                })}

                {laidOutCode.map((node) => {
                  const selected = selectedId === node.id;
                  const highlighted = highlightedNodeIds.includes(node.id);
                  const isSearchCurrent = currentSearchId === node.id;
                  const color = node.regionColor || getBlockColor(node.type);
                  const root = node.filePath ? rootsByFile.get(node.filePath) : undefined;
                  const orig = root ? findCodeBlock(root, node.id) : undefined;
                  const origHasKids = !!(orig?.children && orig.children.length > 0);
                  const expanded = isExpanded(node.id);
                  const label = codeNodeLabel(node);

                  return (
                    <g
                      key={node.id}
                      data-node={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      style={{ cursor: 'pointer' }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        if ((e.target as Element).closest?.('[data-expand-btn]')) return;
                        setSelectedNode(node);
                      }}
                    >
                      <rect
                        width={NODE_W}
                        height={NODE_H}
                        rx={6}
                        fill={selected || isSearchCurrent ? color : highlighted ? '#1e3a5f' : '#1f2937'}
                        stroke={isSearchCurrent ? '#fbbf24' : highlighted ? '#60a5fa' : color}
                        strokeWidth={selected || isSearchCurrent || highlighted ? 3 : 1.5}
                        filter="url(#nodeShadow)"
                      />
                      {origHasKids && renderExpandBtn(node.id, expanded)}
                      <text
                        x={origHasKids ? 30 : NODE_W / 2}
                        y={22}
                        textAnchor={origHasKids ? 'start' : 'middle'}
                        fill="#fff"
                        fontSize={11}
                        fontFamily={FONT}
                        fontWeight="600"
                        style={{ pointerEvents: 'none' }}
                      >
                        {label}
                      </text>
                      <text
                        x={NODE_W / 2}
                        y={42}
                        textAnchor="middle"
                        fill="#cbd5e1"
                        fontSize={9}
                        fontFamily={FONT}
                        style={{ pointerEvents: 'none' }}
                      >
                        {node.type} ? L{node.startLine}-{node.endLine}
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
                    <path
                      key={`${source.id}->${target.id}`}
                      d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
                      fill="none"
                      stroke="#4b5563"
                      strokeWidth={1.5}
                      markerEnd="url(#arrowhead)"
                    />
                  );
                })}
                {dataNodes.map((node) => {
                  const selected = selectedId === node.id;
                  const label = dataSummaryLabel(node);
                  return (
                    <g
                      key={node.id}
                      data-node={node.id}
                      transform={`translate(${node.x || 0}, ${node.y || 0})`}
                      style={{ cursor: 'pointer' }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => setSelectedNode(node)}
                    >
                      <rect
                        width={NODE_W}
                        height={NODE_H}
                        rx={6}
                        fill={selected ? node.color || '#3b82f6' : '#1f2937'}
                        stroke={node.color || '#3b82f6'}
                        strokeWidth={selected ? 2.5 : 1.5}
                      />
                      <text
                        x={NODE_W / 2}
                        y={NODE_H / 2 + 1}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill="#e5e7eb"
                        fontSize={11}
                        fontFamily={FONT}
                        style={{ pointerEvents: 'none' }}
                      >
                        {label.length > 20 ? label.slice(0, 18) + 'Åc' : label}
                      </text>
                    </g>
                  );
                })}
              </>
            ) : null}
          </g>
        </svg>
      </div>
    </div>
  );
};

export default DiagramViewer;
