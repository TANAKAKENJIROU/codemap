/** Build HTML fragment for Office-friendly SVG paste (vector, not raster). */
export function buildSvgClipboardHtml(svg: string): string {
  const inner = svg.replace(/^<\?xml[^>]*>\s*/i, '').trim();
  return `<html><body><!--StartFragment--><meta charset="utf-8">${inner}<!--EndFragment--></body></html>`;
}

export type SvgClipboardPayload = {
  /** Full SVG XML for text/plain and image/svg+xml. */
  svg: string;
  /** CF_HTML body for Word / Excel / PowerPoint. */
  html: string;
};

/** Payload for writing an editable vector diagram to the system clipboard. */
export function buildSvgClipboardPayload(svg: string): SvgClipboardPayload {
  const trimmed = svg.trim();
  return { svg: trimmed, html: buildSvgClipboardHtml(trimmed) };
}

/** Inspect clipboard format list ? true when a vector SVG MIME is present. */
export function clipboardHasSvgFormat(formats: string[]): boolean {
  return formats.some((f) => /svg/i.test(f) || f === 'image/svg+xml');
}

/** Inspect clipboard format list ? true when a raster image format is present. */
export function clipboardHasRasterFormat(formats: string[]): boolean {
  return formats.some((f) =>
    /png|jpeg|jpg|gif|bmp|tiff|CF_DIB|CF_DIBV5|Bitmap|Device Independent Bitmap/i.test(f),
  );
}
