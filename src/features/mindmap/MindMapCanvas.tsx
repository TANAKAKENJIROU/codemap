import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Bold,
  CheckCircle2,
  Copy,
  Download,
  Plus,
  Redo2,
  Sparkles,
  UnfoldHorizontal,
  UnfoldVertical,
  Undo2,
} from 'lucide-react';
import { useAnalysisStore } from '../../store/analysisStore';
import {
  AlignMode,
  DistanceGuide,
  MIND_COLORS,
  MindMapDoc,
  MindNode,
  LaidMindNode,
  NavDir,
  SnapGuide,
  addChildSmart,
  addSiblingSmart,
  alignBoxes,
  cloneSelectionSubtrees,
  createEmptyMindMap,
  cutNodesPromoteChildren,
  deleteNodesSmart,
  distanceGuidesAround,
  insertAfterSmart,
  insertBeforeSmart,
  layoutMindMap,
  measureText,
  nearestNodeInDirection,
  nodesInRange,
  nodesInRect,
  parseMindMap,
  pasteNodesReplace,
  reflowBranchAndAncestors,
  serializeMindMap,
  smartBeautifyLayout,
  snapNodePosition,
  snapNodeSize,
  snapshotExactLayout,
  updateNode,
} from './mindmapModel';
import { buildDiagramExportSvg, svgToPngBytes, wrapSvgAsHtml } from '../../utils/diagramExport';
import { buildSvgClipboardPayload } from '../../utils/svgClipboard';

type History = { past: MindMapDoc[]; future: MindMapDoc[] };

type PanDrag = { kind: 'pan'; moved: boolean; sx: number; sy: number; ox: number; oy: number };
type MarqueeDrag = { kind: 'marquee'; moved: boolean; x0: number; y0: number; x1: number; y1: number };
type NodeDrag = {
  kind: 'node';
  primaryId: string;
  ids: string[];
  origins: Record<string, { x: number; y: number }>;
  moved: boolean;
  sx: number;
  sy: number;
  w: number;
  h: number;
};
type ResizeDrag = {
  kind: 'resize';
  id: string;
  moved: boolean;
  sx: number;
  sy: number;
  ow: number;
  oh: number;
  ox: number;
  oy: number;
};
type ActiveDrag = PanDrag | MarqueeDrag | NodeDrag | ResizeDrag | null;

interface MindMapCanvasProps {
  filePath: string;
  content: string;
}

function readThemeBg(): string {
  if (typeof document === 'undefined') return '#12181f';
  return getComputedStyle(document.documentElement).getPropertyValue('--cm-diagram-bg1').trim() || '#12181f';
}

/** Estimate caret index for center-aligned multiline node text at a local click. */
function caretIndexAtLocalPoint(
  text: string,
  bold: boolean | undefined,
  nodeW: number,
  nodeH: number,
  localX: number,
  localY: number,
): number {
  const lines = String(text || '').split(/\n/);
  const lineH = 18;
  const blockH = Math.max(lineH, lines.length * lineH);
  const top = nodeH / 2 - blockH / 2;
  let lineIdx = Math.floor((localY - top) / lineH);
  lineIdx = Math.max(0, Math.min(lines.length - 1, lineIdx));

  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    ctx = canvas.getContext('2d');
    if (ctx) ctx.font = `${bold ? 700 : 500} 13px "Noto Sans", "Segoe UI", sans-serif`;
  }

  const measure = (s: string) => {
    if (ctx) return ctx.measureText(s || '').width;
    return (s || '').length * (bold ? 8.2 : 7.4);
  };

  const line = lines[lineIdx] || '';
  const lineW = measure(line);
  const left = nodeW / 2 - lineW / 2;
  const rel = localX - left;
  let col = line.length;
  if (rel <= 0) col = 0;
  else {
    for (let i = 0; i < line.length; i++) {
      const mid = (measure(line.slice(0, i)) + measure(line.slice(0, i + 1))) / 2;
      if (rel <= mid) {
        col = i;
        break;
      }
      col = i + 1;
    }
  }

  let offset = 0;
  for (let i = 0; i < lineIdx; i++) offset += lines[i].length + 1;
  return offset + col;
}

