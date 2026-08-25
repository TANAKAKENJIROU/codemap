/** Escape text for SVG/XML attribute or text nodes. */
function esc(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export type ExportNode = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  subtitle: string;
  color: string;
  filePath: string;
  /** When set, used as node fill (mind map). Else dark diagram fill. */
  fill?: string;
  textColor?: string;
  /** Keep exact \\n line breaks (no word-wrap reflow). */
  preserveLineBreaks?: boolean;
};

export type ExportEdge = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

export type ExportRegion = {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  pathLabel: string;
  color: string;
  filePath: string;
};

export type ExportCrossLink = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ctrlX: number;
  ctrlY: number;
  label: string;
  color: string;
};

export type DiagramExportModel = {
  nodes: ExportNode[];
  edges: ExportEdge[];
  regions: ExportRegion[];
  crossLinks: ExportCrossLink[];
};

const PAD = 40;

function contentBounds(model: DiagramExportModel): { minX: number; minY: number; width: number; height: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const hit = (x: number, y: number, w = 0, h = 0) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };
  for (const r of model.regions) hit(r.x, r.y, r.w, r.h);
  for (const n of model.nodes) hit(n.x, n.y, n.w, n.h);
  for (const e of model.edges) {
    hit(e.x1, e.y1);
    hit(e.x2, e.y2);
  }
  for (const l of model.crossLinks) {
    hit(l.x1, l.y1);
    hit(l.x2, l.y2);
    hit(l.ctrlX, l.ctrlY);
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, width: 800, height: 600 };
  }
  return {
    minX: minX - PAD,
    minY: minY - PAD,
    width: Math.max(200, maxX - minX + PAD * 2),
    height: Math.max(160, maxY - minY + PAD * 2),
  };
}

/** Wrap long labels into tspans (export shows full node names). */
function wrapLabelLines(text: string, maxChars = 48, maxLines = 4): string[] {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return [''];
  if (raw.length <= maxChars) return [raw];
  const words = raw.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars) {
      cur = next;
      continue;
    }
    if (cur) lines.push(cur);
    if (lines.length >= maxLines - 1) {
      const rest = [w, ...words.slice(words.indexOf(w) + 1)].join(' ');
      lines.push(rest.length > maxChars ? `${rest.slice(0, maxChars - 1)}c` : rest);
      return lines;
    }
    cur = w.length > maxChars ? `${w.slice(0, maxChars - 1)}c` : w;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, maxLines);
}

export type DiagramExportOptions = {
  /** Solid SVG background; defaults to app --cm-diagram-bg1 when available. */
  background?: string;
  htmlBackground?: string;
  htmlColor?: string;
};

function readCssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function resolveExportBackground(explicit?: string): string {
  return explicit || readCssVar('--cm-diagram-bg1', '#0b1220');
}

/**
 * Build a standalone, copy-friendly diagram SVG (no pan/zoom chrome, no cull, no region buttons).
 * Suitable for Word/Excel insert (SVG), HTML embedding, and PNG rasterization.
 */
