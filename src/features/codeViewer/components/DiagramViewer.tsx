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

const NODE_W = 180;
const NODE_H = 52;
const FONT =
  '"Cascadia Code", Consolas, "Courier New", "Yu Gothic UI", "MS Gothic", Meiryo, monospace';

interface LaidOutBlock extends CodeBlock {
  x: number;
  y: number;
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

function collectDataIds(root: DiagramNode): string[] {
  const ids: string[] = [];
  const walk = (n: DiagramNode) => {
    ids.push(n.id);
    n.children?.forEach(walk);
  };
  walk(root);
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

/** Ancestors from root down to node (inclusive). */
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

function layoutCodeBlocks(root: CodeBlock): LaidOutBlock[] {
  const H_GAP = 72;
  const V_GAP = 64;
  const out: LaidOutBlock[] = [];

  const leafCount = (n: CodeBlock): number => {
    if (!n.children?.length) return 1;
    return n.children.reduce((s, c) => s + leafCount(c), 0);
  };

  const assign = (n: CodeBlock, depth: number, yCenter: number) => {
    out.push({ ...n, x: depth * (NODE_W + H_GAP) + 48, y: yCenter });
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

  assign(root, 0, Math.max(leafCount(root) * V_GAP, 400) / 2);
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

function buildMultiFileRoot(fileBlocks: { path: string; structure: CodeBlock[] }[]): CodeBlock {
  const children: CodeBlock[] = fileBlocks.map(({ path, structure }) => {
    const name = path.split(/[\\/]/).pop() || path;
    if (structure.length === 1 && structure[0].type === 'file') {
      return { ...structure[0], id: `multifile-${path}`, name, file: path };
    }
    return {
      id: `multifile-${path}`,
      type: 'file' as const,
      name,
      startLine: 1,
      endLine: 1,
      file: path,
      children: structure,
    };
  });

  return {
    id: 'project-root',
    type: 'file',
    name: `Project (${fileBlocks.length} files)`,
    startLine: 1,
    endLine: 1,
    children,
  };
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

function codeNodeLabel(node: CodeBlock): string {
  if (node.type === 'file') return node.name;
  if (['if', 'else', 'for', 'while', 'try', 'catch'].includes(node.type)) {
    return node.name.length > 22 ? node.name.slice(0, 20) + 'Åc' : node.name;
  }
  return node.name.length > 18 ? node.name.slice(0, 16) + 'Åc' : node.name;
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
  const viewportRef = useRef<SVGGElement>(null);
  const [forceLarge, setForceLarge] = useState(false);
  const seededKey = useRef('');

  // Manual pan/zoom ? reliable (does not depend on D3 attach timing)
  const [transform, setTransform] = useState({ x: 40, y: 20, k: 1 });
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });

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

  const codeRootRaw = useMemo(() => {
    if (!isCodeMode) return null;
    if (activeCodeFiles.length === 1) return activeCodeFiles[0].codeStructure![0];
    return buildMultiFileRoot(
      activeCodeFiles.map((f) => ({ path: f.path, structure: f.codeStructure! })),
    );
  }, [isCodeMode, activeCodeFiles]);

  const fishboneRaw = useMemo(() => {
    if (isTooLarge || isCodeMode) return null;
    if (!selectedData?.data || (selectedData.data as { isMermaid?: boolean }).isMermaid) return null;
    if ((selectedData.data as { error?: boolean }).error) return null;
    return generateFishboneDiagram(selectedData.data, 6);
  }, [selectedData, isTooLarge, isCodeMode]);

  const fileKey = files.map((f) => `${f.path}:${f.active}`).join('|');

  // Seed: expand file + all functions/classes/methods (show branch skeleton)
  useEffect(() => {
    if (seededKey.current === fileKey) return;
    seededKey.current = fileKey;

    if (codeRootRaw) {
      const ids: string[] = [];
      const walk = (n: CodeBlock, depth: number) => {
        ids.push(n.id);
        // Expand structural nodes fully; control-flow one level deep by default
        const isStructural = ['file', 'class', 'function', 'method', 'arrow'].includes(n.type);
        if (isStructural || depth < 2) {
          n.children?.forEach((c) => walk(c, depth + 1));
        }
      };
      walk(codeRootRaw, 0);
      // Also always expand first-level children of each function for branch overview
      const all = collectIds([codeRootRaw]);
      const funcs = all.filter((id) => /^(func|method|arrow|class|file|project|multifile)/.test(id));
      expandAll([...new Set([...ids, ...funcs])].slice(0, 200));
      setTransform({ x: 40, y: 20, k: 0.85 });
      return;
    }
    if (fishboneRaw) {
      const ids = collectDataIds(fishboneRaw);
      expandAll(ids.filter((id) => (id.match(/\./g) || []).length <= 1).slice(0, 50));
      setTransform({ x: 40, y: 20, k: 0.9 });
    }
  }, [fileKey, codeRootRaw, fishboneRaw, expandAll]);

  const codeRoot = useMemo(() => {
    if (!codeRootRaw) return null;
    return filterCodeByExpanded([codeRootRaw], isExpanded)[0];
  }, [codeRootRaw, isExpanded, expandedList]);

  const fishbone = useMemo(() => {
    if (!fishboneRaw) return null;
    const filtered = filterDataByExpanded(fishboneRaw, isExpanded);
    layoutFishbone(filtered);
    return filtered;
  }, [fishboneRaw, isExpanded, expandedList]);

  const allNodeIds = useMemo(
    () => (codeRootRaw ? collectIds([codeRootRaw]) : fishboneRaw ? collectDataIds(fishboneRaw) : []),
    [codeRootRaw, fishboneRaw],
  );

  const laidOutCode = useMemo(() => (codeRoot ? layoutCodeBlocks(codeRoot) : []), [codeRoot]);
  const codeEdges = useMemo(() => (codeRoot ? flattenCodeEdges(codeRoot) : []), [codeRoot]);
  const dataNodes = useMemo(() => (fishbone ? flattenNodes(fishbone) : []), [fishbone]);
  const dataEdges = useMemo(() => (fishbone ? flattenEdges(fishbone) : []), [fishbone]);

  const bounds = useMemo(() => {
    const nodes = isCodeMode ? laidOutCode : dataNodes.map((n) => ({ x: n.x || 0, y: n.y || 0 }));
    if (!nodes.length) return { w: 800, h: 600, minY: 0 };
    const maxX = Math.max(...nodes.map((n) => n.x + NODE_W)) + 80;
    const maxY = Math.max(...nodes.map((n) => n.y + NODE_H)) + 80;
    const minY = Math.min(...nodes.map((n) => n.y));
    return { w: Math.max(maxX, 800), h: Math.max(maxY - Math.min(minY, 0) + 100, 500), minY };
  }, [isCodeMode, laidOutCode, dataNodes]);

  // Wheel zoom toward cursor + prevent page scroll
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
        const nextK = Math.min(3, Math.max(0.12, t.k * factor));
        // Zoom around mouse
        const x = mx - ((mx - t.x) * nextK) / t.k;
        const y = my - ((my - t.y) * nextK) / t.k;
        return { x, y, k: nextK };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [isCodeMode, !!fishboneRaw, !!codeRootRaw]);

  // Search: expand ancestors + pan to match
  useEffect(() => {
    const m = matches[currentMatchIndex];
    if (!m || !codeRootRaw) return;
    const ancestors = findAncestorIds(codeRootRaw, m.nodeId);
    ancestors.forEach(expandNode);
    // Pan after layout tick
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
    }, 80);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMatchIndex, matches, codeRootRaw, expandNode, laidOutCode.length]);

