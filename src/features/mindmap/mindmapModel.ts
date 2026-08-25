/** MindMup-style mind map document (CodeMap offline). */

export type MindNode = {
  id: string;
  text: string;
  color: string;
  textColor: string;
  bold?: boolean;
  /** World X; omit = auto tree layout. */
  x?: number;
  /** World Y; omit = auto tree layout. */
  y?: number;
  /** Manual width when autoSize === false. */
  w?: number;
  /** Manual height when autoSize === false. */
  h?: number;
  /** Default true: box size follows text. False after manual resize. */
  autoSize?: boolean;
  children: MindNode[];
};

export type MindMapDoc = {
  version: 1;
  kind: 'codemap-mindmap';
  title: string;
  root: MindNode;
};

export type LaidMindNode = MindNode & {
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  parentId: string | null;
};

export const MIND_COLORS = [
  { bg: '#1f2937', fg: '#f9fafb', label: 'Dark' },
  { bg: '#2563eb', fg: '#ffffff', label: 'Blue' },
  { bg: '#7c3aed', fg: '#ffffff', label: 'Purple' },
  { bg: '#059669', fg: '#ffffff', label: 'Green' },
  { bg: '#d97706', fg: '#ffffff', label: 'Amber' },
  { bg: '#dc2626', fg: '#ffffff', label: 'Red' },
  { bg: '#f3f4f6', fg: '#111827', label: 'Light' },
  { bg: '#ffffff', fg: '#111827', label: 'White' },
];

const PAD_X = 28;
const PAD_Y = 18;
const LINE_H = 18;
const MIN_W = 72;
const MAX_W = 520;
const MIN_H = 36;

let measureCanvas: HTMLCanvasElement | null = null;