export function buildDiagramExportSvg(
  model: DiagramExportModel,
  options?: DiagramExportOptions,
): { svg: string; width: number; height: number } {
  const { minX, minY, width, height } = contentBounds(model);
  const ox = -minX;
  const oy = -minY;
  const background = resolveExportBackground(options?.background);

  const regionSvg = model.regions
    .map((r) => {
      const x = r.x + ox;
      const y = r.y + oy;
      return `<g data-file="${esc(r.filePath)}">
  <rect x="${x}" y="${y}" width="${r.w}" height="${r.h}" rx="10" fill="${esc(r.color)}18" stroke="${esc(r.color)}" stroke-width="1.5" stroke-dasharray="5 3"/>
  <text x="${x + 12}" y="${y + 22}" fill="${esc(r.color)}" font-size="14" font-weight="700" font-family="Segoe UI, Noto Sans, sans-serif">${esc(r.label)}</text>
  <text x="${x + 12}" y="${y + 40}" fill="#9ca3af" font-size="11" font-family="Segoe UI, Noto Sans, sans-serif">${esc(r.pathLabel)}</text>
</g>`;
    })
    .join('\n');

  const edgeSvg = model.edges
    .map((e) => {
      const x1 = e.x1 + ox;
      const y1 = e.y1 + oy;
      const x2 = e.x2 + ox;
      const y2 = e.y2 + oy;
      const mx = (x1 + x2) / 2;
      return `<path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" fill="none" stroke="#6b7280" stroke-width="1.6" marker-end="url(#cm-arrow)"/>`;
    })
    .join('\n');

  const crossSvg = model.crossLinks
    .map((l) => {
      const x1 = l.x1 + ox;
      const y1 = l.y1 + oy;
      const x2 = l.x2 + ox;
      const y2 = l.y2 + oy;
      const cx = l.ctrlX + ox;
      const cy = l.ctrlY + oy;
      return `<g>
  <path d="M${x1},${y1} Q${cx},${cy} ${x2},${y2}" fill="none" stroke="${esc(l.color)}" stroke-width="2" marker-end="url(#cm-arrow-cross)"/>
  <title>${esc(l.label)}</title>
</g>`;
    })
    .join('\n');

  const nodeSvg = model.nodes
    .map((n) => {
      const x = n.x + ox;
      const y = n.y + oy;
      const fill = n.fill || '#111827';
      const titleColor = n.textColor || '#f3f4f6';
      const subColor = n.textColor ? esc(n.textColor) : '#9ca3af';
      const lines = n.preserveLineBreaks
        ? String(n.name || '').split(/\n/)
        : wrapLabelLines(n.name, Math.max(18, Math.floor(n.w / 7.2)), 3);
      const lineH = n.preserveLineBreaks ? 16 : 14;
      const fontSize = n.preserveLineBreaks ? 13 : 12;
      const blockH = Math.max(lineH, lines.length * lineH);
      const baseY = n.preserveLineBreaks
        ? y + n.h / 2 - blockH / 2 + lineH * 0.75
        : y + 22;
      const lineSvg = lines
        .map((line, i) => {
          const ty = baseY + i * lineH;
          return `<text x="${x + n.w / 2}" y="${ty}" text-anchor="middle" fill="${esc(titleColor)}" font-size="${fontSize}" font-weight="600" font-family="Segoe UI, Noto Sans, sans-serif">${esc(line || ' ')}</text>`;
        })
        .join('\n');
      const subY = n.preserveLineBreaks ? y + n.h - 8 : y + 22 + lines.length * 14 + 4;
      const subSvg = n.subtitle
        ? `<text x="${x + n.w / 2}" y="${Math.min(y + n.h - 10, subY)}" text-anchor="middle" fill="${subColor}" font-size="10" font-family="Segoe UI, Noto Sans, sans-serif">${esc(n.subtitle)}</text>`
        : '';
      return `<g data-node="${esc(n.id)}" data-file="${esc(n.filePath)}">
  <rect x="${x}" y="${y}" width="${n.w}" height="${n.h}" rx="6" fill="${esc(fill)}" stroke="${esc(n.color)}" stroke-width="1.8"/>
  ${lineSvg}
  ${subSvg}
  <title>${esc(n.name)}</title>
</g>`;
    })
    .join('\n');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.ceil(width)}" height="${Math.ceil(height)}" viewBox="0 0 ${Math.ceil(width)} ${Math.ceil(height)}" role="img">
  <title>CodeMap diagram</title>
  <defs>
    <marker id="cm-arrow" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
      <polygon points="0 0, 8 3, 0 6" fill="#6b7280"/>
    </marker>
    <marker id="cm-arrow-cross" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
      <polygon points="0 0, 8 3, 0 6" fill="#a16207"/>
    </marker>
  </defs>
  <rect width="100%" height="100%" fill="${esc(background)}"/>
  ${regionSvg}
  ${edgeSvg}
  ${crossSvg}
  ${nodeSvg}
</svg>`;

  return { svg, width: Math.ceil(width), height: Math.ceil(height) };
}

export function wrapSvgAsHtml(svg: string, title = 'CodeMap diagram', options?: DiagramExportOptions): string {
  const background = options?.htmlBackground || options?.background || resolveExportBackground();
  const color = options?.htmlColor || readCssVar('--cm-text', '#e5e7eb');
  const border = readCssVar('--cm-border', '#374151');
  const muted = readCssVar('--cm-muted', '#9ca3af');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${esc(title)}</title>
<style>
  html, body { margin: 0; background: ${esc(background)}; color: ${esc(color)}; font-family: Segoe UI, Noto Sans, sans-serif; }
  body { padding: 16px; }
  .hint { font-size: 12px; color: ${esc(muted)}; margin-bottom: 12px; }
  .frame { overflow: auto; border: 1px solid ${esc(border)}; border-radius: 8px; background: ${esc(background)}; }
  svg { display: block; max-width: none; user-select: text; }
</style>
</head>
<body>
  <p class="hint">Tip: select the diagram below and Copy (Ctrl+C), or open the .svg in Word / Excel / PowerPoint via Insert &gt; Picture.</p>
  <div class="frame">
${svg.replace(/^<\?xml[^>]*>\s*/i, '')}
  </div>
</body>
</html>
`;
}

/** Rasterize SVG to PNG bytes (screenshot of the export diagram). */
export async function svgToPngBytes(svg: string, width: number, height: number, scale = 2): Promise<Uint8Array> {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to rasterize SVG'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png');
    });
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** @deprecated use buildDiagramExportSvg ? kept for callers that still clone a live SVG element */
export function prepareExportSvg(svgEl: SVGSVGElement): { svg: string; width: number; height: number } {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  let width = 1200;
  let height = 800;
  try {
    const box = svgEl.getBBox();
    width = Math.max(1, Math.ceil(box.x + box.width + 48));
    height = Math.max(1, Math.ceil(box.y + box.height + 48));
  } catch {
    const rect = svgEl.getBoundingClientRect();
    width = Math.max(1, Math.ceil(rect.width));
    height = Math.max(1, Math.ceil(rect.height));
  }
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  return { svg: clone.outerHTML, width, height };
}
