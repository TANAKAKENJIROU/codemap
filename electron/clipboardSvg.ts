import type { Clipboard } from 'electron';

/** Write SVG vector to the system clipboard (no PNG) for editable Office paste. */
export function writeSvgToClipboard(clipboard: Clipboard, svg: string, html: string): string[] {
  clipboard.write({ text: svg, html });
  const buf = Buffer.from(svg, 'utf8');
  try {
    clipboard.writeBuffer('image/svg+xml', buf);
  } catch {
    // Some platforms reject custom MIME types.
  }
  try {
    clipboard.writeBuffer('SVG', buf);
  } catch {
    // Windows registered SVG format may be unavailable.
  }
  return clipboard.availableFormats();
}