  const fitView = useCallback(() => {
    if (!containerRef.current) return;
    const { width, height } = containerRef.current.getBoundingClientRect();
    const scale = Math.min(width / bounds.w, height / Math.max(bounds.h, 1), 1.2) * 0.92;
    const tx = (width - bounds.w * scale) / 2;
    const ty = 24 - (bounds.minY < 0 ? bounds.minY * scale : 0);
    setTransform({ x: Math.max(16, tx), y: ty, k: scale });
  }, [bounds]);

  const handleExport = async () => {
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    await window.electronAPI?.exportSvg?.(clone.outerHTML);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest?.('[data-expand-btn]')) return;
    if ((e.target as Element).closest?.('[data-node]')) return;
    dragRef.current = {
      active: true,
      sx: e.clientX,
      sy: e.clientY,
      ox: transform.x,
      oy: transform.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.sx;
    const dy = e.clientY - dragRef.current.sy;
    setTransform((t) => ({
      ...t,
      x: dragRef.current.ox + dx,
      y: dragRef.current.oy + dy,
    }));
  };

  const onPointerUp = () => {
    dragRef.current.active = false;
  };

  const yOffset = bounds.minY < 0 ? -bounds.minY + 40 : 40;
  const selectedId = selectedNode && 'id' in selectedNode ? selectedNode.id : null;
  const currentSearchId = matches[currentMatchIndex]?.nodeId;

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

