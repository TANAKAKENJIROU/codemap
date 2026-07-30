/**
 * Renderer-side helpers (labels + fallback decode).
 * Primary decode happens in Electron main via iconv-lite (CP932/Shift_JIS).
 */
export type Encoding = 'UTF-8' | 'Shift_JIS' | 'UTF-16' | 'CP932';

export function detectEncoding(bytes: Uint8Array): Encoding {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'UTF-8';
  if (bytes.length >= 2) {
    if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return 'UTF-16';
  }
  const head = new TextDecoder('latin1').decode(bytes.slice(0, Math.min(bytes.length, 4096)));
  const m =
    head.match(/encoding\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i) ||
    head.match(/charset\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i);
  if (m) {
    const v = m[1].toLowerCase().replace(/[^a-z0-9]/g, '');
    if (v.includes('utf8')) return 'UTF-8';
    if (v.includes('utf16')) return 'UTF-16';
    if (v.includes('shiftjis') || v.includes('sjis') || v.includes('cp932') || v.includes('ms932')) return 'CP932';
  }
  return 'UTF-8';
}

export function decodeBytes(bytes: Uint8Array, encoding: Encoding): string {
  try {
    if (encoding === 'UTF-16') {
      const little = bytes[0] === 0xff && bytes[1] === 0xfe;
      const big = bytes[0] === 0xfe && bytes[1] === 0xff;
      return new TextDecoder(little || !big ? 'utf-16le' : 'utf-16be').decode(bytes);
    }
    if (encoding === 'Shift_JIS' || encoding === 'CP932') {
      return new TextDecoder('shift_jis').decode(bytes);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

export function getEncodingLabel(encoding: Encoding): string {
  const labels: Record<Encoding, string> = {
    'UTF-8': 'UTF-8 (Unicode)',
    Shift_JIS: 'Shift_JIS (Japanese)',
    'UTF-16': 'UTF-16',
    CP932: 'CP932 (Windows Japanese)',
  };
  return labels[encoding];
}

export function decodeBuffer(buffer: Uint8Array | number[], encoding: Encoding): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return decodeBytes(bytes, encoding);
}
