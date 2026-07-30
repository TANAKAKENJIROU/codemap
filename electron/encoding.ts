import * as iconv from 'iconv-lite';

export type Encoding = 'UTF-8' | 'Shift_JIS' | 'UTF-16' | 'CP932';

function countReplacementChars(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0xfffd) n++;
  }
  return n;
}

/** Declared charset in XML / HTML / ASPX meta / page directive */
export function detectDeclaredEncoding(bytes: Uint8Array): Encoding | null {
  const head = Buffer.from(bytes.slice(0, Math.min(bytes.length, 4096))).toString('latin1');
  const m =
    head.match(/encoding\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i) ||
    head.match(/charset\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i);
  if (!m) return null;
  const v = m[1].toLowerCase().replace(/[^a-z0-9]/g, '');
  if (v.includes('utf8')) return 'UTF-8';
  if (v.includes('utf16')) return 'UTF-16';
  if (v.includes('shiftjis') || v.includes('sjis') || v.includes('csshiftjis') || v.includes('windows31j')) return 'CP932';
  if (v.includes('cp932') || v.includes('ms932') || v.includes('windows932')) return 'CP932';
  return null;
}

/**
 * Encoding policy:
 * 1) BOM
 * 2) charset/encoding declared in file header
 * 3) otherwise UTF-8 (user can override via dropdown)
 */
export function detectEncoding(bytes: Uint8Array, _filePathHint = ''): Encoding {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return 'UTF-8';
  }
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'UTF-16';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'UTF-16';
  }

  const declared = detectDeclaredEncoding(bytes);
  if (declared) return declared;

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

export function encodeText(content: string, encoding: Encoding): Buffer {
  if (encoding === 'UTF-16') return iconv.encode(content, 'utf16-le');
  if (encoding === 'Shift_JIS') return iconv.encode(content, 'shift_jis');
  if (encoding === 'CP932') return iconv.encode(content, 'cp932');
  return Buffer.from(content, 'utf8');
}

export function detectAndDecode(buffer: ArrayBuffer | Uint8Array, filePathHint = ''): {
  content: string;
  encoding: Encoding;
} {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const encoding = detectEncoding(bytes, filePathHint);
  return { content: decodeBytes(bytes, encoding), encoding };
}

// silence unused helper warning in some builds
void countReplacementChars;
