import * as iconv from 'iconv-lite';

export type Encoding = 'UTF-8' | 'Shift_JIS' | 'UTF-16' | 'CP932';

function countReplacementChars(text: string): number {
  let n = 0;
  for (const ch of text) {
    if (ch === '\uFFFD') n++;
  }
  return n;
}

function looksLikeValidUtf8(bytes: Uint8Array): boolean {
  try {
    const text = iconv.decode(Buffer.from(bytes), 'utf8');
    // High ratio of replacement chars ¨ not UTF-8
    if (bytes.length > 0 && countReplacementChars(text) / Math.max(1, text.length) > 0.02) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function detectEncoding(bytes: Uint8Array): Encoding {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return 'UTF-8';
  }
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'UTF-16';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'UTF-16';
  }

  let sjisHits = 0;
  let utf8Multi = 0;
  const limit = Math.min(bytes.length, 8000);
  for (let i = 0; i < limit; i++) {
    const b = bytes[i];
    if (b >= 0xc2 && b <= 0xf4) utf8Multi++;
    if ((b >= 0x81 && b <= 0x9f) || (b >= 0xe0 && b <= 0xfc)) {
      if (i + 1 < bytes.length) {
        const n = bytes[i + 1];
        if ((n >= 0x40 && n <= 0x7e) || (n >= 0x80 && n <= 0xfc)) {
          sjisHits++;
          i++;
        }
      }
    }
  }

  // Prefer UTF-8 when it decodes cleanly (Vietnamese + Japanese mixed text)
  if (looksLikeValidUtf8(bytes) && utf8Multi >= sjisHits) {
    return 'UTF-8';
  }
  if (sjisHits > 2) return 'Shift_JIS';
  return 'UTF-8';
}

export function decodeBytes(bytes: Uint8Array, encoding: Encoding): string {
  const buf = Buffer.from(bytes);
  try {
    if (encoding === 'UTF-16') {
      const little = bytes[0] === 0xff && bytes[1] === 0xfe;
      const big = bytes[0] === 0xfe && bytes[1] === 0xff;
      return iconv.decode(buf, little || !big ? 'utf16-le' : 'utf16-be');
    }
    if (encoding === 'Shift_JIS') {
      return iconv.decode(buf, 'shift_jis');
    }
    if (encoding === 'CP932') {
      // Windows Japanese (best for .cs / legacy JP tools)
      return iconv.decode(buf, 'cp932');
    }
    return iconv.decode(buf, 'utf8');
  } catch (err) {
    console.warn(`Decoding with ${encoding} failed, fallback UTF-8:`, err);
    try {
      return iconv.decode(buf, 'utf8');
    } catch {
      return buf.toString('utf8');
    }
  }
}

export function getEncodingLabel(encoding: Encoding): string {
  const labels: Record<Encoding, string> = {
    'UTF-8': 'UTF-8 (Unicode / VI+JP)',
    Shift_JIS: 'Shift_JIS (Japanese)',
    'UTF-16': 'UTF-16',
    CP932: 'CP932 (Windows JP)',
  };
  return labels[encoding];
}

export function decodeBuffer(buffer: Uint8Array | number[], encoding: Encoding): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return decodeBytes(bytes, encoding);
}