/** MindMup-like offline mind map editor for CodeMap. */
export const MindMapCanvas: React.FC<MindMapCanvasProps> = ({ filePath, content }) => {
  const replaceFileContent = useAnalysisStore((s) => s.replaceFileContent);
  const [doc, setDoc] = useState<MindMapDoc>(() => parseMindMap(content) || createEmptyMindMap());
  const [selectedIds, setSelectedIds] = useState<string[]>(() => [doc.root.id]);
  const [selectedId, setSelectedId] = useState<string>(() => doc.root.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [transform, setTransform] = useState({ x: 40, y: 40, k: 1 });
  const [history, setHistory] = useState<History>({ past: [], future: [] });
  const [helpOpen, setHelpOpen] = useState(true);
  const [draftPos, setDraftPos] = useState<Record<string, { x: number; y: number }>>({});
  const [draftSize, setDraftSize] = useState<Record<string, { w: number; h: number }>>({});
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const [distGuides, setDistGuides] = useState<DistanceGuide[]>([]);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; nodeId: string } | null>(null);
  const [copyToast, setCopyToast] = useState<{ ok: boolean; message: string } | null>(null);
  const clipboardRef = useRef<{ nodes: MindNode[]; mode: 'copy' | 'cut' } | null>(null);
  const dragRef = useRef<ActiveDrag>(null);
  const draftPosRef = useRef(draftPos);
  const draftSizeRef = useRef(draftSize);
  const containerRef = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<number | null>(null);
  const skipNextContentSync = useRef(false);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const nodeMovedRef = useRef(false);
  draftPosRef.current = draftPos;
  draftSizeRef.current = draftSize;

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const selectOnly = useCallback((id: string) => {
    setSelectedId(id);
    setSelectedIds([id]);
  }, []);

  const laidBase = useMemo(() => layoutMindMap(doc.root), [doc]);
  const laid = useMemo(() => {
    return laidBase.map((n) => {
      const p = draftPos[n.id];
      const s = draftSize[n.id];
      return {
        ...n,
        x: p?.x ?? n.x,
        y: p?.y ?? n.y,
        w: s?.w ?? n.w,
        h: s?.h ?? n.h,
      };
    });
  }, [laidBase, draftPos, draftSize]);
  const byId = useMemo(() => new Map(laid.map((n) => [n.id, n])), [laid]);
  const selected = byId.get(selectedId) || laid[0];
  const multiSelected = selectedIds.length >= 2;
  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    return laid.filter((n) => n.text.toLowerCase().includes(q)).map((n) => n.id);
  }, [findQuery, laid]);

  const focusFindMatch = useCallback(
    (id: string) => {
      selectOnly(id);
      const node = byId.get(id) || laid.find((n) => n.id === id);
      const el = containerRef.current;
      if (!node || !el) return;
      const rect = el.getBoundingClientRect();
      setTransform((t) => ({
        ...t,
        x: rect.width / 2 - (node.x + node.w / 2) * t.k,
        y: rect.height / 2 - (node.y + node.h / 2) * t.k,
      }));
    },
    [byId, laid, selectOnly],
  );

  useEffect(() => {
    if (skipNextContentSync.current) {
      skipNextContentSync.current = false;
      return;
    }
    const parsed = parseMindMap(content);
    if (parsed) {
      setDoc(parsed);
      selectOnly(parsed.root.id);
      setEditingId(null);
      setHistory({ past: [], future: [] });
      setDraftPos({});
      setDraftSize({});
      setGuides([]);
      setMarquee(null);
    }
  }, [filePath, content, selectOnly]);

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
    (next: MindMapDoc | null, selectIds?: string | string[]) => {
      if (!next) return;
      setHistory((h) => ({ past: [...h.past.slice(-80), doc], future: [] }));
      setDoc(next);
      if (selectIds != null) {
        const ids = Array.isArray(selectIds) ? selectIds : [selectIds];
        if (ids.length) {
          setSelectedIds(ids);
          setSelectedId(ids[ids.length - 1]);
        }
      }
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
    (node: LaidMindNode, clientX?: number, clientY?: number, seedText?: string) => {
      selectOnly(node.id);
      setEditingId(node.id);
      setCtxMenu(null);
      const seeded = seedText != null;
      const text = seeded ? seedText : node.text;
      setEditText(text);
      let caret = text.length;
      if (!seeded && clientX != null && clientY != null && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const localX = (clientX - rect.left - transform.x) / transform.k - node.x;
        const localY = (clientY - rect.top - transform.y) / transform.k - node.y;
        caret = caretIndexAtLocalPoint(node.text, node.bold, node.w, node.h, localX, localY);
      }
      window.setTimeout(() => {
        const ta = editRef.current;
        if (!ta) return;
        ta.focus();
        const c = Math.max(0, Math.min(text.length, caret));
        ta.setSelectionRange(c, c);
      }, 0);
    },
    [selectOnly, transform.k, transform.x, transform.y],
  );

  const finishEdit = useCallback(() => {
    if (!editingId) return;
    let text = editText.replace(/\r\n/g, '\n');
    if (!text.trim()) text = 'Idea';
    const frozen = snapshotExactLayout(doc, laid, { id: editingId, text });
    setEditingId(null);
    commit(frozen, editingId);
  }, [commit, doc, editText, editingId, laid]);

  const onAddChild = useCallback(() => {
    const res = addChildSmart(doc, selectedId);
    if (!res) return;
    commit(res.doc, res.nodeId);
    window.setTimeout(() => {
      const node = layoutMindMap(res.doc.root).find((n) => n.id === res.nodeId);
      if (node) startEdit(node);
    }, 0);
  }, [commit, doc, selectedId, startEdit]);

  const onAddSibling = useCallback(() => {
    const res = addSiblingSmart(doc, selectedId);
    if (!res) return;
    commit(res.doc, res.nodeId);
    window.setTimeout(() => {
      const node = layoutMindMap(res.doc.root).find((n) => n.id === res.nodeId);
      if (node) startEdit(node);
    }, 0);
  }, [commit, doc, selectedId, startEdit]);

  const onInsertBefore = useCallback(
    (nodeId = selectedId) => {
      const res = insertBeforeSmart(doc, nodeId);
      if (!res) return;
      setCtxMenu(null);
      commit(res.doc, res.nodeId);
      window.setTimeout(() => {
        const node = layoutMindMap(res.doc.root).find((n) => n.id === res.nodeId);
        if (node) startEdit(node);
      }, 0);
    },
    [commit, doc, selectedId, startEdit],
  );

  const onInsertAfter = useCallback(
    (nodeId = selectedId) => {
      const res = insertAfterSmart(doc, nodeId);
      if (!res) return;
      setCtxMenu(null);
      commit(res.doc, res.nodeId);
      window.setTimeout(() => {
        const node = layoutMindMap(res.doc.root).find((n) => n.id === res.nodeId);
        if (node) startEdit(node);
      }, 0);
    },
    [commit, doc, selectedId, startEdit],
  );

  const onSmartBeautify = useCallback(() => {
    commit(smartBeautifyLayout(doc), selectedIds);
  }, [commit, doc, selectedIds]);

  const applyAlign = useCallback(
    (mode: AlignMode) => {
      const boxes = laid.filter((n) => selectedSet.has(n.id)).map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h }));
      if (boxes.length < 2) return;
      const positions = alignBoxes(boxes, mode);
      const laidNow = laid.map((n) => {
        const p = positions[n.id];
        return p ? { ...n, x: p.x, y: p.y } : n;
      });
      commit(snapshotExactLayout(doc, laidNow), selectedIds);
    },
    [commit, doc, laid, selectedIds, selectedSet],
  );

  const onCopy = useCallback(() => {
    const nodes = cloneSelectionSubtrees(doc.root, selectedIds);
    if (!nodes.length) return;
    clipboardRef.current = { nodes, mode: 'copy' };
  }, [doc.root, selectedIds]);

  const onCut = useCallback(() => {
    const nodes = cloneSelectionSubtrees(doc.root, selectedIds);
    if (!nodes.length) return;
    const res = cutNodesPromoteChildren(doc, selectedIds);
    if (!res) return;
    clipboardRef.current = { nodes: res.cut.length ? res.cut : nodes, mode: 'cut' };
    let next = snapshotExactLayout(res.doc, layoutMindMap(res.doc.root));
    const parentIds = new Set<string>();
    for (const id of selectedIds) {
      const p = laid.find((n) => n.id === id)?.parentId;
      if (p) parentIds.add(p);
    }
    for (const pid of parentIds) next = reflowBranchAndAncestors(next, pid);
    commit(next, next.root.id);
  }, [commit, doc, laid, selectedIds]);

  const onPaste = useCallback(() => {
    const clip = clipboardRef.current;
    if (!clip?.nodes.length) return;
    // Replace from the selected node position (Excel-like overwrite at caret/selection).
    const res = pasteNodesReplace(doc, selectedId, clip.nodes);
    if (!res) return;
    let next = snapshotExactLayout(res.doc, layoutMindMap(res.doc.root));
    next = reflowBranchAndAncestors(next, res.parentId);
    commit(next, res.nodeIds);
  }, [commit, doc, selectedId]);

  const onDelete = useCallback(() => {
    const next = deleteNodesSmart(doc, selectedIds);
    if (next) commit(next, next.root.id);
  }, [commit, doc, selectedIds]);

  const handleNodeClick = useCallback(
    (e: React.MouseEvent, nodeId: string) => {
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey) {
        setSelectedIds((prev) => {
          const set = new Set(prev);
          if (set.has(nodeId)) set.delete(nodeId);
          else set.add(nodeId);
          if (!set.size) set.add(nodeId);
          const next = [...set];
          setSelectedId(nodeId);
          return next;
        });
        return;
      }
      if (e.shiftKey) {
        const range = nodesInRange(laid, selectedId, nodeId);
        setSelectedIds(range.length ? range : [nodeId]);
        setSelectedId(nodeId);
        return;
      }
      selectOnly(nodeId);
    },
    [laid, selectOnly, selectedId],
  );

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
      if (e.key === 'Escape' && ctxMenu) {
        e.preventDefault();
        setCtxMenu(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        e.stopPropagation();
        setFindOpen(true);
        window.setTimeout(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        }, 0);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        if (inField) return;
        e.preventDefault();
        e.stopPropagation();
        const ids = laid.map((n) => n.id);
        setSelectedIds(ids);
        setSelectedId(selectedId && ids.includes(selectedId) ? selectedId : ids[0]);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (inField) return;
        e.preventDefault();
        onCopy();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
        if (inField) return;
        e.preventDefault();
        onCut();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (inField) return;
        e.preventDefault();
        onPaste();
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
      if (e.key === 'F2') {
        e.preventDefault();
        if (selected) startEdit(selected);
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (selected) startEdit(selected);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onDelete();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const nextId = nearestNodeInDirection(laid, selectedId, e.key as NavDir);
        if (!nextId) return;
        if (e.shiftKey) {
          const range = nodesInRange(laid, selectedId, nextId);
          setSelectedIds(range);
          setSelectedId(nextId);
        } else {
          selectOnly(nextId);
        }
        return;
      }
      // Type-to-edit: printable key starts editing the selected node immediately.
      if (
        selected &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.length === 1 &&
        !e.isComposing
      ) {
        e.preventDefault();
        startEdit(selected, undefined, undefined, e.key);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [commit, ctxMenu, doc, editingId, laid, onAddChild, onAddSibling, onCopy, onCut, onDelete, onPaste, redo, selectOnly, selected, selectedId, selectedIds, startEdit, undo]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Shift + scroll pans horizontally (trackpads may already send deltaX).
      if (e.shiftKey && !(e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        const dx = e.deltaX !== 0 ? e.deltaX : e.deltaY;
        setTransform((t) => ({ ...t, x: t.x - dx }));
        return;
      }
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

  const clientToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const el = containerRef.current;
      if (!el) return { x: 0, y: 0 };
      const rect = el.getBoundingClientRect();
      return {
        x: (clientX - rect.left - transform.x) / transform.k,
        y: (clientY - rect.top - transform.y) / transform.k,
      };
    },
    [transform],
  );

  const endDrag = useCallback(() => {
    const d = dragRef.current;
    dragRef.current = null;
    setGuides([]);
    setDistGuides([]);
    setMarquee(null);
    if (!d) return;

    if (d.kind === 'pan') return;

    if (d.kind === 'marquee') {
      if (!d.moved) {
        selectOnly(doc.root.id);
        return;
      }
      const ids = nodesInRect(laid, d.x0, d.y0, d.x1, d.y1);
      if (!ids.length) {
        selectOnly(doc.root.id);
        return;
      }
      setSelectedIds(ids);
      setSelectedId(ids[ids.length - 1]);
      return;
    }

    if (d.kind === 'node') {
      const drafts = draftPosRef.current;
      setDraftPos({});
      if (!d.moved) return;
      const positions: Record<string, { x: number; y: number }> = {};
      for (const id of d.ids) {
        const p = drafts[id];
        if (p) positions[id] = p;
      }
      if (!Object.keys(positions).length) return;
      // Freeze entire map so later text edits never reflow neighbors.
      const laidNow = laid.map((n) => {
        const p = positions[n.id];
        return p ? { ...n, x: p.x, y: p.y } : n;
      });
      commit(snapshotExactLayout(doc, laidNow), d.ids);
      return;
    }

    if (d.kind === 'resize') {
      const size = draftSizeRef.current[d.id];
      setDraftSize({});
      if (!d.moved || !size) return;
      const laidNow = laid.map((n) =>
        n.id === d.id ? { ...n, w: size.w, h: size.h, x: d.ox, y: d.oy, autoSize: false } : n,
      );
      let next = snapshotExactLayout(doc, laidNow);
      next = updateNode(next, d.id, { w: size.w, h: size.h, autoSize: false, x: d.ox, y: d.oy }) || next;
      commit(next, d.id);
    }
  }, [commit, doc, laid, selectOnly]);

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (d.kind === 'pan') {
        const dx = e.clientX - d.sx;
        const dy = e.clientY - d.sy;
        if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
        setTransform((t) => ({ ...t, x: d.ox + dx, y: d.oy + dy }));
        return;
      }
      if (d.kind === 'marquee') {
        const world = clientToWorld(e.clientX, e.clientY);
        if (Math.abs(world.x - d.x0) + Math.abs(world.y - d.y0) > 2 / transform.k) d.moved = true;
        d.x1 = world.x;
        d.y1 = world.y;
        setMarquee({ x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 });
        return;
      }
      if (d.kind === 'node') {
        const world = clientToWorld(e.clientX, e.clientY);
        const start = clientToWorld(d.sx, d.sy);
        const dx = world.x - start.x;
        const dy = world.y - start.y;
        if (Math.abs(dx) + Math.abs(dy) > 2 / transform.k) {
          d.moved = true;
          nodeMovedRef.current = true;
        }
        const origin = d.origins[d.primaryId];
        const rawX = origin.x + dx;
        const rawY = origin.y + dy;
        const othersFull = laid.filter((n) => !d.ids.includes(n.id));
        const others = othersFull.map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h }));
        const snapped = snapNodePosition(rawX, rawY, d.w, d.h, others, 8 / transform.k);
        const odx = snapped.x - origin.x;
        const ody = snapped.y - origin.y;
        const next: Record<string, { x: number; y: number }> = {};
        for (const id of d.ids) {
          const o = d.origins[id];
          next[id] = { x: o.x + odx, y: o.y + ody };
        }
        setDraftPos(next);
        setGuides(snapped.guides);
        setDistGuides(distanceGuidesAround({ id: d.primaryId, x: snapped.x, y: snapped.y, w: d.w, h: d.h }, others));
        return;
      }
      if (d.kind === 'resize') {
        const world = clientToWorld(e.clientX, e.clientY);
        const start = clientToWorld(d.sx, d.sy);
        const dw = world.x - start.x;
        const dh = world.y - start.y;
        if (Math.abs(dw) + Math.abs(dh) > 2 / transform.k) d.moved = true;
        const rawW = Math.max(72, d.ow + dw);
        const rawH = Math.max(36, d.oh + dh);
        const others = laid
          .filter((n) => n.id !== d.id)
          .map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h }));
        const snapped = snapNodeSize(d.ox, d.oy, rawW, rawH, others, 8 / transform.k);
        setDraftSize({ [d.id]: { w: snapped.w, h: snapped.h } });
        setGuides(snapped.guides);
        setDistGuides(
          distanceGuidesAround({ id: d.id, x: d.ox, y: d.oy, w: snapped.w, h: snapped.h }, others),
        );
      }
    },
    [clientToWorld, laid, transform.k],
  );

  const buildExportModel = useCallback(() => {
    const bg = readThemeBg();
    const nodes = laid.map((n) => ({
      id: n.id,
      x: n.x,
      y: n.y,
      w: n.w,
      h: n.h,
      name: n.text,
      subtitle: '',
      color: n.color,
      fill: n.color,
      textColor: n.textColor,
      preserveLineBreaks: true,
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
    return { bg, nodes, edges };
  }, [byId, filePath, laid]);

  const exportMap = async () => {
    const api = window.electronAPI;
    if (!api?.exportDiagramDialog || !api.exportDiagramWrite) return;
    const choice = await api.exportDiagramDialog();
    if (!choice.success || !choice.path || !choice.format) return;
    const { bg, nodes, edges } = buildExportModel();
    const { svg, width, height } = buildDiagramExportSvg(
      { nodes, edges, regions: [], crossLinks: [] },
      { background: bg },
    );
    if (choice.format === 'png') {
      const png = await svgToPngBytes(svg, width, height, 2);
      await api.exportDiagramWrite(choice.path, { format: 'png', content: Array.from(png) });
    } else if (choice.format === 'html') {
      await api.exportDiagramWrite(choice.path, {
        format: 'html',
        content: wrapSvgAsHtml(svg, doc.title, { background: bg }),
      });
    } else {
      await api.exportDiagramWrite(choice.path, { format: 'svg', content: svg });
    }
  };

  /** Copy full map as SVG vector to system clipboard (editable in Excel / Word). */
  const copyMapToClipboard = useCallback(async () => {
    const api = window.electronAPI;
    if (!api?.clipboardWriteSvg) return;
    const { bg, nodes, edges } = buildExportModel();
    const { svg } = buildDiagramExportSvg(
      { nodes, edges, regions: [], crossLinks: [] },
      { background: bg },
    );
    const payload = buildSvgClipboardPayload(svg);
    const res = await api.clipboardWriteSvg(payload);
    if (res?.success && res.editableVector !== false) {
      setCopyToast({
        ok: true,
        message: 'Copied SVG vector ? paste into Excel to edit shapes',
      });
    } else if (res?.success) {
      setCopyToast({
        ok: true,
        message: 'Copied SVG ? paste into Excel (Insert or Ctrl+V)',
      });
    } else {
      setCopyToast({ ok: false, message: res?.error || 'Copy failed' });
    }
    window.setTimeout(() => setCopyToast(null), 2600);
  }, [buildExportModel]);

  const toolbarStyle: React.CSSProperties | undefined = selected
    ? {
        left: Math.max(8, selected.x * transform.k + transform.x + selected.w * transform.k * 0.5 - 180),
        top: Math.max(8, selected.y * transform.k + transform.y - 52),
      }
    : undefined;

  const dragKind = dragRef.current?.kind;
  const dragCursor =
    dragKind === 'pan'
      ? 'grabbing'
      : dragKind === 'resize'
        ? 'nwse-resize'
        : dragKind === 'node'
          ? 'grabbing'
          : dragKind === 'marquee'
            ? 'crosshair'
            : 'grab';

  return (
    <div className="flex-1 flex flex-col overflow-hidden min-w-0 relative" style={{ background: 'var(--cm-bg)', color: 'var(--cm-text)' }}>
      <div
        className="px-3 py-2 flex items-center justify-between shrink-0 gap-2"
        style={{ borderBottom: '1px solid var(--cm-border)', background: 'var(--cm-panel)' }}
      >
        <div className="min-w-0">
          <h2 className="text-sm font-semibold truncate" style={{ color: 'var(--cm-text)' }}>
            {doc.title || 'Mind map'}
          </h2>
        </div>
        <div className="flex items-center gap-0.5 shrink-0 flex-wrap justify-end">
          {multiSelected && (
            <>
              <IconBtn title="Align left" onClick={() => applyAlign('left')}>
                <AlignStartVertical size={14} />
              </IconBtn>
              <IconBtn title="Align center X" onClick={() => applyAlign('centerX')}>
                <AlignCenterVertical size={14} />
              </IconBtn>
              <IconBtn title="Align right" onClick={() => applyAlign('right')}>
                <AlignEndVertical size={14} />
              </IconBtn>
              <IconBtn title="Align top" onClick={() => applyAlign('top')}>
                <AlignStartHorizontal size={14} />
              </IconBtn>
              <IconBtn title="Align middle Y" onClick={() => applyAlign('centerY')}>
                <AlignCenterHorizontal size={14} />
              </IconBtn>
              <IconBtn title="Align bottom" onClick={() => applyAlign('bottom')}>
                <AlignEndHorizontal size={14} />
              </IconBtn>
              <IconBtn title="Distribute horizontally" onClick={() => applyAlign('distributeX')}>
                <UnfoldHorizontal size={14} />
              </IconBtn>
              <IconBtn title="Distribute vertically" onClick={() => applyAlign('distributeY')}>
                <UnfoldVertical size={14} />
              </IconBtn>
              <span className="w-px h-4 mx-1" style={{ background: 'var(--cm-border)' }} />
            </>
          )}
          <IconBtn title="Smart beautify layout" onClick={onSmartBeautify}>
            <Sparkles size={14} />
          </IconBtn>
          <IconBtn title="Undo" onClick={undo}>
            <Undo2 size={14} />
          </IconBtn>
          <IconBtn title="Redo" onClick={redo}>
            <Redo2 size={14} />
          </IconBtn>
          <IconBtn title="Add child (Tab)" onClick={onAddChild}>
            <Plus size={14} />
          </IconBtn>
          <IconBtn title="Copy map as SVG (paste into Excel)" onClick={() => void copyMapToClipboard()}>
            <Copy size={14} />
          </IconBtn>
          <IconBtn title="Export" onClick={() => void exportMap()}>
            <Download size={14} />
          </IconBtn>
        </div>
      </div>

      <div
        ref={containerRef}
        className="flex-1 overflow-hidden relative touch-none"
        style={{ cursor: dragCursor }}
        onPointerDown={(e) => {
          setCtxMenu(null);
          if ((e.target as Element).closest?.('[data-mind-node],[data-mind-toolbar],[data-mind-plus],[data-mind-resize],[data-mind-ctx]')) return;
          // Empty drag = pan map; Alt / middle-button drag = marquee multi-select.
          const marqueeSelect = e.button === 1 || e.altKey;
          if (marqueeSelect) {
            const w = clientToWorld(e.clientX, e.clientY);
            dragRef.current = { kind: 'marquee', moved: false, x0: w.x, y0: w.y, x1: w.x, y1: w.y };
            setMarquee({ x0: w.x, y0: w.y, x1: w.x, y1: w.y });
          } else {
            dragRef.current = { kind: 'pan', moved: false, sx: e.clientX, sy: e.clientY, ox: transform.x, oy: transform.y };
          }
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {selected && !editingId && !multiSelected && (
          <div
            data-mind-toolbar="1"
            className="absolute z-20 flex items-center gap-1 px-2 py-1 rounded-lg shadow-lg"
            style={{ ...toolbarStyle, background: 'color-mix(in srgb, var(--cm-panel) 92%, #000)', color: 'var(--cm-text)', border: '1px solid var(--cm-border)' }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {MIND_COLORS.map((c) => (
              <button
                key={c.bg}
                type="button"
                title={c.label}
                className="w-4 h-4 rounded-full border"
                style={{ background: c.bg, borderColor: 'var(--cm-border)' }}
                onClick={() => {
                  let next = doc;
                  for (const id of selectedIds) {
                    const patched = updateNode(next, id, { color: c.bg, textColor: c.fg });
                    if (patched) next = patched;
                  }
                  commit(next, selectedIds);
                }}
              />
            ))}
            <button
              type="button"
              className="px-1.5 py-0.5 rounded text-xs"
              style={{ background: selected.bold ? 'var(--cm-accent)' : 'transparent', color: selected.bold ? '#fff' : 'var(--cm-text)' }}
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

        <svg
          className="w-full h-full select-none"
          style={{
            background: 'radial-gradient(ellipse at center, var(--cm-diagram-bg0) 0%, var(--cm-diagram-bg1) 100%)',
          }}
        >
          <g transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}>
            {guides.map((g, i) =>
              g.orient === 'v' ? (
                <line
                  key={`gv-${i}`}
                  x1={g.pos}
                  y1={-4000}
                  x2={g.pos}
                  y2={8000}
                  stroke="var(--cm-accent)"
                  strokeWidth={1 / transform.k}
                  strokeDasharray={`${4 / transform.k} ${4 / transform.k}`}
                  opacity={0.85}
                />
              ) : (
                <line
                  key={`gh-${i}`}
                  x1={-4000}
                  y1={g.pos}
                  x2={8000}
                  y2={g.pos}
                  stroke="var(--cm-accent)"
                  strokeWidth={1 / transform.k}
                  strokeDasharray={`${4 / transform.k} ${4 / transform.k}`}
                  opacity={0.85}
                />
              ),
            )}

            {distGuides.map((g, i) => (
              <g key={`dg-${i}`} opacity={0.95}>
                <line
                  x1={g.x1}
                  y1={g.y1}
                  x2={g.x2}
                  y2={g.y2}
                  stroke="var(--cm-accent)"
                  strokeWidth={1.25 / transform.k}
                />
                <circle cx={g.x1} cy={g.y1} r={2.5 / transform.k} fill="var(--cm-accent)" />
                <circle cx={g.x2} cy={g.y2} r={2.5 / transform.k} fill="var(--cm-accent)" />
                <rect
                  x={g.lx - (g.label.length * 3.2) / transform.k}
                  y={g.ly - 8 / transform.k}
                  width={(g.label.length * 6.4 + 8) / transform.k}
                  height={14 / transform.k}
                  rx={3 / transform.k}
                  fill="var(--cm-accent)"
                />
                <text
                  x={g.lx}
                  y={g.ly + 1 / transform.k}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#fff"
                  fontSize={10 / transform.k}
                  fontFamily="Noto Sans, Segoe UI, sans-serif"
                  style={{ pointerEvents: 'none' }}
                >
                  {g.label}
                </text>
              </g>
            ))}

            {marquee && (
              <rect
                x={Math.min(marquee.x0, marquee.x1)}
                y={Math.min(marquee.y0, marquee.y1)}
                width={Math.abs(marquee.x1 - marquee.x0)}
                height={Math.abs(marquee.y1 - marquee.y0)}
                fill="var(--cm-accent)"
                fillOpacity={0.12}
                stroke="var(--cm-accent)"
                strokeWidth={1 / transform.k}
                strokeDasharray={`${4 / transform.k} ${3 / transform.k}`}
              />
            )}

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
                    stroke="var(--cm-border)"
                    strokeWidth={2}
                  />
                );
              })}

            {laid.map((n) => {
              const isSel = selectedSet.has(n.id);
              const isPrimary = n.id === selectedId;
              return (
                <g
                  key={n.id}
                  data-mind-node="1"
                  transform={`translate(${n.x},${n.y})`}
                  style={{ cursor: 'grab' }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (editingId === n.id) return;
                    if (e.button !== 0) return;
                    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                    nodeMovedRef.current = false;
                    const ids = selectedSet.has(n.id) ? selectedIds : [n.id];
                    if (!selectedSet.has(n.id)) selectOnly(n.id);
                    else setSelectedId(n.id);
                    const origins: Record<string, { x: number; y: number }> = {};
                    for (const id of ids) {
                      const node = byId.get(id);
                      if (node) origins[id] = { x: node.x, y: node.y };
                    }
                    dragRef.current = {
                      kind: 'node',
                      primaryId: n.id,
                      ids,
                      origins,
                      moved: false,
                      sx: e.clientX,
                      sy: e.clientY,
                      w: n.w,
                      h: n.h,
                    };
                    (containerRef.current as HTMLElement | null)?.setPointerCapture?.(e.pointerId);
                  }}
                  onClick={(e) => handleNodeClick(e, n.id)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    startEdit(n, e.clientX, e.clientY);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    selectOnly(n.id);
                    setCtxMenu({ x: e.clientX, y: e.clientY, nodeId: n.id });
                  }}
                >
                  <rect
                    width={n.w}
                    height={n.h}
                    rx={10}
                    fill={n.color}
                    stroke={isSel ? 'var(--cm-accent)' : 'var(--cm-border)'}
                    strokeWidth={isPrimary ? 2.5 : isSel ? 2 : 1}
                    filter={isPrimary ? 'url(#mmShadow)' : undefined}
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
                      fontFamily="Noto Sans, Segoe UI, sans-serif"
                      style={{ pointerEvents: 'none', userSelect: 'none' }}
                    >
                      {n.text.split(/\n/).map((line, i, arr) => (
                        <tspan key={i} x={n.w / 2} dy={i === 0 ? `${-((arr.length - 1) * 8)}` : 16}>
                          {line || ' '}
                        </tspan>
                      ))}
                    </text>
                  )}
                  {isPrimary && (
                    <>
                      <g
                        data-mind-plus="1"
                        transform={`translate(${n.w + 14}, ${n.h / 2})`}
                        style={{ cursor: 'pointer' }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddChild();
                        }}
                      >
                        <circle r={10} fill="var(--cm-accent)" />
                        <path d="M-4 0 H4 M0 -4 V4" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
                      </g>
                      <g
                        data-mind-plus="1"
                        transform={`translate(-14, ${n.h / 2})`}
                        style={{ cursor: 'pointer' }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddSibling();
                        }}
                      >
                        <circle r={10} fill="#6366f1" />
                        <path d="M-4 0 H4 M0 -4 V4" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
                      </g>
                      <rect
                        data-mind-resize="1"
                        x={n.w - 8}
                        y={n.h - 8}
                        width={10}
                        height={10}
                        rx={2}
                        fill="var(--cm-accent)"
                        stroke="#fff"
                        strokeWidth={1}
                        style={{ cursor: 'nwse-resize' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          selectOnly(n.id);
                          dragRef.current = {
                            kind: 'resize',
                            id: n.id,
                            moved: false,
                            sx: e.clientX,
                            sy: e.clientY,
                            ow: n.w,
                            oh: n.h,
                            ox: n.x,
                            oy: n.y,
                          };
                          (containerRef.current as HTMLElement | null)?.setPointerCapture?.(e.pointerId);
                        }}
                      />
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

        {findOpen && (
          <div
            className="absolute top-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2 py-1 rounded-lg shadow-lg"
            style={{ background: 'var(--cm-panel)', border: '1px solid var(--cm-border)', color: 'var(--cm-text)' }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <input
              ref={findInputRef}
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setFindIndex(0);
                const q = e.target.value.trim().toLowerCase();
                if (!q) return;
                const hit = laid.find((n) => n.text.toLowerCase().includes(q));
                if (hit) focusFindMatch(hit.id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setFindOpen(false);
                  return;
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (!findMatches.length) return;
                  const next = e.shiftKey
                    ? (findIndex - 1 + findMatches.length) % findMatches.length
                    : (findIndex + 1) % findMatches.length;
                  setFindIndex(next);
                  focusFindMatch(findMatches[next]);
                }
              }}
              placeholder="Find in nodes"
              className="px-2 py-1 text-xs rounded border-0 outline-none min-w-[160px]"
              style={{ background: 'var(--cm-panel-2)', color: 'var(--cm-text)' }}
            />
            <span className="text-[10px] px-1" style={{ color: 'var(--cm-muted)' }}>
              {findQuery.trim() ? `${findMatches.length ? findIndex + 1 : 0}/${findMatches.length}` : ''}
            </span>
            <button
              type="button"
              className="px-1.5 py-0.5 text-[10px] rounded"
              style={{ background: 'var(--cm-panel-2)' }}
              onClick={() => setFindOpen(false)}
            >
              Esc
            </button>
          </div>
        )}

        {editingId && selected && (() => {
          const live = measureText(editText, selected.bold);
          const boxW = selected.autoSize === false ? selected.w : live.w;
          const boxH = selected.autoSize === false ? selected.h : live.h;
          return (
          <textarea
            ref={editRef}
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            onBlur={finishEdit}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setEditingId(null);
                return;
              }
              // Enter finishes edit; Shift+Enter inserts a newline.
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                finishEdit();
              }
            }}
            className="absolute z-30 rounded-lg border-2 px-2 py-1 text-[13px] shadow-lg"
            style={{
              left: selected.x * transform.k + transform.x,
              top: selected.y * transform.k + transform.y,
              width: Math.max(72, boxW * transform.k),
              height: Math.max(36, boxH * transform.k),
              background: selected.color,
              color: selected.textColor,
              fontWeight: selected.bold ? 700 : 500,
              borderColor: 'var(--cm-accent)',
              resize: 'none',
              whiteSpace: 'pre-wrap',
              lineHeight: '18px',
              fontFamily: 'Noto Sans, Segoe UI, sans-serif',
            }}
          />
          );
        })()}
      </div>

      {helpOpen && (
        <div
          className="absolute bottom-3 right-3 z-20 w-64 rounded-lg shadow-xl p-3 text-[11px]"
          style={{
            background: 'var(--cm-panel)',
            color: 'var(--cm-text)',
            border: '1px solid var(--cm-border)',
          }}
        >
          <p className="font-semibold mb-2">Welcome. Try the basics</p>
          <ul className="space-y-1" style={{ color: 'var(--cm-muted)' }}>
            <li>Drag empty area to pan</li>
            <li>
              <kbd className="px-1 rounded" style={{ background: 'var(--cm-panel-2)' }}>
                Alt
              </kbd>
              +drag to marquee-select
            </li>
            <li>
              <kbd className="px-1 rounded" style={{ background: 'var(--cm-panel-2)' }}>
                Shift
              </kbd>
              +scroll for horizontal pan
            </li>
            <li>Double-click text (or type) to edit ? Enter done, Shift+Enter newline</li>
            <li>Right-click a node to insert before / after</li>
            <li>
              <kbd className="px-1 rounded" style={{ background: 'var(--cm-panel-2)' }}>
                Ctrl
              </kbd>
              +Click toggle ?{' '}
              <kbd className="px-1 rounded" style={{ background: 'var(--cm-panel-2)' }}>
                Shift
              </kbd>
              +Click range
            </li>
          </ul>
          <button
            type="button"
            className="mt-2 w-full py-1 rounded text-[11px]"
            style={{ background: 'var(--cm-accent)', color: '#fff' }}
            onClick={() => setHelpOpen(false)}
          >
            Done
          </button>
        </div>
      )}

      {copyToast && (
        <div
          className="fixed top-14 right-4 z-50 flex items-center gap-2 px-3 py-2 rounded-lg shadow-xl text-xs max-w-xs"
          style={{
            background: 'var(--cm-panel)',
            color: 'var(--cm-text)',
            border: `1px solid ${copyToast.ok ? '#22c55e' : '#ef4444'}`,
          }}
        >
          {copyToast.ok ? (
            <CheckCircle2 size={18} style={{ color: '#22c55e', flexShrink: 0 }} />
          ) : (
            <span style={{ color: '#ef4444', flexShrink: 0 }}>?</span>
          )}
          <span>{copyToast.message}</span>
        </div>
      )}

      {ctxMenu && (
        <div
          data-mind-ctx="1"
          className="fixed z-50 min-w-[180px] rounded-lg shadow-xl py-1 text-xs"
          style={{
            left: ctxMenu.x,
            top: ctxMenu.y,
            background: 'var(--cm-panel)',
            color: 'var(--cm-text)',
            border: '1px solid var(--cm-border)',
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="w-full text-left px-3 py-1.5 hover:opacity-90"
            style={{ background: 'transparent' }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = 'var(--cm-panel-2)';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
            }}
            onClick={() => onInsertBefore(ctxMenu.nodeId)}
          >
            Insert before (between parent)
          </button>
          <button
            type="button"
            className="w-full text-left px-3 py-1.5 hover:opacity-90"
            style={{ background: 'transparent' }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = 'var(--cm-panel-2)';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
            }}
            onClick={() => onInsertAfter(ctxMenu.nodeId)}
          >
            Insert after (sibling below)
          </button>
        </div>
      )}
    </div>
  );
};

function IconBtn({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className="p-1.5 rounded"
      title={title}
      onClick={onClick}
      style={{ color: 'var(--cm-muted)' }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLButtonElement).style.background = 'var(--cm-panel-2)';
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
      }}
    >
      {children}
    </button>
  );
}

export default MindMapCanvas;