  const nodeById = new Map(laidOutCode.map((n) => [n.id, n]));
  const fileLinks = crossFileDependencies.filter((d) =>
    activeCodeFiles.some((f) => f.path === d.from || f.path === d.to),
  );

  const renderExpandBtn = (nodeId: string, expanded: boolean) => (
    <g
      data-expand-btn="1"
      transform="translate(6, 18)"
      style={{ cursor: 'pointer' }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (e.shiftKey) {
          if (isExpanded(nodeId)) collapseAllRecursive(nodeId, allNodeIds);
          else expandAllRecursive(nodeId, allNodeIds);
        } else {
          toggleNode(nodeId);
        }
      }}
    >
      <rect width={18} height={18} rx={4} fill={expanded ? '#1d4ed8' : '#374151'} stroke="#93c5fd" strokeWidth={1.2} />
      <text
        x={9}
        y={13}
        textAnchor="middle"
        fill="#fff"
        fontSize={14}
        fontWeight="700"
        fontFamily={FONT}
        style={{ userSelect: 'none', pointerEvents: 'none' }}
      >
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
              ? `Code fishbone (${activeCodeFiles.length} file${activeCodeFiles.length > 1 ? 's' : ''})`
              : 'Data fishbone'}
          </h2>
          <p className="text-[10px] text-gray-500">
            {isCodeMode ? `${laidOutCode.length} nodes` : `${dataNodes.length} nodes`}
            {' ? '}
            Drag to pan ? Wheel to zoom ? +/- expand branches
            {fileLinks.length > 0 && ` ? ${fileLinks.length} cross-file`}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => expandAll(allNodeIds)}
            className="px-2 py-1 text-[10px] bg-blue-700/80 hover:bg-blue-600 rounded text-white"
          >
            Expand All
          </button>
          <button
            type="button"
            onClick={() => collapseAll()}
            className="px-2 py-1 text-[10px] bg-gray-700 hover:bg-gray-600 rounded text-white"
          >
            Collapse
          </button>
          <button
            type="button"
            onClick={() => setTransform((t) => ({ ...t, k: Math.min(3, t.k * 1.2) }))}
            className="p-1.5 hover:bg-gray-800 rounded text-gray-300"
          >
            <ZoomIn size={14} />
          </button>
          <span className="text-[10px] text-gray-500 w-9 text-center">{Math.round(transform.k * 100)}%</span>
          <button
            type="button"
            onClick={() => setTransform((t) => ({ ...t, k: Math.max(0.12, t.k / 1.2) }))}
            className="p-1.5 hover:bg-gray-800 rounded text-gray-300"
          >
            <ZoomOut size={14} />
          </button>
          <button type="button" onClick={fitView} className="p-1.5 hover:bg-gray-800 rounded text-gray-300" title="Fit">
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            onClick={handleExport}
            data-action="export"
            className="p-1.5 hover:bg-gray-800 rounded text-gray-300"
          >
            <Download size={14} />
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="flex-1 overflow-hidden relative touch-none"
        style={{ cursor: dragRef.current.active ? 'grabbing' : 'grab' }}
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
            <filter id="nodeShadow">
              <feDropShadow dx="0" dy="1" stdDeviation="2" floodOpacity="0.35" />
            </filter>
          </defs>
          <g
            ref={viewportRef}
            className="viewport"
            transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}
          >
            {isCodeMode ? (
              <>
                {codeEdges.map(({ sourceId, targetId }) => {
                  const s = nodeById.get(sourceId);
                  const t = nodeById.get(targetId);
                  if (!s || !t) return null;
                  const x1 = s.x + NODE_W;
                  const y1 = s.y + yOffset + NODE_H / 2;
                  const x2 = t.x;
                  const y2 = t.y + yOffset + NODE_H / 2;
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
                {laidOutCode.map((node) => {
                  const selected = selectedId === node.id;
                  const highlighted = highlightedNodeIds.includes(node.id);
                  const isSearchCurrent = currentSearchId === node.id;
                  const color = getBlockColor(node.type);
                  const orig = codeRootRaw ? findCodeBlock(codeRootRaw, node.id) : undefined;
                  const origHasKids = !!(orig?.children && orig.children.length > 0);
                  const expanded = isExpanded(node.id);
                  const label = codeNodeLabel(node);

                  return (
                    <g
                      key={node.id}
                      data-node={node.id}
                      transform={`translate(${node.x}, ${node.y + yOffset})`}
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
                        stroke={
                          isSearchCurrent
                            ? '#fbbf24'
                            : highlighted
                              ? '#60a5fa'
                              : node.externalCall
                                ? '#ef4444'
                                : color
                        }
                        strokeWidth={selected || isSearchCurrent || highlighted ? 2.5 : 1.5}
                        strokeDasharray={node.externalCall && !selected ? '4 2' : undefined}
                        filter="url(#nodeShadow)"
                      />
                      {origHasKids && renderExpandBtn(node.id, expanded)}
                      <text
                        x={origHasKids ? 30 : NODE_W / 2}
                        y={22}
                        textAnchor={origHasKids ? 'start' : 'middle'}
                        fill={selected || isSearchCurrent ? '#fff' : '#e5e7eb'}
                        fontSize={11}
                        fontFamily={FONT}
                        fontWeight="600"
                        style={{ pointerEvents: 'none' }}
                      >
                        {label}
                      </text>
                      <text
                        x={NODE_W / 2}
                        y={40}
                        textAnchor="middle"
                        fill="#9ca3af"
                        fontSize={9}
                        fontFamily={FONT}
                        style={{ pointerEvents: 'none' }}
                      >
                        {node.type}
                        {node.startLine > 0 ? ` ? L${node.startLine}-${node.endLine}` : ''}
                      </text>
                    </g>
                  );
                })}
              </>
            ) : fishbone ? (
              <>
                {dataEdges.map(({ source, target }) => {
                  const x1 = (source.x || 0) + NODE_W;
                  const y1 = (source.y || 0) + yOffset + NODE_H / 2;
                  const x2 = target.x || 0;
                  const y2 = (target.y || 0) + yOffset + NODE_H / 2;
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
                  const rawHasKids = (() => {
                    if (!fishboneRaw) return false;
                    const find = (n: DiagramNode): DiagramNode | undefined => {
                      if (n.id === node.id) return n;
                      for (const c of n.children || []) {
                        const f = find(c);
                        if (f) return f;
                      }
                      return undefined;
                    };
                    const found = find(fishboneRaw);
                    return !!(found?.children && found.children.length > 0);
                  })();
                  const expanded = isExpanded(node.id);
                  const label = dataSummaryLabel(node);

                  return (
                    <g
                      key={node.id}
                      data-node={node.id}
                      transform={`translate(${node.x || 0}, ${(node.y || 0) + yOffset})`}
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
                        fill={selected ? node.color || '#3b82f6' : '#1f2937'}
                        stroke={node.color || '#3b82f6'}
                        strokeWidth={selected ? 2.5 : 1.5}
                        filter="url(#nodeShadow)"
                      />
                      {rawHasKids && renderExpandBtn(node.id, expanded)}
                      <text
                        x={rawHasKids ? 30 : NODE_W / 2}
                        y={NODE_H / 2 + 1}
                        textAnchor={rawHasKids ? 'start' : 'middle'}
                        dominantBaseline="middle"
                        fill={selected ? '#fff' : '#e5e7eb'}
                        fontSize={11}
                        fontFamily={FONT}
                        style={{ pointerEvents: 'none' }}
                      >
                        {label.length > (rawHasKids ? 16 : 20)
                          ? `${label.slice(0, rawHasKids ? 14 : 18)}Åc`
                          : label}
                      </text>
                    </g>
                  );
                })}
              </>
            ) : null}
          </g>
        </svg>

        {fileLinks.length > 0 && (
          <div className="absolute bottom-2 left-2 right-2 max-h-20 overflow-y-auto bg-gray-900/90 border border-gray-700 rounded px-2 py-1.5 text-[10px] pointer-events-none">
            <p className="text-amber-400 font-semibold mb-0.5">Cross-file</p>
            {fileLinks.slice(0, 6).map((d, i) => (
              <p key={i} className="text-gray-400 font-mono truncate">
                <span className="text-blue-300">{d.functionName}</span>
                {' ? '}
                {d.from.split(/[\\/]/).pop()} Å® {d.to.split(/[\\/]/).pop()}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default DiagramViewer;
