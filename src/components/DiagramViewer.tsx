import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { useAnalysisStore } from '../store/analysisStore';
import {
  generateFishboneDiagram,
  flattenNodes,
  flattenEdges,
  DiagramNode,
} from '../utils/diagramGenerator';
import { CodeBlock, getBlockColor } from '../utils/codeExtractor';
import { Download, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';

const NODE_W = 140;
const NODE_H = 42;

interface LaidOutBlock extends CodeBlock {
  x: number;
  y: number;
}

function layoutCodeBlocks(root: CodeBlock): LaidOutBlock[] {
  const H_GAP = 70;
  const V_GAP = 56;
  const out: LaidOutBlock[] = [];

  const leafCount = (n: CodeBlock): number => {
    if (!n.children?.length) return 1;
    return n.children.reduce((s, c) => s + leafCount(c), 0);
  };

  const assign = (n: CodeBlock, depth: number, yCenter: number) => {
    const node: LaidOutBlock = { ...n, x: depth * (NODE_W + H_GAP) + 40, y: yCenter };
    out.push(node);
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

const DiagramViewer: React.FC = () => {
  const {
    selectedData,
    selectedFile,
    selectedNode,
    setSelectedNode,
    codeStructure,
    crossFileDependencies,
  } = useAnalysisStore();
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [forceLarge, setForceLarge] = useState(false);
  const zoomBehavior = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  useEffect(() => {
    setForceLarge(false);
  }, [selectedFile?.path]);

  const MAX_SAFE_SIZE = 10 * 1024 * 1024;
  const isTooLarge = !!selectedFile && selectedFile.content.length > MAX_SAFE_SIZE && !forceLarge;

  const isCodeMode =
    !!codeStructure.length &&
    (selectedData?.format === 'code' ||
      /\.(js|jsx|ts|tsx|mjs|cjs|py|cs|aspx)$/i.test(selectedFile?.path || ''));

  const codeRoot = useMemo(() => {
    if (!isCodeMode || !codeStructure.length) return null;
    return codeStructure[0];
  }, [isCodeMode, codeStructure]);

  const laidOutCode = useMemo(() => (codeRoot ? layoutCodeBlocks(codeRoot) : []), [codeRoot]);
  const codeEdges = useMemo(() => (codeRoot ? flattenCodeEdges(codeRoot) : []), [codeRoot]);

  const fishbone = useMemo(() => {
    if (isTooLarge || isCodeMode) return null;
    if (!selectedData?.data || (selectedData.data as { isMermaid?: boolean }).isMermaid) return null;
    if ((selectedData.data as { error?: boolean }).error) return null;
    const start = performance.now();
    const result = generateFishboneDiagram(selectedData.data, 4);
    console.log(`[Fishbone] built in ${(performance.now() - start).toFixed(2)}ms`);
    return result;
  }, [selectedData, isTooLarge, isCodeMode]);

  const dataNodes = useMemo(() => (fishbone ? flattenNodes(fishbone) : []), [fishbone]);
  const dataEdges = useMemo(() => (fishbone ? flattenEdges(fishbone) : []), [fishbone]);

  const bounds = useMemo(() => {
    if (isCodeMode && laidOutCode.length) {
      const maxX = Math.max(...laidOutCode.map((n) => n.x + NODE_W)) + 60;
      const maxY = Math.max(...laidOutCode.map((n) => n.y + NODE_H)) + 60;
      const minY = Math.min(...laidOutCode.map((n) => n.y));
      return { w: Math.max(maxX, 800), h: Math.max(maxY - Math.min(minY, 0) + 80, 500), minY };
    }
    if (!dataNodes.length) return { w: 800, h: 600, minY: 0 };
    const maxX = Math.max(...dataNodes.map((n) => (n.x || 0) + NODE_W)) + 60;
    const maxY = Math.max(...dataNodes.map((n) => (n.y || 0) + NODE_H)) + 60;
    const minY = Math.min(...dataNodes.map((n) => n.y || 0));
    return { w: Math.max(maxX, 800), h: Math.max(maxY - Math.min(minY, 0) + 80, 500), minY };
  }, [isCodeMode, laidOutCode, dataNodes]);

  useEffect(() => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);
    const g = svg.select<SVGGElement>('g.viewport');
    const zb = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 3])
      .on('zoom', (e) => {
        g.attr('transform', e.transform);
        setZoom(e.transform.k);
      });
    svg.call(zb);
    zoomBehavior.current = zb;
  }, [fishbone, codeRoot]);

  const fitView = () => {
    if (!svgRef.current || !containerRef.current || !zoomBehavior.current) return;
    const { width, height } = containerRef.current.getBoundingClientRect();
    const scale = Math.min(width / bounds.w, height / bounds.h, 1) * 0.9;
    const tx = (width - bounds.w * scale) / 2;
    d3.select(svgRef.current)
      .transition()
      .duration(300)
      .call(zoomBehavior.current.transform, d3.zoomIdentity.translate(tx, 20).scale(scale));
  };

  const handleExport = async () => {
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const svg = clone.outerHTML;
    if (window.electronAPI?.exportSvg) await window.electronAPI.exportSvg(svg);
  };

  const yOffset = bounds.minY < 0 ? -bounds.minY + 40 : 40;

  const selectedId = selectedNode && 'id' in selectedNode ? selectedNode.id : null;

  if (!selectedData) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950">
        <div className="text-center text-gray-500">
          <p className="text-lg font-medium">No data to visualize</p>
          <p className="text-sm mt-1">Add a file to generate the fishbone diagram</p>
        </div>
      </div>
    );
  }

  if (isTooLarge && selectedFile) {
    const mb = Math.round(selectedFile.content.length / 1024 / 1024);
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950">
        <div className="text-center text-gray-300 max-w-sm px-4">
          <p className="text-lg font-medium">File too large ({mb} MB)</p>
          <button
            onClick={() => setForceLarge(true)}
            className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg text-sm"
          >
            Analyze anyway (may be slow)
          </button>
        </div>
      </div>
    );
  }

  if ((selectedData.data as { error?: boolean })?.error) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950 px-6">
        <div className="text-center text-red-300/90 max-w-md">
          <p className="text-lg font-medium">Parse error</p>
          <p className="text-sm text-gray-400 mt-2 font-mono">
            {String((selectedData.data as { message?: string }).message || 'Unknown error')}
          </p>
        </div>
      </div>
    );
  }

  if ((selectedData.data as { isMermaid?: boolean })?.isMermaid) {
    return (
      <div className="flex-1 flex flex-col bg-gray-950 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-gray-800 text-sm text-gray-300">Mermaid Source</div>
        <pre className="flex-1 overflow-auto p-4 text-xs font-mono text-emerald-300 whitespace-pre-wrap">
          {(selectedData.data as { content: string }).content}
        </pre>
      </div>
    );
  }

  if (isCodeMode && !codeRoot) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950 text-gray-500 text-sm">
        No code structure found in this file
      </div>
    );
  }

  if (!isCodeMode && !fishbone) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-950 text-gray-500 text-sm">
        Unable to build diagram for this data
      </div>
    );
  }

  const nodeById = new Map(laidOutCode.map((n) => [n.id, n]));
  const fileLinks = crossFileDependencies.filter(
    (d) => d.from === selectedFile?.path || d.to === selectedFile?.path,
  );

  return (
    <div className="flex-1 flex flex-col bg-gray-950 overflow-hidden min-w-0">
      <div className="px-4 py-2 border-b border-gray-800 bg-gray-900/50 flex items-center justify-between shrink-0">
        <div>
          <h2 className="text-sm font-semibold text-white">
            {isCodeMode ? 'Code Structure' : 'Fishbone Diagram'}
          </h2>
          <p className="text-[10px] text-gray-500">
            {selectedData.format.toUpperCase()}
            {isCodeMode
              ? ` ? ${laidOutCode.length} blocks`
              : ` ? ${dataNodes.length} nodes`}
            {fileLinks.length > 0 && ` ? ${fileLinks.length} cross-file links`}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() =>
              zoomBehavior.current &&
              svgRef.current &&
              d3.select(svgRef.current).transition().call(zoomBehavior.current.scaleBy, 1.25)
            }
            className="p-1.5 hover:bg-gray-800 rounded text-gray-300"
          >
            <ZoomIn size={15} />
          </button>
          <span className="text-[10px] text-gray-500 w-10 text-center">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() =>
              zoomBehavior.current &&
              svgRef.current &&
              d3.select(svgRef.current).transition().call(zoomBehavior.current.scaleBy, 0.8)
            }
            className="p-1.5 hover:bg-gray-800 rounded text-gray-300"
          >
            <ZoomOut size={15} />
          </button>
          <button onClick={fitView} className="p-1.5 hover:bg-gray-800 rounded text-gray-300">
            <Maximize2 size={15} />
          </button>
          <button
            onClick={handleExport}
            data-action="export"
            className="p-1.5 hover:bg-gray-800 rounded text-gray-300 ml-1"
          >
            <Download size={15} />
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
            <filter id="nodeShadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="1" stdDeviation="2" floodOpacity="0.4" />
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
                    />
                  );
                })}
                {laidOutCode.map((node) => {
                  const selected = selectedId === node.id;
                  const color = getBlockColor(node.type);
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y + yOffset})`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedNode(node)}
                    >
                      <rect
                        width={NODE_W}
                        height={NODE_H}
                        rx={6}
                        fill={selected ? color : '#1f2937'}
                        stroke={node.externalCall ? '#ef4444' : color}
                        strokeWidth={selected || node.externalCall ? 2.5 : 1.5}
                        strokeDasharray={node.externalCall && !selected ? '4 2' : undefined}
                        filter="url(#nodeShadow)"
                      />
                      <text
                        x={NODE_W / 2}
                        y={16}
                        textAnchor="middle"
                        fill={selected ? '#fff' : '#e5e7eb'}
                        fontSize={11}
                        fontFamily="Consolas, monospace"
                        fontWeight="600"
                      >
                        {node.name.length > 16 ? node.name.slice(0, 14) + 'Åc' : node.name}
                      </text>
                      <text
                        x={NODE_W / 2}
                        y={32}
                        textAnchor="middle"
                        fill={selected ? '#ddd' : '#9ca3af'}
                        fontSize={9}
                        fontFamily="Consolas, monospace"
                      >
                        {node.type} ? L{node.startLine}-{node.endLine}
                      </text>
                    </g>
                  );
                })}
              </>
            ) : (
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
            )}
          </g>
        </svg>

        {fileLinks.length > 0 && (
          <div className="absolute bottom-2 left-2 right-2 max-h-24 overflow-y-auto bg-gray-900/90 border border-gray-700 rounded-lg px-3 py-2 text-[10px]">
            <p className="text-amber-400 font-semibold mb-1">Cross-file links</p>
            {fileLinks.slice(0, 8).map((d, i) => (
              <p key={i} className="text-gray-400 font-mono truncate">
                <span className={d.status === 'resolved' ? 'text-blue-300' : 'text-red-300'}>
                  {d.functionName}
                </span>
                {' ? '}
                {d.from.split(/[\\/]/).pop()} L{d.lineNumber}
                {' Å® '}
                {d.to.split(/[\\/]/).pop()}
                {d.definedLine ? ` L${d.definedLine}` : ''}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default DiagramViewer;
