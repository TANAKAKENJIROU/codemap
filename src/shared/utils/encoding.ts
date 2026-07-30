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
  // Score CP932 vs UTF-8 by replacement chars
  const asUtf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const repl = (asUtf8.match(/\uFFFD/g) || []).length;
  if (repl > 0) {
    try {
      const sj = new TextDecoder('shift_jis').decode(bytes);
      if (!(sj.match(/\uFFFD/g) || []).length) return 'CP932';
    } catch {
      /* ignore */
    }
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