export function newNodeId(): string {
  return `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyMindMap(title = 'Central Idea'): MindMapDoc {
  return {
    version: 1,
    kind: 'codemap-mindmap',
    title,
    root: {
      id: newNodeId(),
      text: title,
      color: '#1f2937',
      textColor: '#f9fafb',
      bold: true,
      autoSize: true,
      children: [],
    },
  };
}

export function serializeMindMap(doc: MindMapDoc): string {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

export function parseMindMap(content: string): MindMapDoc | null {
  try {
    const data = JSON.parse(content);
    if (!data || data.kind !== 'codemap-mindmap' || !data.root?.id) return null;
    return data as MindMapDoc;
  } catch {
    return null;
  }
}

export function isMindMapContent(content: string): boolean {
  return parseMindMap(content) != null;
}

export function findNode(root: MindNode, id: string): MindNode | null {
  if (root.id === id) return root;
  for (const c of root.children) {
    const hit = findNode(c, id);
    if (hit) return hit;
  }
  return null;
}

export function findParent(root: MindNode, id: string): MindNode | null {
  for (const c of root.children) {
    if (c.id === id) return root;
    const hit = findParent(c, id);
    if (hit) return hit;
  }
  return null;
}

export function cloneDoc(doc: MindMapDoc): MindMapDoc {
  return JSON.parse(JSON.stringify(doc)) as MindMapDoc;
}

export function walkNodes(root: MindNode, visit: (n: MindNode, parent: MindNode | null) => void, parent: MindNode | null = null) {
  visit(root, parent);
  for (const c of root.children) walkNodes(c, visit, root);
}

/** Measure text box; prefers canvas metrics so width matches rendered glyphs. */
export function measureText(text: string, bold?: boolean): { w: number; h: number } {
  const lines = String(text || 'Idea').split(/\n/);
  const font = `${bold ? 700 : 500} 13px "Noto Sans", "Segoe UI", sans-serif`;
  let maxW = 0;

  if (typeof document !== 'undefined') {
    if (!measureCanvas) measureCanvas = document.createElement('canvas');
    const ctx = measureCanvas.getContext('2d');
    if (ctx) {
      ctx.font = font;
      for (const line of lines) {
        maxW = Math.max(maxW, ctx.measureText(line || ' ').width);
      }
    }
  }

  if (maxW <= 0) {
    const charW = bold ? 8.2 : 7.4;
    maxW = Math.max(...lines.map((l) => l.length), 1) * charW;
  }

  return {
    w: Math.min(MAX_W, Math.max(MIN_W, Math.ceil(maxW + PAD_X))),
    h: Math.max(MIN_H, lines.length * LINE_H + PAD_Y),
  };
}

export function nodeSize(n: MindNode): { w: number; h: number } {
  const measured = measureText(n.text, n.bold);
  if (n.autoSize === false && n.w != null && n.h != null) {
    return {
      w: Math.max(MIN_W, n.w),
      h: Math.max(MIN_H, n.h),
    };
  }
  return measured;
}

/** Right-growing tree layout; honors saved x/y and manual sizes. */
export function layoutMindMap(root: MindNode, originX = 80, originY = 320): LaidMindNode[] {
  const out: LaidMindNode[] = [];
  const H_GAP = 64;
  const V_GAP = 18;

  const subtreeHeight = (n: MindNode): number => {
    const { h } = nodeSize(n);
    if (!n.children.length) return h;
    const kids = n.children.reduce((sum, c) => sum + subtreeHeight(c), 0) + (n.children.length - 1) * V_GAP;
    return Math.max(h, kids);
  };

  const place = (n: MindNode, depth: number, autoX: number, centerY: number, parentId: string | null) => {
    const { w, h } = nodeSize(n);
    const x = n.x != null && Number.isFinite(n.x) ? n.x : autoX;
    const y = n.y != null && Number.isFinite(n.y) ? n.y : centerY - h / 2;
    out.push({
      ...n,
      x,
      y,
      w,
      h,
      depth,
      parentId,
    });
    if (!n.children.length) return;
    const total = n.children.reduce((sum, c) => sum + subtreeHeight(c), 0) + (n.children.length - 1) * V_GAP;
    let cursor = (n.y != null ? n.y + h / 2 : centerY) - total / 2;
    for (const child of n.children) {
      const ch = subtreeHeight(child);
      const childCenter = cursor + ch / 2;
      place(child, depth + 1, x + w + H_GAP, childCenter, n.id);
      cursor += ch + V_GAP;
    }
  };

  place(root, 0, originX, originY, null);
  return out;
}

export function addChild(doc: MindMapDoc, parentId: string, text = 'New idea'): { doc: MindMapDoc; nodeId: string } | null {
  const next = cloneDoc(doc);
  const parent = findNode(next.root, parentId);
  if (!parent) return null;
  const node: MindNode = {
    id: newNodeId(),
    text,
    color: '#ffffff',
    textColor: '#111827',
    autoSize: true,
    children: [],
  };
  parent.children.push(node);
  return { doc: next, nodeId: node.id };
}

export function addSibling(doc: MindMapDoc, nodeId: string, text = 'New idea'): { doc: MindMapDoc; nodeId: string } | null {
  if (doc.root.id === nodeId) return addChild(doc, nodeId, text);
  const next = cloneDoc(doc);
  const parent = findParent(next.root, nodeId);
  if (!parent) return null;
  const idx = parent.children.findIndex((c) => c.id === nodeId);
  const node: MindNode = {
    id: newNodeId(),
    text,
    color: '#ffffff',
    textColor: '#111827',
    autoSize: true,
    children: [],
  };
  parent.children.splice(idx + 1, 0, node);
  return { doc: next, nodeId: node.id };
}

export function deleteNode(doc: MindMapDoc, nodeId: string): MindMapDoc | null {
  if (doc.root.id === nodeId) return null;
  const next = cloneDoc(doc);
  const parent = findParent(next.root, nodeId);
  if (!parent) return null;
  parent.children = parent.children.filter((c) => c.id !== nodeId);
  return next;
}

export type MindNodePatch = Partial<
  Pick<MindNode, 'text' | 'color' | 'textColor' | 'bold' | 'x' | 'y' | 'w' | 'h' | 'autoSize'>
>;

export function updateNode(doc: MindMapDoc, nodeId: string, patch: MindNodePatch): MindMapDoc | null {
  const next = cloneDoc(doc);
  const node = findNode(next.root, nodeId);
  if (!node) return null;
  for (const key of Object.keys(patch) as Array<keyof MindNodePatch>) {
    const value = patch[key];
    if (value === undefined) delete (node as MindNode)[key as keyof MindNode];
    else (node as Record<string, unknown>)[key] = value;
  }
  if (nodeId === next.root.id && patch.text != null) next.title = patch.text;
  return next;
}

export type SnapGuide = {
  orient: 'v' | 'h';
  pos: number;
};

/** Figma-style spacing measurement between two edges. */
export type DistanceGuide = {
  orient: 'v' | 'h';
  /** Measurement line endpoints in world coords. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  /** Midpoint for label placement. */
  lx: number;
  ly: number;
};

const SNAP_PX = 8;

type BoxLike = { id?: string; x: number; y: number; w: number; h: number };

function boxEdges(b: BoxLike) {
  return {
    left: b.x,
    right: b.x + b.w,
    top: b.y,
    bottom: b.y + b.h,
    cx: b.x + b.w / 2,
    cy: b.y + b.h / 2,
  };
}

/** Nearest-edge distance guides (Figma-like) around a live box. */
export function distanceGuidesAround(self: BoxLike, others: BoxLike[]): DistanceGuide[] {
  const s = boxEdges(self);
  const out: DistanceGuide[] = [];
  let bestL: { gap: number; o: BoxLike } | null = null;
  let bestR: { gap: number; o: BoxLike } | null = null;
  let bestT: { gap: number; o: BoxLike } | null = null;
  let bestB: { gap: number; o: BoxLike } | null = null;

  for (const o of others) {
    if (o.id && self.id && o.id === self.id) continue;
    const e = boxEdges(o);
    const vOverlap = !(e.bottom < s.top || e.top > s.bottom);
    const hOverlap = !(e.right < s.left || e.left > s.right);

    if (vOverlap && e.right <= s.left + 0.5) {
      const gap = s.left - e.right;
      if (gap >= 0 && (!bestL || gap < bestL.gap)) bestL = { gap, o };
    }
    if (vOverlap && e.left >= s.right - 0.5) {
      const gap = e.left - s.right;
      if (gap >= 0 && (!bestR || gap < bestR.gap)) bestR = { gap, o };
    }
    if (hOverlap && e.bottom <= s.top + 0.5) {
      const gap = s.top - e.bottom;
      if (gap >= 0 && (!bestT || gap < bestT.gap)) bestT = { gap, o };
    }
    if (hOverlap && e.top >= s.bottom - 0.5) {
      const gap = e.top - s.bottom;
      if (gap >= 0 && (!bestB || gap < bestB.gap)) bestB = { gap, o };
    }
  }

  const pushH = (gap: number, fromX: number, toX: number, y: number) => {
    out.push({
      orient: 'h',
      x1: fromX,
      y1: y,
      x2: toX,
      y2: y,
      label: `${Math.round(gap)}`,
      lx: (fromX + toX) / 2,
      ly: y,
    });
  };
  const pushV = (gap: number, x: number, fromY: number, toY: number) => {
    out.push({
      orient: 'v',
      x1: x,
      y1: fromY,
      x2: x,
      y2: toY,
      label: `${Math.round(gap)}`,
      lx: x,
      ly: (fromY + toY) / 2,
    });
  };

  if (bestL) {
    const e = boxEdges(bestL.o);
    const y = Math.max(s.top, e.top) / 2 + Math.min(s.bottom, e.bottom) / 2;
    pushH(bestL.gap, e.right, s.left, y);
  }
  if (bestR) {
    const e = boxEdges(bestR.o);
    const y = Math.max(s.top, e.top) / 2 + Math.min(s.bottom, e.bottom) / 2;
    pushH(bestR.gap, s.right, e.left, y);
  }
  if (bestT) {
    const e = boxEdges(bestT.o);
    const x = Math.max(s.left, e.left) / 2 + Math.min(s.right, e.right) / 2;
    pushV(bestT.gap, x, e.bottom, s.top);
  }
  if (bestB) {
    const e = boxEdges(bestB.o);
    const x = Math.max(s.left, e.left) / 2 + Math.min(s.right, e.right) / 2;
    pushV(bestB.gap, x, s.bottom, e.top);
  }
  return out;
}

/** Snap node box to other nodes' edges/centers (horizontal & vertical guides). */
export function snapNodePosition(
  x: number,
  y: number,
  w: number,
  h: number,
  others: Array<{ x: number; y: number; w: number; h: number }>,
  threshold = SNAP_PX,
): { x: number; y: number; guides: SnapGuide[] } {
  let nx = x;
  let ny = y;
  const guides: SnapGuide[] = [];

  const self = {
    left: x,
    right: x + w,
    cx: x + w / 2,
    top: y,
    bottom: y + h,
    cy: y + h / 2,
  };

  let bestDx = threshold + 1;
  let bestDy = threshold + 1;
  let snapX: number | null = null;
  let snapY: number | null = null;
  let guideV: number | null = null;
  let guideH: number | null = null;

  for (const o of others) {
    const targetsX = [o.x, o.x + o.w / 2, o.x + o.w];
    const selfX = [self.left, self.cx, self.right];
    for (const tx of targetsX) {
      for (let i = 0; i < selfX.length; i++) {
        const dx = Math.abs(selfX[i] - tx);
        if (dx < bestDx) {
          bestDx = dx;
          snapX = x + (tx - selfX[i]);
          guideV = tx;
        }
      }
    }

    const targetsY = [o.y, o.y + o.h / 2, o.y + o.h];
    const selfY = [self.top, self.cy, self.bottom];
    for (const ty of targetsY) {
      for (let i = 0; i < selfY.length; i++) {
        const dy = Math.abs(selfY[i] - ty);
        if (dy < bestDy) {
          bestDy = dy;
          snapY = y + (ty - selfY[i]);
          guideH = ty;
        }
      }
    }
  }

  if (snapX != null && bestDx <= threshold) {
    nx = snapX;
    if (guideV != null) guides.push({ orient: 'v', pos: guideV });
  }
  if (snapY != null && bestDy <= threshold) {
    ny = snapY;
    if (guideH != null) guides.push({ orient: 'h', pos: guideH });
  }

  return { x: nx, y: ny, guides };
}

/** Snap resize (SE) so right/bottom edges align with nearby nodes. */
export function snapNodeSize(
  x: number,
  y: number,
  w: number,
  h: number,
  others: Array<{ x: number; y: number; w: number; h: number }>,
  threshold = SNAP_PX,
): { w: number; h: number; guides: SnapGuide[] } {
  let nw = w;
  let nh = h;
  const guides: SnapGuide[] = [];
  const right = x + w;
  const bottom = y + h;
  let bestDw = threshold + 1;
  let bestDh = threshold + 1;
  let guideV: number | null = null;
  let guideH: number | null = null;

  for (const o of others) {
    for (const tx of [o.x, o.x + o.w / 2, o.x + o.w]) {
      const dw = Math.abs(right - tx);
      if (dw < bestDw && tx - x >= MIN_W) {
        bestDw = dw;
        nw = tx - x;
        guideV = tx;
      }
    }
    for (const ty of [o.y, o.y + o.h / 2, o.y + o.h]) {
      const dh = Math.abs(bottom - ty);
      if (dh < bestDh && ty - y >= MIN_H) {
        bestDh = dh;
        nh = ty - y;
        guideH = ty;
      }
    }
  }

  const outGuides: SnapGuide[] = [];
  if (guideV != null && bestDw <= threshold) {
    nw = Math.max(MIN_W, nw);
    outGuides.push({ orient: 'v', pos: guideV });
  } else {
    nw = w;
  }
  if (guideH != null && bestDh <= threshold) {
    nh = Math.max(MIN_H, nh);
    outGuides.push({ orient: 'h', pos: guideH });
  } else {
    nh = h;
  }
  // Recompute if only one snapped ? keep the snapped values from above when within threshold.
  if (guideV != null && bestDw <= threshold) nw = Math.max(MIN_W, guideV - x);
  if (guideH != null && bestDh <= threshold) nh = Math.max(MIN_H, guideH - y);
  return { w: nw, h: nh, guides: outGuides.length ? outGuides : guides };
}

/** Persist every laid box so later text/size changes cannot reflow the tree. */
export function snapshotExactLayout(
  doc: MindMapDoc,
  laid: Array<{
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    text: string;
    bold?: boolean;
    autoSize?: boolean;
  }>,
  patch?: { id: string; text: string },
): MindMapDoc {
  let next = cloneDoc(doc);
  for (const n of laid) {
    const node = findNode(next.root, n.id);
    if (!node) continue;
    const text = patch?.id === n.id ? patch.text : node.text;
    node.text = text;
    node.x = n.x;
    node.y = n.y;
    if (node.autoSize === false && node.w != null && node.h != null) {
      // Keep manual size; only refresh text/position.
      if (patch?.id !== n.id) {
        node.w = n.w;
        node.h = n.h;
      }
    } else {
      const measured = measureText(text, node.bold);
      node.w = measured.w;
      node.h = measured.h;
      node.autoSize = true;
    }
  }
  if (patch && patch.id === next.root.id) {
    next.title = patch.text.split(/\n/)[0]?.trim() || next.title;
  }
  return next;
}

export type AlignMode =
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'centerX'
  | 'centerY'
  | 'distributeX'
  | 'distributeY';

type Box = { id: string; x: number; y: number; w: number; h: number };

/** Compute new positions for alignment / even spacing of selected boxes. */
export function alignBoxes(boxes: Box[], mode: AlignMode): Record<string, { x: number; y: number }> {
  if (boxes.length < 2) return {};
  const out: Record<string, { x: number; y: number }> = {};
  const minX = Math.min(...boxes.map((b) => b.x));
  const maxR = Math.max(...boxes.map((b) => b.x + b.w));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxB = Math.max(...boxes.map((b) => b.y + b.h));
  const midX = (minX + maxR) / 2;
  const midY = (minY + maxB) / 2;

  if (mode === 'left') {
    for (const b of boxes) out[b.id] = { x: minX, y: b.y };
  } else if (mode === 'right') {
    for (const b of boxes) out[b.id] = { x: maxR - b.w, y: b.y };
  } else if (mode === 'top') {
    for (const b of boxes) out[b.id] = { x: b.x, y: minY };
  } else if (mode === 'bottom') {
    for (const b of boxes) out[b.id] = { x: b.x, y: maxB - b.h };
  } else if (mode === 'centerX') {
    for (const b of boxes) out[b.id] = { x: midX - b.w / 2, y: b.y };
  } else if (mode === 'centerY') {
    for (const b of boxes) out[b.id] = { x: b.x, y: midY - b.h / 2 };
  } else if (mode === 'distributeX') {
    const sorted = [...boxes].sort((a, b) => a.x - b.x);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const span = last.x + last.w - first.x;
    const totalW = sorted.reduce((s, b) => s + b.w, 0);
    const gap = (span - totalW) / (sorted.length - 1);
    let cursor = first.x;
    for (const b of sorted) {
      out[b.id] = { x: cursor, y: b.y };
      cursor += b.w + gap;
    }
  } else if (mode === 'distributeY') {
    const sorted = [...boxes].sort((a, b) => a.y - b.y);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const span = last.y + last.h - first.y;
    const totalH = sorted.reduce((s, b) => s + b.h, 0);
    const gap = (span - totalH) / (sorted.length - 1);
    let cursor = first.y;
    for (const b of sorted) {
      out[b.id] = { x: b.x, y: cursor };
      cursor += b.h + gap;
    }
  }
  return out;
}

/** Apply absolute positions; freezes any still-auto nodes at current laid coords. */
export function applyPositions(
  doc: MindMapDoc,
  positions: Record<string, { x: number; y: number }>,
): MindMapDoc {
  let next = doc;
  const laid = layoutMindMap(doc.root);
  for (const n of laid) {
    const raw = findNode(next.root, n.id);
    if (!raw) continue;
    const pos = positions[n.id];
    if (pos) {
      const patched = updateNode(next, n.id, { x: pos.x, y: pos.y });
      if (patched) next = patched;
    } else if (raw.x == null || raw.y == null) {
      const patched = updateNode(next, n.id, { x: n.x, y: n.y });
      if (patched) next = patched;
    }
  }
  return next;
}

export function deleteNodes(doc: MindMapDoc, ids: string[]): MindMapDoc | null {
  const kill = new Set(ids.filter((id) => id !== doc.root.id));
  if (!kill.size) return null;
  let next = cloneDoc(doc);
  const prune = (n: MindNode): MindNode => ({
    ...n,
    children: n.children.filter((c) => !kill.has(c.id)).map(prune),
  });
  next.root = prune(next.root);
  return next;
}

/** Nodes intersecting an axis-aligned world rectangle. */
export function nodesInRect(
  nodes: Array<{ id: string; x: number; y: number; w: number; h: number }>,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): string[] {
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  const top = Math.min(y0, y1);
  const bottom = Math.max(y0, y1);
  return nodes
    .filter((n) => n.x < right && n.x + n.w > left && n.y < bottom && n.y + n.h > top)
    .map((n) => n.id);
}

/** Nodes inside the bounding box spanning two nodes (Shift+click range). */
export function nodesInRange(
  nodes: Array<{ id: string; x: number; y: number; w: number; h: number }>,
  fromId: string,
  toId: string,
): string[] {
  const a = nodes.find((n) => n.id === fromId);
  const b = nodes.find((n) => n.id === toId);
  if (!a || !b) return [toId];
  return nodesInRect(nodes, a.x, a.y, b.x + b.w, b.y + b.h);
}

export type NavDir = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/** Pick the nearest laid node in a compass direction from the current node. */
export function nearestNodeInDirection(
  nodes: Array<{ id: string; x: number; y: number; w: number; h: number; parentId: string | null }>,
  fromId: string,
  dir: NavDir,
): string | null {
  const from = nodes.find((n) => n.id === fromId);
  if (!from) return null;
  const fcx = from.x + from.w / 2;
  const fcy = from.y + from.h / 2;

  // Prefer structural neighbors when obvious.
  if (dir === 'ArrowRight') {
    const kids = nodes.filter((n) => n.parentId === fromId);
    if (kids.length) {
      kids.sort((a, b) => a.y - b.y || a.x - b.x);
      return kids[Math.floor(kids.length / 2)].id;
    }
  }
  if (dir === 'ArrowLeft' && from.parentId) return from.parentId;
  if (dir === 'ArrowUp' || dir === 'ArrowDown') {
    const parent = from.parentId ? nodes.find((n) => n.id === from.parentId) : null;
    if (parent) {
      const sibs = nodes.filter((n) => n.parentId === from.parentId).sort((a, b) => a.y - b.y);
      const idx = sibs.findIndex((n) => n.id === fromId);
      if (idx >= 0) {
        const next = dir === 'ArrowUp' ? sibs[idx - 1] : sibs[idx + 1];
        if (next) return next.id;
      }
    }
  }

  let best: { id: string; score: number } | null = null;
  for (const n of nodes) {
    if (n.id === fromId) continue;
    const cx = n.x + n.w / 2;
    const cy = n.y + n.h / 2;
    const dx = cx - fcx;
    const dy = cy - fcy;
    let primary = 0;
    let cross = 0;
    if (dir === 'ArrowRight') {
      if (dx <= 2) continue;
      primary = dx;
      cross = Math.abs(dy);
    } else if (dir === 'ArrowLeft') {
      if (dx >= -2) continue;
      primary = -dx;
      cross = Math.abs(dy);
    } else if (dir === 'ArrowDown') {
      if (dy <= 2) continue;
      primary = dy;
      cross = Math.abs(dx);
    } else {
      if (dy >= -2) continue;
      primary = -dy;
      cross = Math.abs(dx);
    }
    const score = primary + cross * 2.2;
    if (!best || score < best.score) best = { id: n.id, score };
  }
  return best?.id ?? null;
}

function remappedClone(node: MindNode, preserveLayout = false): MindNode {
  return {
    id: newNodeId(),
    text: node.text,
    color: node.color,
    textColor: node.textColor,
    bold: node.bold,
    autoSize: node.autoSize,
    w: node.w,
    h: node.h,
    x: preserveLayout ? node.x : undefined,
    y: preserveLayout ? node.y : undefined,
    children: (node.children || []).map((c) => remappedClone(c, preserveLayout)),
  };
}

/** Deep-clone selected top-level subtrees, keeping every visible property (Excel-like). */
export function cloneSelectionSubtrees(root: MindNode, selectedIds: string[]): MindNode[] {
  const selected = new Set(selectedIds);
  const allIds: string[] = [];
  walkNodes(root, (n) => allIds.push(n.id));
  const selectingAll = selected.has(root.id) || (allIds.length > 0 && allIds.every((id) => selected.has(id)));

  if (selectingAll) {
    // Full-map copy: every root child with absolute layout preserved.
    return root.children.map((c) => remappedClone(c, true));
  }

  const isAncestorSelected = (id: string): boolean => {
    let p = findParent(root, id);
    while (p) {
      if (selected.has(p.id)) return true;
      p = findParent(root, p.id);
    }
    return false;
  };
  const out: MindNode[] = [];
  for (const id of selectedIds) {
    if (id === root.id) continue;
    if (isAncestorSelected(id)) continue;
    const n = findNode(root, id);
    if (n) out.push(remappedClone(n, true));
  }
  return out;
}

/**
 * Cut nodes: remove them and promote their children into the same parent slot
 * (children reconnect directly to the grandmother).
 */
export function cutNodesPromoteChildren(doc: MindMapDoc, ids: string[]): { doc: MindMapDoc; cut: MindNode[] } | null {
  const kill = ids.filter((id) => id !== doc.root.id);
  if (!kill.length) return null;
  const cut: MindNode[] = [];
  const next = cloneDoc(doc);

  const depthOf = (id: string): number => {
    let d = 0;
    let p = findParent(next.root, id);
    while (p) {
      d += 1;
      p = findParent(next.root, p.id);
    }
    return d;
  };
  const ordered = [...kill].sort((a, b) => depthOf(b) - depthOf(a));

  for (const id of ordered) {
    const parent = findParent(next.root, id);
    if (!parent) continue;
    const idx = parent.children.findIndex((c) => c.id === id);
    if (idx < 0) continue;
    const node = parent.children[idx];
    // Clipboard keeps the cut node only; children stay and reconnect to the parent.
    const shell = JSON.parse(JSON.stringify({ ...node, children: [] })) as MindNode;
    cut.push(remappedClone(shell, true));
    parent.children.splice(idx, 1, ...node.children);
  }

  return { doc: next, cut };
}

/** Shift an entire subtree by (dx, dy), preserving relative layout. */
export function shiftSubtree(doc: MindMapDoc, nodeId: string, dx: number, dy: number): MindMapDoc {
  if (!dx && !dy) return doc;
  const next = cloneDoc(doc);
  const node = findNode(next.root, nodeId);
  if (!node) return doc;
  walkNodes(node, (n) => {
    if (n.x != null) n.x += dx;
    else n.x = dx;
    if (n.y != null) n.y += dy;
    else n.y = dy;
  });
  return next;
}

function collectDescendantIds(root: MindNode, id: string): Set<string> {
  const node = findNode(root, id);
  const ids = new Set<string>();
  if (!node) return ids;
  walkNodes(node, (n) => ids.add(n.id));
  return ids;
}

function subtreeBoundsFromLaid(
  laid: LaidBox[],
  root: MindNode,
  nodeId: string,
): { minX: number; minY: number; maxX: number; maxY: number; h: number; w: number } {
  const ids = collectDescendantIds(root, nodeId);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of laid) {
    if (!ids.has(n.id)) continue;
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, h: 40, w: 80 };
  }
  return { minX, minY, maxX, maxY, h: maxY - minY, w: maxX - minX };
}

/**
 * Paste clipboard at the selected node: replace that node (and its subtree) with
 * the clipboard forest at the same parent index. Root paste appends as children.
 * Preserves copied x/y/w/h/colors by offsetting the clipboard bbox onto the slot.
 */
export function pasteNodesReplace(
  doc: MindMapDoc,
  targetId: string,
  nodes: MindNode[],
): { doc: MindMapDoc; nodeIds: string[]; parentId: string } | null {
  if (!nodes.length) return null;
  const next = cloneDoc(doc);
  const clones = nodes.map((n) => remappedClone(n, true));

  let parentId = next.root.id;
  let insertIdx = next.root.children.length;

  if (targetId === next.root.id) {
    next.root.children.push(...clones);
    insertIdx = next.root.children.length - clones.length;
  } else {
    const parent = findParent(next.root, targetId);
    if (!parent) return null;
    parentId = parent.id;
    const idx = parent.children.findIndex((c) => c.id === targetId);
    if (idx < 0) return null;
    insertIdx = idx;
    parent.children.splice(idx, 1, ...clones);
  }

  // Anchor clipboard layout onto the replaced slot (or parent child area).
  const laidBefore = layoutMindMap(doc.root);
  const anchor = laidBefore.find((n) => n.id === targetId);
  const parentLaid = laidBefore.find((n) => n.id === parentId);
  const { hGap } = inferBranchGaps(laidBefore as LaidBox[], parentId);

  const clipXs = clones.map((c) => c.x).filter((v): v is number => v != null && Number.isFinite(v));
  const clipYs = clones.map((c) => c.y).filter((v): v is number => v != null && Number.isFinite(v));
  const hasLayout = clipXs.length > 0 && clipYs.length > 0;
  const minClipX = hasLayout ? Math.min(...clipXs) : 0;
  const minClipY = hasLayout ? Math.min(...clipYs) : 0;

  const anchorX = anchor && targetId !== doc.root.id
    ? anchor.x
    : (parentLaid ? parentLaid.x + parentLaid.w + hGap : 200);
  const anchorY = anchor && targetId !== doc.root.id
    ? anchor.y
    : (parentLaid ? parentLaid.y : 200);

  if (hasLayout) {
    const dx = anchorX - minClipX;
    const dy = anchorY - minClipY;
    for (const c of clones) {
      walkNodes(c, (n) => {
        if (n.x != null) n.x += dx;
        else n.x = anchorX;
        if (n.y != null) n.y += dy;
        else n.y = anchorY;
      });
    }
  }

  // Ensure parent list still references the mutated clones (already spliced).
  void insertIdx;
  return { doc: next, nodeIds: clones.map((c) => c.id), parentId };
}

/** @deprecated prefer pasteNodesReplace ? kept for older call sites. */
export function pasteNodes(
  doc: MindMapDoc,
  targetId: string,
  nodes: MindNode[],
  asSibling = false,
): { doc: MindMapDoc; nodeIds: string[] } | null {
  if (!asSibling) {
    const res = pasteNodesReplace(doc, targetId, nodes);
    return res ? { doc: res.doc, nodeIds: res.nodeIds } : null;
  }
  // Legacy sibling-insert path.
  if (!nodes.length) return null;
  const next = cloneDoc(doc);
  const clones = nodes.map((n) => remappedClone(n, true));
  if (targetId !== next.root.id) {
    const parent = findParent(next.root, targetId);
    if (!parent) return null;
    const idx = parent.children.findIndex((c) => c.id === targetId);
    parent.children.splice(idx + 1, 0, ...clones);
  } else {
    next.root.children.push(...clones);
  }
  return { doc: next, nodeIds: clones.map((c) => c.id) };
}

/**
 * Insert a node between the target and its parent (Parent ¨ NEW ¨ target).
 * If the target is the root (first node), wrap it with a new parent root.
 */
export function insertBefore(doc: MindMapDoc, nodeId: string, text = 'New idea'): { doc: MindMapDoc; nodeId: string } | null {
  const next = cloneDoc(doc);
  const make = (child: MindNode): MindNode => ({
    id: newNodeId(),
    text,
    color: '#ffffff',
    textColor: '#111827',
    autoSize: true,
    children: [child],
  });
  if (next.root.id === nodeId) {
    const newRoot = make(next.root);
    next.root = newRoot;
    next.title = text;
    return { doc: next, nodeId: newRoot.id };
  }
  const parent = findParent(next.root, nodeId);
  if (!parent) return null;
  const idx = parent.children.findIndex((c) => c.id === nodeId);
  if (idx < 0) return null;
  const selected = parent.children[idx];
  const node = make(selected);
  parent.children[idx] = node;
  return { doc: next, nodeId: node.id };
}

/** Insert a sibling immediately after the target (same parent), then reflow via insertAfterSmart. */
export function insertAfter(doc: MindMapDoc, nodeId: string, text = 'New idea'): { doc: MindMapDoc; nodeId: string } | null {
  return addSibling(doc, nodeId, text);
}

function median(nums: number[]): number | null {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

type LaidBox = { id: string; x: number; y: number; w: number; h: number; depth: number; parentId: string | null };

/** Infer H/V gaps from other branches; default sibling gap = half node height. */
export function inferBranchGaps(
  laid: LaidBox[],
  parentId: string,
): { hGap: number; vGap: number } {
  const parent = laid.find((n) => n.id === parentId);
  const DEFAULT_H = 64;
  if (!parent) return { hGap: DEFAULT_H, vGap: 20 };

  const hGaps: number[] = [];
  const vGaps: number[] = [];
  const byParent = new Map<string, LaidBox[]>();
  for (const n of laid) {
    if (!n.parentId) continue;
    const list = byParent.get(n.parentId) || [];
    list.push(n);
    byParent.set(n.parentId, list);
  }

  for (const [pid, kids] of byParent) {
    if (pid === parentId) continue;
    const p = laid.find((n) => n.id === pid);
    if (!p) continue;
    if (p.depth !== parent.depth) continue;
    kids.sort((a, b) => a.y - b.y || a.x - b.x);
    for (const k of kids) hGaps.push(k.x - (p.x + p.w));
    for (let i = 1; i < kids.length; i++) {
      vGaps.push(kids[i].y - (kids[i - 1].y + kids[i - 1].h));
    }
  }

  if (!vGaps.length) {
    for (const [, kids] of byParent) {
      const sorted = [...kids].sort((a, b) => a.y - b.y);
      for (let i = 1; i < sorted.length; i++) {
        vGaps.push(sorted[i].y - (sorted[i - 1].y + sorted[i - 1].h));
      }
    }
  }
  if (!hGaps.length) {
    for (const [pid, kids] of byParent) {
      const p = laid.find((n) => n.id === pid);
      if (!p) continue;
      for (const k of kids) hGaps.push(k.x - (p.x + p.w));
    }
  }

  const avgH = parent.h || 40;
  const hGap = Math.max(24, median(hGaps.filter((g) => g > 0)) ?? DEFAULT_H);
  const vGap = Math.max(8, median(vGaps.filter((g) => g >= 0)) ?? avgH / 2);
  return { hGap, vGap };
}

/**
 * Stack each child's full subtree under a parent with inferred gaps, push
 * clusters apart so they never overlap, and center the parent on the stack.
 */
export function reflowChildrenOfParent(doc: MindMapDoc, parentId: string): MindMapDoc {
  let next = cloneDoc(doc);
  let laid = layoutMindMap(next.root);
  const parentLaid = laid.find((n) => n.id === parentId);
  const parent = findNode(next.root, parentId);
  if (!parentLaid || !parent) return next;
  if (!parent.children.length) {
    parent.x = parentLaid.x;
    parent.y = parentLaid.y;
    return next;
  }

  const { hGap, vGap } = inferBranchGaps(laid, parentId);
  const childX = parentLaid.x + parentLaid.w + hGap;

  const entries = parent.children.map((c) => {
    const bounds = subtreeBoundsFromLaid(laid, next.root, c.id);
    return { id: c.id, bounds };
  });

  const totalH = entries.reduce((s, e) => s + e.bounds.h, 0) + Math.max(0, entries.length - 1) * vGap;
  let cursor = parentLaid.y + parentLaid.h / 2 - totalH / 2;

  for (const e of entries) {
    const dx = childX - e.bounds.minX;
    const dy = cursor - e.bounds.minY;
    next = shiftSubtree(next, e.id, dx, dy);
    cursor += e.bounds.h + vGap;
  }

  // Re-read layout and center parent on the children/subtree group mid-Y.
  laid = layoutMindMap(next.root);
  const pNode = findNode(next.root, parentId);
  if (!pNode) return next;
  const afterBounds = parent.children.map((c) => subtreeBoundsFromLaid(laid, next.root, c.id));
  const groupTop = Math.min(...afterBounds.map((b) => b.minY));
  const groupBot = Math.max(...afterBounds.map((b) => b.maxY));
  const midY = (groupTop + groupBot) / 2;
  const ph = nodeSize(pNode).h;
  pNode.x = parentLaid.x;
  pNode.y = midY - ph / 2;
  if (pNode.autoSize !== false) {
    const sz = nodeSize(pNode);
    pNode.w = sz.w;
    pNode.h = sz.h;
  }
  return next;
}

/** After structural edits, reflow a parent and walk ancestors so nothing overlaps. */
export function reflowBranchAndAncestors(doc: MindMapDoc, parentId: string): MindMapDoc {
  let next = reflowChildrenOfParent(doc, parentId);
  let p = findParent(next.root, parentId);
  while (p) {
    next = reflowChildrenOfParent(next, p.id);
    p = findParent(next.root, p.id);
  }
  return next;
}

/** Delete nodes then re-center parents (same as add/remove symmetry). */
export function deleteNodesSmart(doc: MindMapDoc, ids: string[]): MindMapDoc | null {
  const parents = new Set<string>();
  for (const id of ids) {
    if (id === doc.root.id) continue;
    const p = findParent(doc.root, id);
    if (p) parents.add(p.id);
  }
  const removed = deleteNodes(doc, ids);
  if (!removed) return null;
  let next = snapshotExactLayout(removed, layoutMindMap(removed.root));
  for (const pid of parents) {
    next = reflowBranchAndAncestors(next, pid);
  }
  return next;
}

/** Add child then reflow parent branch using reference spacing from other branches. */
export function addChildSmart(doc: MindMapDoc, parentId: string, text = 'New idea'): { doc: MindMapDoc; nodeId: string } | null {
  const res = addChild(doc, parentId, text);
  if (!res) return null;
  const laid = layoutMindMap(res.doc.root);
  let frozen = snapshotExactLayout(res.doc, laid);
  frozen = reflowBranchAndAncestors(frozen, parentId);
  return { doc: frozen, nodeId: res.nodeId };
}

/** Add sibling then reflow the shared parent branch. */
export function addSiblingSmart(doc: MindMapDoc, nodeId: string, text = 'New idea'): { doc: MindMapDoc; nodeId: string } | null {
  const res = addSibling(doc, nodeId, text);
  if (!res) return null;
  const parent = findParent(res.doc.root, res.nodeId);
  const laid = layoutMindMap(res.doc.root);
  let frozen = snapshotExactLayout(res.doc, laid);
  if (parent) frozen = reflowBranchAndAncestors(frozen, parent.id);
  return { doc: frozen, nodeId: res.nodeId };
}

/** Insert between parent and target, then reflow. */
export function insertBeforeSmart(doc: MindMapDoc, nodeId: string, text = 'New idea'): { doc: MindMapDoc; nodeId: string } | null {
  const res = insertBefore(doc, nodeId, text);
  if (!res) return null;
  const parent = findParent(res.doc.root, res.nodeId);
  const laid = layoutMindMap(res.doc.root);
  let frozen = snapshotExactLayout(res.doc, laid);
  if (parent) frozen = reflowBranchAndAncestors(frozen, parent.id);
  else frozen = reflowBranchAndAncestors(frozen, res.doc.root.id);
  // Also reflow the new node's children (the former target may need spacing).
  frozen = reflowBranchAndAncestors(frozen, res.nodeId);
  return { doc: frozen, nodeId: res.nodeId };
}

/** Insert sibling after target, then reflow parent so siblings do not overlap. */
export function insertAfterSmart(doc: MindMapDoc, nodeId: string, text = 'New idea'): { doc: MindMapDoc; nodeId: string } | null {
  return addSiblingSmart(doc, nodeId, text);
}

/**
 * Smart beautify: for every parent, evenly space children with consistent gaps
 * and center parents on their children. Walks deepest parents first.
 */
export function smartBeautifyLayout(doc: MindMapDoc): MindMapDoc {
  const laid = layoutMindMap(doc.root);
  let next = snapshotExactLayout(doc, laid);
  const parents = laid
    .filter((n) => laid.some((c) => c.parentId === n.id))
    .sort((a, b) => b.depth - a.depth);
  for (const p of parents) {
    next = reflowChildrenOfParent(next, p.id);
  }
  next = reflowChildrenOfParent(next, next.root.id);
  return next;
}

