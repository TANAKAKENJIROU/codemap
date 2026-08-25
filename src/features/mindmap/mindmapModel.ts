/** MindMup-style mind map document (CodeMap offline). */

export type MindNode = {
  id: string;
  text: string;
  color: string;
  textColor: string;
  bold?: boolean;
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

function measureText(text: string, bold?: boolean): { w: number; h: number } {
  const lines = String(text || 'Idea').split(/\n/);
  const maxLen = Math.max(...lines.map((l) => l.length), 1);
  const charW = bold ? 8.2 : 7.4;
  const w = Math.min(360, Math.max(96, maxLen * charW + 28));
  const h = Math.max(40, lines.length * 18 + 20);
  return { w, h };
}

/** Right-growing tree layout (MindMup-like). */
export function layoutMindMap(root: MindNode, originX = 80, originY = 320): LaidMindNode[] {
  const out: LaidMindNode[] = [];
  const H_GAP = 64;
  const V_GAP = 18;

  const subtreeHeight = (n: MindNode): number => {
    const { h } = measureText(n.text, n.bold);
    if (!n.children.length) return h;
    const kids = n.children.reduce((sum, c) => sum + subtreeHeight(c), 0) + (n.children.length - 1) * V_GAP;
    return Math.max(h, kids);
  };

  const place = (n: MindNode, depth: number, x: number, centerY: number, parentId: string | null) => {
    const { w, h } = measureText(n.text, n.bold);
    out.push({
      ...n,
      x,
      y: centerY - h / 2,
      w,
      h,
      depth,
      parentId,
    });
    if (!n.children.length) return;
    const total = n.children.reduce((sum, c) => sum + subtreeHeight(c), 0) + (n.children.length - 1) * V_GAP;
    let cursor = centerY - total / 2;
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

export function updateNode(
  doc: MindMapDoc,
  nodeId: string,
  patch: Partial<Pick<MindNode, 'text' | 'color' | 'textColor' | 'bold'>>,
): MindMapDoc | null {
  const next = cloneDoc(doc);
  const node = findNode(next.root, nodeId);
  if (!node) return null;
  Object.assign(node, patch);
  if (nodeId === next.root.id && patch.text != null) next.title = patch.text;
  return next;
}
