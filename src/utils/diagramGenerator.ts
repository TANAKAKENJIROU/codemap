export interface DiagramNode {
  id: string;
  label: string;
  type: 'object' | 'array' | 'value' | 'function' | 'method' | 'class' | 'file';
  value?: unknown;
  children?: DiagramNode[];
  parent?: string;
  color?: string;
  x?: number;
  y?: number;
  depth?: number;
}

const TYPE_COLORS: Record<string, string> = {
  object: '#3b82f6',
  array: '#8b5cf6',
  value: '#10b981',
  string: '#10b981',
  number: '#f59e0b',
  boolean: '#ef4444',
  function: '#3b82f6',
  method: '#8b5cf6',
  class: '#f59e0b',
  file: '#ec4899',
  null: '#6b7280',
};

export function getColorByType(type: string): string {
  return TYPE_COLORS[type] || '#6b7280';
}

function valueType(val: unknown): DiagramNode['type'] {
  if (val === null || val === undefined) return 'value';
  if (Array.isArray(val)) return 'array';
  if (typeof val === 'object') {
    const t = (val as { type?: string }).type;
    if (t === 'function' || t === 'method' || t === 'class' || t === 'arrow') return t as DiagramNode['type'];
    return 'object';
  }
  return 'value';
}

function shortLabel(val: unknown): string {
  if (val === null) return 'null';
  if (val === undefined) return 'undefined';
  if (typeof val === 'string') return `"${val}"`;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) return `Array(${val.length})`;
  return 'Object';
}

export function generateFishboneDiagram(data: unknown, maxDepth = 4): DiagramNode {
  const rootType = valueType(data);
  const root: DiagramNode = {
    id: 'root',
    label: Array.isArray(data) ? `Array(${data.length})` : typeof data === 'object' && data ? 'Root' : shortLabel(data),
    type: rootType === 'value' ? 'value' : rootType,
    value: data,
    children: [],
    color: getColorByType(rootType),
    depth: 0,
  };

  const traverse = (obj: unknown, node: DiagramNode, depth: number) => {
    if (depth >= maxDepth || obj == null) return;

    if (Array.isArray(obj)) {
      const limit = Math.min(obj.length, 30);
      for (let i = 0; i < limit; i++) {
        const item = obj[i];
        const child: DiagramNode = {
          id: `${node.id}[${i}]`,
          label: `[${i}]`,
          type: valueType(item),
          value: item,
          parent: node.id,
          color: getColorByType(valueType(item)),
          depth: depth + 1,
          children: [],
        };
        if (typeof item !== 'object' || item === null) {
          child.label = `[${i}] ${shortLabel(item)}`;
        }
        node.children!.push(child);
        if (typeof item === 'object' && item !== null) traverse(item, child, depth + 1);
      }
      if (obj.length > limit) {
        node.children!.push({
          id: `${node.id}-more`,
          label: `... +${obj.length - limit} more`,
          type: 'value',
          value: null,
          parent: node.id,
          color: '#6b7280',
          depth: depth + 1,
        });
      }
    } else if (typeof obj === 'object') {
      const entries = Object.entries(obj as Record<string, unknown>);
      const limit = Math.min(entries.length, 40);
      for (let i = 0; i < limit; i++) {
        const [key, item] = entries[i];
        const t = valueType(item);
        const child: DiagramNode = {
          id: `${node.id}.${key}`,
          label: typeof item !== 'object' || item === null ? `${key}: ${shortLabel(item)}` : key,
          type: t,
          value: item,
          parent: node.id,
          color: getColorByType(t === 'value' ? typeof item : t),
          depth: depth + 1,
          children: [],
        };
        node.children!.push(child);
        if (typeof item === 'object' && item !== null) traverse(item, child, depth + 1);
      }
    }
  };

  if (typeof data === 'object' && data !== null) traverse(data, root, 0);
  layoutFishbone(root);
  return root;
}

function estimateDataNodeWidth(label: string): number {
  const len = Math.min(40, (label || '').length);
  return Math.min(420, Math.max(160, Math.ceil(len * 8.2 + 36)));
}

/** Assign x/y for horizontal fishbone: spine leftright, branches alternate up/down */
export function layoutFishbone(root: DiagramNode): void {
  const H_GAP = 80;
  const V_GAP = 52;

  const leafCount = (n: DiagramNode): number => {
    if (!n.children?.length) return 1;
    return n.children.reduce((s, c) => s + leafCount(c), 0);
  };

  const maxWidthAtDepth = new Map<number, number>();
  const measure = (n: DiagramNode, depth: number) => {
    const w = estimateDataNodeWidth(n.label || n.id);
    maxWidthAtDepth.set(depth, Math.max(maxWidthAtDepth.get(depth) || 0, w));
    n.children?.forEach((c) => measure(c, depth + 1));
  };
  measure(root, 0);

  const xAtDepth = (depth: number) => {
    let x = 40;
    for (let d = 0; d < depth; d++) {
      x += (maxWidthAtDepth.get(d) || 160) + H_GAP;
    }
    return x;
  };

  const assign = (n: DiagramNode, depth: number, yCenter: number) => {
    n.depth = depth;
    n.x = xAtDepth(depth);
    n.y = yCenter;

    if (!n.children?.length) return;

    const weights = n.children.map(leafCount);
    const total = weights.reduce((a, b) => a + b, 0);
    let cursor = yCenter - ((total - 1) * V_GAP) / 2;

    n.children.forEach((child, i) => {
      const span = (weights[i] - 1) * V_GAP;
      const childCenter = cursor + span / 2;
      assign(child, depth + 1, childCenter);
      cursor += weights[i] * V_GAP;
    });
  };

  const totalLeaves = leafCount(root);
  assign(root, 0, Math.max(totalLeaves * V_GAP, 400) / 2);
}

export { estimateDataNodeWidth };

export function flattenNodes(root: DiagramNode): DiagramNode[] {
  const out: DiagramNode[] = [];
  const walk = (n: DiagramNode) => {
    out.push(n);
    n.children?.forEach(walk);
  };
  walk(root);
  return out;
}

export function flattenEdges(root: DiagramNode): { source: DiagramNode; target: DiagramNode }[] {
  const out: { source: DiagramNode; target: DiagramNode }[] = [];
  const walk = (n: DiagramNode) => {
    n.children?.forEach((c) => {
      out.push({ source: n, target: c });
      walk(c);
    });
  };
  walk(root);
  return out;
}
