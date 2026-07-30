import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import * as d3 from 'd3';
import { useAnalysisStore } from '../../../store/analysisStore';
import {
  generateFishboneDiagram,
  flattenNodes,
  flattenEdges,
} from '../../../utils/diagramGenerator';
import { CodeBlock, getBlockColor } from '../../../utils/codeExtractor';
import { useDiagramState } from '../hooks/useDiagramState';
import { useSearchStore } from '../../../store/searchStore';
import { Download, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';

const NODE_W = 148;
const NODE_H = 44;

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

/** Filter tree by expanded set ? collapsed nodes keep stub without children rendered */
function filterByExpanded(blocks: CodeBlock[], isExpanded: (id: string) => boolean): CodeBlock[] {
  return blocks.map((b) => {
    const hasKids = !!(b.children && b.children.length);
    if (!hasKids) return { ...b, children: undefined };
    if (!isExpanded(b.id)) return { ...b, children: undefined };
    return { ...b, children: filterByExpanded(b.children!, isExpanded) };
  });
}

function layoutCodeBlocks(root: CodeBlock): LaidOutBlock[] {
  const H_GAP = 64;
  const V_GAP = 54;
  const out: LaidOutBlock[] = [];

  const leafCount = (n: CodeBlock): number => {
    if (!n.children?.length) return 1;
    return n.children.reduce((s, c) => s + leafCount(c), 0);
  };

  const assign = (n: CodeBlock, depth: number, yCenter: number) => {
    out.push({ ...n, x: depth * (NODE_W + H_GAP) + 40, y: yCenter });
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

  assign(root, 0, Math.max(leafCount(root) * V_GAP, 360) / 2);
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
    // If structure already has a file root, use its children
    if (structure.length === 1 && structure[0].type === 'file') {
      return {
        ...structure[0],
        id: `multifile-${path}`,
        name,
        file: path,
      };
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
  const { isExpanded, toggleNode, expandAll, collapseAll, expandNode } = useDiagramState();

  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [forceLarge, setForceLarge] = useState(false);
  const zoomBehavior = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  useEffect(() => {
    setForceLarge(false);
  }, [selectedFile?.path]);

  // Seed expand once when active code set changes and nothing expanded yet
  useEffect(() => {
    const activeCode = files.filter((f) => f.active && f.codeStructure?.length);
    if (!activeCode.length) return;
    const ids = ['project-root'];
    for (const f of activeCode) {
      ids.push(`multifile-${f.path}`);
      if (f.codeStructure) {
        for (const b of f.codeStructure) {
          ids.push(b.id);
          if (b.type === 'file' && b.children) {
            b.children.forEach((c) => ids.push(c.id));
          } else if (b.children) {
            b.children.forEach((c) => ids.push(c.id));
          }
        }
      }
    }
    expandAll(ids.slice(0, 60));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files.map((f) => `${f.path}:${f.active}`).join('|')]);

  const MAX_SAFE_SIZE = 10 * 1024 * 1024;
  const isTooLarge = !!selectedFile && selectedFile.content.length > MAX_SAFE_SIZE && !forceLarge;

  const activeCodeFiles = useMemo(
    () => files.filter((f) => f.active && f.codeStructure && f.codeStructure.length > 0),
    [files],
  );

  const isCodeMode = activeCodeFiles.length > 0;

  const codeRootRaw = useMemo(() => {
    if (!isCodeMode) return null;
    if (activeCodeFiles.length === 1) {
      const s = activeCodeFiles[0].codeStructure!;
      return s[0];
    }
    return buildMultiFileRoot(
      activeCodeFiles.map((f) => ({ path: f.path, structure: f.codeStructure! })),
    );
  }, [isCodeMode, activeCodeFiles]);

  const codeRoot = useMemo(() => {
    if (!codeRootRaw) return null;
    const filtered = filterByExpanded([codeRootRaw], isExpanded);
    return filtered[0];
  }, [codeRootRaw, isExpanded]);

  const allNodeIds = useMemo(
    () => (codeRootRaw ? collectIds([codeRootRaw]) : []),
    [codeRootRaw],
  );

  const laidOutCode = useMemo(() => (codeRoot ? layoutCodeBlocks(codeRoot) : []), [codeRoot]);
  const codeEdges = useMemo(() => (codeRoot ? flattenCodeEdges(codeRoot) : []), [codeRoot]);

  const fishbone = useMemo(() => {
    if (isTooLarge || isCodeMode) return null;
    if (!selectedData?.data || (selectedData.data as { isMermaid?: boolean }).isMermaid) return null;
    if ((selectedData.data as { error?: boolean }).error) return null;
    return generateFishboneDiagram(selectedData.data, 4);
  }, [selectedData, isTooLarge, isCodeMode]);

  const dataNodes = useMemo(() => (fishbone ? flattenNodes(fishbone) : []), [fishbone]);
  const dataEdges = useMemo(() => (fishbone ? flattenEdges(fishbone) : []), [fishbone]);

  const bounds = useMemo(() => {
    const nodes = isCodeMode ? laidOutCode : dataNodes.map((n) => ({ x: n.x || 0, y: n.y || 0 }));
    if (!nodes.length) return { w: 800, h: 600, minY: 0 };
    const maxX = Math.max(...nodes.map((n) => n.x + NODE_W)) + 60;
    const maxY = Math.max(...nodes.map((n) => n.y + NODE_H)) + 60;
    const minY = Math.min(...nodes.map((n) => n.y));
    return { w: Math.max(maxX, 800), h: Math.max(maxY - Math.min(minY, 0) + 80, 500), minY };
  }, [isCodeMode, laidOutCode, dataNodes]);

  useEffect(() => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);
    const g = svg.select<SVGGElement>('g.viewport');
    const zb = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.15, 3])
      .on('zoom', (e) => {
        g.attr('transform', e.transform);
        setZoom(e.transform.k);
      });
    svg.call(zb);
    zoomBehavior.current = zb;
  }, [codeRoot, fishbone]);

  // Expand + select when search jumps
  useEffect(() => {
    const m = matches[currentMatchIndex];
    if (!m) return;
    expandNode(m.nodeId);
    // also expand ancestors by id prefix
    allNodeIds.filter((id) => m.nodeId.startsWith(id) || id === 'project-root').forEach(expandNode);
  }, [currentMatchIndex, matches, expandNode, allNodeIds]);

  const fitView = useCallback(() => {
    if (!svgRef.current || !containerRef.current || !zoomBehavior.current) return;
    const { width, height } = containerRef.current.getBoundingClientRect();
    const scale = Math.min(width / bounds.w, height / bounds.h, 1) * 0.9;
    const tx = (width - bounds.w * scale) / 2;
    d3.select(svgRef.current)
      .transition()
      .duration(280)
      .call(zoomBehavior.current.transform, d3.zoomIdentity.translate(tx, 16).scale(scale));
  }, [bounds]);

  const handleExport = async () => {
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    await window.electronAPI?.exportSvg?.(clone.outerHTML);
  };

  const yOffset = bounds.minY < 0 ? -bounds.minY + 40 : 40;
  const selectedId = selectedNode && 'id' in selectedNode ? selectedNode.id : null;
  const currentSearchId = matches[currentMatchIndex]?.nodeId;

  if (!selectedData && !isCodeMode) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950 text-gray-500">
        <div className="text-center">
          <p className="text-lg font-medium">No data to visualize</p>
          <p className="text-sm mt-1">Add & check files to build the diagram</p>
        </div>
      </div>
    );
  }

  if (isTooLarge && selectedFile && !isCodeMode) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950">
        <button onClick={() => setForceLarge(true)} className="px-4 py-2 bg-blue-600 rounded-lg text-sm">
          File too large ? analyze anyway
        </button>
      </div>
    );
  }

  const nodeById = new Map(laidOutCode.map((n) => [n.id, n]));
  const fileLinks = crossFileDependencies.filter((d) =>
    activeCodeFiles.some((f) => f.path === d.from || f.path === d.to),
  );

  return (
    <div className="flex-1 flex flex-col bg-gray-950 overflow-hidden min-w-0">
      <div className="px-3 py-2 border-b border-gray-800 bg-gray-900/50 flex items-center justify-between shrink-0 gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white truncate">
            {isCodeMode
              ? `Code Structure (${activeCodeFiles.length} file${activeCodeFiles.length > 1 ? 's' : ''})`
              : 'Fishbone Diagram'}
          </h2>
          <p className="text-[10px] text-gray-500">
            {isCodeMode ? `${laidOutCode.length} visible nodes` : `${dataNodes.length} nodes`}
            {fileLinks.length > 0 && ` ? ${fileLinks.length} cross-file`}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isCodeMode && (
            <>
              <button
                onClick={() => expandAll(allNodeIds)}
                className="px-2 py-1 text-[10px] bg-blue-700/80 hover:bg-blue-600 rounded text-white"
              >
                Expand All
              </button>
              <button
                onClick={() => collapseAll()}
                className="px-2 py-1 text-[10px] bg-gray-700 hover:bg-gray-600 rounded text-white"
              >
                Collapse
              </button>
            </>
          )}
          <button
            onClick={() =>
              zoomBehavior.current &&
              svgRef.current &&
              d3.select(svgRef.current).transition().call(zoomBehavior.current.scaleBy, 1.25)
            }
            className="p-1.5 hover:bg-gray-800 rounded text-gray-300"
          >
            <ZoomIn size={14} />
          </button>
          <span className="text-[10px] text-gray-500 w-9 text-center">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() =>
              zoomBehavior.current &&
              svgRef.current &&
              d3.select(svgRef.current).transition().call(zoomBehavior.current.scaleBy, 0.8)
            }
            className="p-1.5 hover:bg-gray-800 rounded text-gray-300"
          >
            <ZoomOut size={14} />
          </button>
          <button onClick={fitView} className="p-1.5 hover:bg-gray-800 rounded text-gray-300">
            <Maximize2 size={14} />
          </button>
          <button onClick={handleExport} data-action="export" className="p-1.5 hover:bg-gray-800 rounded text-gray-300">
            <Download size={14} />
          </button>
        </div>
      </div>

      <div ref={containerRef} className="flex-1 overflow-hidden relative">
        <svg
          ref={svgRef}
          className="codemap-diagram w-full h-full cursor-grab active:cursor-grabbing"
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
          <g className="viewport">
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
                      className="transition-opacity duration-200"
                    />
                  );
                })}
                {fileLinks.map((dep, i) => {
                  const callers = laidOutCode.filter(
                    (n) =>
                      (n.file === dep.from || n.id.includes(dep.from)) &&
                      (n.name === dep.functionName ||
                        n.name.endsWith('.' + dep.functionName) ||
                        (n.calls || []).includes(dep.functionName)),
                  );
                  const callees = laidOutCode.filter(
                    (n) =>
                      (n.file === dep.to || n.id === `multifile-${dep.to}`) &&
                      (n.name === dep.functionName || n.name.endsWith('.' + dep.functionName)),
                  );
                  const s = callers[0];
                  const t = callees[0] || laidOutCode.find((n) => n.id === `multifile-${dep.to}`);
                  if (!s || !t || s.id === t.id) return null;
                  const x1 = s.x + NODE_W / 2;
                  const y1 = s.y + yOffset + NODE_H;
                  const x2 = t.x + NODE_W / 2;
                  const y2 = t.y + yOffset;
                  return (
                    <path
                      key={`xfile-${i}-${dep.functionName}`}
                      d={`M${x1},${y1} C${x1},${y1 + 40} ${x2},${y2 - 40} ${x2},${y2}`}
                      fill="none"
                      stroke="#ef4444"
                      strokeWidth={1.25}
                      strokeDasharray="5 3"
                      opacity={0.7}
                    />
                  );
                })}
                {laidOutCode.map((node) => {
                  const selected = selectedId === node.id;
                  const highlighted = highlightedNodeIds.includes(node.id);
                  const isSearchCurrent = currentSearchId === node.id;
                  const color = getBlockColor(node.type);
                  const origHasKids = (() => {
                    const find = (list: CodeBlock[]): CodeBlock | undefined => {
                      for (const b of list) {
                        if (b.id === node.id) return b;
                        if (b.children) {
                          const f = find(b.children);
                          if (f) return f;
                        }
                      }
                      return undefined;
                    };
                    const found = codeRootRaw ? find([codeRootRaw]) : undefined;
                    return !!(found?.children && found.children.length > 0);
                  })();
                  const expanded = isExpanded(node.id);

                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y + yOffset})`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedNode(node)}
                      className="transition-transform duration-200"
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
                      {/* +/- expand control */}
                      {origHasKids && (
                        <g
                          transform="translate(6, 14)"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleNode(node.id);
                          }}
                        >
                          <rect width={16} height={16} rx={3} fill="#374151" stroke="#9ca3af" strokeWidth={1} />
                          <text
                            x={8}
                            y={12}
                            textAnchor="middle"
                            fill="#fff"
                            fontSize={12}
                            fontWeight="bold"
                            style={{ userSelect: 'none' }}
                          >
                            {expanded ? '?' : '+'}
                          </text>
                        </g>
                      )}
                      <text
                        x={origHasKids ? 28 : NODE_W / 2}
                        y={18}
                        textAnchor={origHasKids ? 'start' : 'middle'}
                        fill={selected || isSearchCurrent ? '#fff' : '#e5e7eb'}
                        fontSize={11}
                        fontFamily="Consolas, monospace"
                        fontWeight="600"
                      >
                        {(node.name.length > (origHasKids ? 12 : 15)
                          ? node.name.slice(0, origHasKids ? 10 : 13) + 'Åc'
                          : node.name)}
                      </text>
                      <text
                        x={NODE_W / 2}
                        y={34}
                        textAnchor="middle"
                        fill="#9ca3af"
                        fontSize={9}
                        fontFamily="Consolas, monospace"
                      >
                        {node.type}
                        {node.startLine > 0 ? ` ? L${node.startLine}` : ''}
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
                    />
                  );
                })}
                {dataNodes.map((node) => {
                  const selected = selectedId === node.id;
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x || 0}, ${(node.y || 0) + yOffset})`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedNode(node)}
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
                      <text
                        x={NODE_W / 2}
                        y={NODE_H / 2 + 1}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill={selected ? '#fff' : '#e5e7eb'}
                        fontSize={11}
                        fontFamily="Consolas, monospace"
                      >
                        {String(node.label).length > 16
                          ? String(node.label).slice(0, 14) + 'Åc'
                          : node.label}
                      </text>
                    </g>
                  );
                })}
              </>
            ) : null}
          </g>
        </svg>

        {fileLinks.length > 0 && (
          <div className="absolute bottom-2 left-2 right-2 max-h-20 overflow-y-auto bg-gray-900/90 border border-gray-700 rounded px-2 py-1.5 text-[10px]">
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
