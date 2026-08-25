import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bold, Download, Plus, Redo2, Undo2 } from 'lucide-react';
import { useAnalysisStore } from '../../store/analysisStore';
import {
  MIND_COLORS,
  MindMapDoc,
  LaidMindNode,
  addChild,
  addSibling,
  createEmptyMindMap,
  deleteNode,
  layoutMindMap,
  parseMindMap,
  serializeMindMap,
  updateNode,
} from './mindmapModel';
import { buildDiagramExportSvg, svgToPngBytes, wrapSvgAsHtml } from '../../utils/diagramExport';

type History = { past: MindMapDoc[]; future: MindMapDoc[] };

interface MindMapCanvasProps {
  filePath: string;
  content: string;
}

/** MindMup-like offline mind map editor for CodeMap. */
export const MindMapCanvas: React.FC<MindMapCanvasProps> = ({ filePath, content }) => {
  const replaceFileContent = useAnalysisStore((s) => s.replaceFileContent);
  const [doc, setDoc] = useState<MindMapDoc>(() => parseMindMap(content) || createEmptyMindMap());
  const [selectedId, setSelectedId] = useState<string>(() => doc.root.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [transform, setTransform] = useState({ x: 40, y: 40, k: 1 });
  const [history, setHistory] = useState<History>({ past: [], future: [] });
  const [helpOpen, setHelpOpen] = useState(true);
  const dragRef = useRef({ active: false, moved: false, sx: 0, sy: 0, ox: 0, oy: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<number | null>(null);
  const skipNextContentSync = useRef(false);
  const editRef = useRef<HTMLTextAreaElement>(null);

  const laid = useMemo(() => layoutMindMap(doc.root), [doc]);
  const byId = useMemo(() => new Map(laid.map((n) => [n.id, n])), [laid]);
  const selected = byId.get(selectedId) || laid[0];

  // Sync from store when another source updates content (load/open).
  useEffect(() => {
    if (skipNextContentSync.current) {
      skipNextContentSync.current = false;
      return;
    }
    const parsed = parseMindMap(content);
    if (parsed) {
      setDoc(parsed);
      setSelectedId(parsed.root.id);
      setEditingId(null);
      setHistory({ past: [], future: [] });
    }
  }, [filePath, content]);

  const persist = useCallback(
    (next: MindMapDoc) => {
      skipNextContentSync.current = true;
      const raw = serializeMindMap(next);
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        void replaceFileContent(filePath, raw, false);
      }, 280);
    },
    [filePath, replaceFileContent],
  );

  const commit = useCallback(
    (next: MindMapDoc | null, selectId?: string) => {
      if (!next) return;
      setHistory((h) => ({ past: [...h.past.slice(-80), doc], future: [] }));
      setDoc(next);
      if (selectId) setSelectedId(selectId);
      persist(next);
    },
    [doc, persist],
  );

  const undo = useCallback(() => {
    setHistory((h) => {
      if (!h.past.length) return h;
      const prev = h.past[h.past.length - 1];
      const past = h.past.slice(0, -1);
      setDoc(prev);
      persist(prev);
      return { past, future: [doc, ...h.future].slice(0, 80) };
    });
  }, [doc, persist]);

  const redo = useCallback(() => {
    setHistory((h) => {
      if (!h.future.length) return h;
      const [next, ...future] = h.future;
      setDoc(next);
      persist(next);
      return { past: [...h.past, doc], future };
    });
  }, [doc, persist]);

  const startEdit = useCallback(
    (node: LaidMindNode) => {
      setSelectedId(node.id);
      setEditingId(node.id);
      setEditText(node.text);
      window.setTimeout(() => {
        editRef.current?.focus();
        editRef.current?.select();
      }, 0);
    },
    [],
  );

  const finishEdit = useCallback(() => {
    if (!editingId) return;
    const next = updateNode(doc, editingId, { text: editText.trim() || 'Idea' });
    setEditingId(null);
    if (next) commit(next, editingId);
  }, [commit, doc, editText, editingId]);

  const onAddChild = useCallback(() => {
    const res = addChild(doc, selectedId);
    if (!res) return;
    commit(res.doc, res.nodeId);
    window.setTimeout(() => {
      const node = layoutMindMap(res.doc.root).find((n) => n.id === res.nodeId);
      if (node) startEdit(node);
    }, 0);
  }, [commit, doc, selectedId, startEdit]);

  const onAddSibling = useCallback(() => {
    const res = addSibling(doc, selectedId);
    if (!res) return;
    commit(res.doc, res.nodeId);
    window.setTimeout(() => {
      const node = layoutMindMap(res.doc.root).find((n) => n.id === res.nodeId);
      if (node) startEdit(node);
    }, 0);
  }, [commit, doc, selectedId, startEdit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      const inField = tag === 'input' || tag === 'textarea' || (e.target as HTMLElement)?.isContentEditable;
      if (editingId) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setEditingId(null);
        }
        return;
      }
      if (inField) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        onAddChild();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        onAddSibling();
        return;
      }
      if (e.key === ' ' || e.key === 'F2') {
        e.preventDefault();
        if (selected) startEdit(selected);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const next = deleteNode(doc, selectedId);
        if (next) commit(next, next.root.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commit, doc, editingId, onAddChild, onAddSibling, redo, selected, selectedId, startEdit, undo]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) {
        setTransform((t) => ({ ...t, x: t.x - e.deltaX, y: t.y - e.deltaY }));
        return;
      }
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      setTransform((t) => {
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        const k = Math.min(2.8, Math.max(0.25, t.k * factor));
        const wx = (mx - t.x) / t.k;
        const wy = (my - t.y) / t.k;
        return { k, x: mx - wx * k, y: my - wy * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const exportMap = async () => {
    const api = window.electronAPI;
    if (!api?.exportDiagramDialog || !api.exportDiagramWrite) return;
    const choice = await api.exportDiagramDialog();
    if (!choice.success || !choice.path || !choice.format) return;
    const nodes = laid.map((n) => ({
      id: n.id,
      x: n.x,
      y: n.y,
      w: n.w,
      h: n.h,
      name: n.text,
      subtitle: '',
      color: n.color,
      filePath,
    }));
    const edges = laid
      .filter((n) => n.parentId)
      .map((n) => {
        const p = byId.get(n.parentId!);
        if (!p) return null;
        return {
          x1: p.x + p.w,
          y1: p.y + p.h / 2,
          x2: n.x,
          y2: n.y + n.h / 2,
        };
      })
      .filter(Boolean) as { x1: number; y1: number; x2: number; y2: number }[];
    const { svg, width, height } = buildDiagramExportSvg({
      nodes,
      edges,
      regions: [],
      crossLinks: [],
    });
    if (choice.format === 'png') {
      const png = await svgToPngBytes(svg, width, height, 2);
      await api.exportDiagramWrite(choice.path, { format: 'png', content: Array.from(png) });
    } else if (choice.format === 'html') {
      await api.exportDiagramWrite(choice.path, { format: 'html', content: wrapSvgAsHtml(svg, doc.title) });
    } else {
      await api.exportDiagramWrite(choice.path, { format: 'svg', content: svg });
    }
  };

  const toolbarStyle: React.CSSProperties | undefined = selected
    ? {
        left: Math.max(8, selected.x * transform.k + transform.x + selected.w * transform.k * 0.5 - 160),
        top: Math.max(8, selected.y * transform.k + transform.y - 52),
      }
    : undefined;

  return (
    <div className="flex-1 flex flex-col bg-[#f8fafc] overflow-hidden min-w-0 relative">
      <div className="px-3 py-2 border-b border-gray-200 bg-white flex items-center justify-between shrink-0 gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-gray-900 truncate">{doc.title || 'Mind map'}</h2>
          <p className="text-[10px] text-gray-500">MindMup-style | Tab child ? Enter sibling ? Space edit</p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" className="p-1.5 rounded hover:bg-gray-100 text-gray-600" title="Undo" onClick={undo}>
            <Undo2 size={14} />
          </button>
          <button type="button" className="p-1.5 rounded hover:bg-gray-100 text-gray-600" title="Redo" onClick={redo}>
            <Redo2 size={14} />
          </button>
          <button type="button" className="p-1.5 rounded hover:bg-gray-100 text-gray-600" title="Add child (Tab)" onClick={onAddChild}>
            <Plus size={14} />
          </button>
          <button type="button" className="p-1.5 rounded hover:bg-gray-100 text-gray-600" title="Export" onClick={() => void exportMap()}>
            <Download size={14} />
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="flex-1 overflow-hidden relative touch-none"
        style={{ cursor: dragRef.current.active ? 'grabbing' : 'grab' }}
        onPointerDown={(e) => {
          if ((e.target as Element).closest?.('[data-mind-node],[data-mind-toolbar],[data-mind-plus]')) return;
          dragRef.current = { active: true, moved: false, sx: e.clientX, sy: e.clientY, ox: transform.x, oy: transform.y };
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.sx;
          const dy = e.clientY - dragRef.current.sy;
          if (Math.abs(dx) + Math.abs(dy) > 3) dragRef.current.moved = true;
          setTransform((t) => ({ ...t, x: dragRef.current.ox + dx, y: dragRef.current.oy + dy }));
        }}
        onPointerUp={() => {
          if (dragRef.current.active && !dragRef.current.moved) setSelectedId(doc.root.id);
          dragRef.current.active = false;
        }}
      >
        {selected && !editingId && (
          <div
            data-mind-toolbar="1"
            className="absolute z-20 flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-900/90 text-white shadow-lg"
            style={toolbarStyle}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {MIND_COLORS.map((c) => (
              <button
                key={c.bg}
                type="button"
                title={c.label}
                className="w-4 h-4 rounded-full border border-white/30"
                style={{ background: c.bg }}
                onClick={() => {
                  const next = updateNode(doc, selectedId, { color: c.bg, textColor: c.fg });
                  commit(next, selectedId);
                }}
              />
            ))}
            <button
              type="button"
              className={`px-1.5 py-0.5 rounded text-xs ${selected.bold ? 'bg-blue-500' : 'hover:bg-white/10'}`}
              title="Bold"
              onClick={() => {
                const next = updateNode(doc, selectedId, { bold: !selected.bold });
                commit(next, selectedId);
              }}
            >
              <Bold size={12} />
            </button>
          </div>
        )}

        <svg className="w-full h-full select-none" style={{ background: 'radial-gradient(circle at 20% 20%, #eef2ff 0%, #f8fafc 45%, #f1f5f9 100%)' }}>
          <g transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}>
            {laid
              .filter((n) => n.parentId)
              .map((n) => {
                const p = byId.get(n.parentId!);
                if (!p) return null;
                const x1 = p.x + p.w;
                const y1 = p.y + p.h / 2;
                const x2 = n.x;
                const y2 = n.y + n.h / 2;
                const mx = (x1 + x2) / 2;
                return (
                  <path
                    key={`e-${n.id}`}
                    d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
                    fill="none"
                    stroke="#cbd5e1"
                    strokeWidth={2}
                  />
                );
              })}

            {laid.map((n) => {
              const isSel = n.id === selectedId;
              return (
                <g
                  key={n.id}
                  data-mind-node="1"
                  transform={`translate(${n.x},${n.y})`}
                  style={{ cursor: 'pointer' }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedId(n.id);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startEdit(n);
                  }}
                >
                  <rect
                    width={n.w}
                    height={n.h}
                    rx={10}
                    fill={n.color}
                    stroke={isSel ? '#3b82f6' : '#94a3b8'}
                    strokeWidth={isSel ? 2.5 : 1}
                    filter={isSel ? 'url(#mmShadow)' : undefined}
                  />
                  {editingId !== n.id && (
                    <text
                      x={n.w / 2}
                      y={n.h / 2 + 1}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill={n.textColor}
                      fontSize={13}
                      fontWeight={n.bold ? 700 : 500}
                      fontFamily="Segoe UI, Noto Sans, sans-serif"
                      style={{ pointerEvents: 'none', userSelect: 'none' }}
                    >
                      {n.text.split(/\n/).map((line, i, arr) => (
                        <tspan key={i} x={n.w / 2} dy={i === 0 ? `${-((arr.length - 1) * 8)}` : 16}>
                          {line || ' '}
                        </tspan>
                      ))}
                    </text>
                  )}
                  {isSel && (
                    <>
                      <g
                        data-mind-plus="1"
                        transform={`translate(${n.w + 14}, ${n.h / 2})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddChild();
                        }}
                      >
                        <circle r={10} fill="#3b82f6" />
                        <path d="M-4 0 H4 M0 -4 V4" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
                      </g>
                      <g
                        data-mind-plus="1"
                        transform={`translate(-14, ${n.h / 2})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddSibling();
                        }}
                      >
                        <circle r={10} fill="#6366f1" />
                        <path d="M-4 0 H4 M0 -4 V4" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
                      </g>
                    </>
                  )}
                </g>
              );
            })}
          </g>
          <defs>
            <filter id="mmShadow">
              <feDropShadow dx="0" dy="1" stdDeviation="2" floodOpacity="0.25" />
            </filter>
          </defs>
        </svg>

        {editingId && selected && (
          <textarea
            ref={editRef}
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            onBlur={finishEdit}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                finishEdit();
              }
            }}
            className="absolute z-30 rounded-lg border-2 border-blue-500 px-2 py-1 text-[13px] shadow-lg resize-none"
            style={{
              left: selected.x * transform.k + transform.x,
              top: selected.y * transform.k + transform.y,
              width: Math.max(120, selected.w * transform.k),
              height: Math.max(40, selected.h * transform.k),
              background: selected.color,
              color: selected.textColor,
              fontWeight: selected.bold ? 700 : 500,
            }}
          />
        )}
      </div>

      {helpOpen && (
        <div className="absolute bottom-3 right-3 z-20 w-56 rounded-lg border border-gray-200 bg-white shadow-xl p-3 text-[11px] text-gray-700">
          <p className="font-semibold text-gray-900 mb-2">Welcome. Try the basics</p>
          <ul className="space-y-1">
            <li>
              <kbd className="px-1 bg-gray-100 rounded">Tab</kbd> Add child
            </li>
            <li>
              <kbd className="px-1 bg-gray-100 rounded">Enter</kbd> Add sibling
            </li>
            <li>
              <kbd className="px-1 bg-gray-100 rounded">Space</kbd> Edit text
            </li>
            <li>Drag canvas to pan</li>
            <li>
              <kbd className="px-1 bg-gray-100 rounded">Ctrl</kbd>+Scroll zoom
            </li>
          </ul>
          <button
            type="button"
            className="mt-2 w-full py-1 rounded bg-gray-900 text-white text-[11px]"
            onClick={() => setHelpOpen(false)}
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
};

export default MindMapCanvas;
