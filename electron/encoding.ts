import * as iconv from 'iconv-lite';

export type Encoding = 'UTF-8' | 'Shift_JIS' | 'UTF-16' | 'CP932';

function countReplacementChars(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0xfffd) n++;
  }
  return n;
}

/** Declared charset in XML / HTML / ASPX meta */
export function detectDeclaredEncoding(bytes: Uint8Array): Encoding | null {
  // Read a latin1 preview of the header - enough to see charset= declarations
  const head = Buffer.from(bytes.slice(0, Math.min(bytes.length, 2048))).toString('latin1');
  const m =
    head.match(/encoding\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i) ||
    head.match(/charset\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i);
  if (!m) return null;
  const v = m[1].toLowerCase().replace(/[^a-z0-9]/g, '');
  if (v === 'utf8' || v === 'utf-8') return 'UTF-8';
  if (v === 'utf16' || v === 'utf-16' || v === 'utf16le' || v === 'unicode') return 'UTF-16';
  if (v === 'shiftjis' || v === 'sjis' || v === 'csshiftjis' || v === 'windows31j') return 'CP932';
  if (v === 'cp932' || v === 'ms932' || v === 'windows932') return 'CP932';
  return null;
}

function scoreDecode(bytes: Uint8Array, encoding: Encoding): { text: string; score: number; repl: number } {
  const text = decodeBytes(bytes, encoding);
  const repl = countReplacementChars(text);
  // Prefer fewer replacement chars; slight bonus for Japanese kana/kanji presence
  let jp = 0;
  for (let i = 0; i < Math.min(text.length, 4000); i++) {
    const c = text.charCodeAt(i);
    if ((c >= 0x3040 && c <= 0x30ff) || (c >= 0x4e00 && c <= 0x9faf) || (c >= 0xff66 && c <= 0xff9d)) {
      jp++;
    }
  }
  // Lower score is better
  const score = repl * 1000 - jp * 2;
  return { text, score, repl };
}

export function detectEncoding(bytes: Uint8Array, filePathHint = ''): Encoding {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return 'UTF-8';
  }
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'UTF-16';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'UTF-16';
  }

  const declared = detectDeclaredEncoding(bytes);
  if (declared) return declared;

  const ext = filePathHint.split('.').pop()?.toLowerCase() || '';
  const jpLegacyExt = ['aspx', 'asp', 'cs', 'vb', 'js', 'htm', 'html', 'xml', 'txt', 'csv'].includes(ext);

  // Hard rule: ASPX/ASP/CS without UTF-8 BOM  prefer CP932 when UTF-8 has replacements
  if (jpLegacyExt && !declared) {
    const utf8 = scoreDecode(bytes, 'UTF-8');
    const cp = scoreDecode(bytes, 'CP932');
    if (utf8.repl > 0 && cp.repl === 0) return 'CP932';
    if (['aspx', 'asp', 'cs'].includes(ext) && cp.repl === 0 && /[\u3040-\u30ff\u4e00-\u9faf]/.test(cp.text.slice(0, 8000))) {
      return 'CP932';
    }
  }

  const candidates: Encoding[] = jpLegacyExt
    ? ['CP932', 'Shift_JIS', 'UTF-8', 'UTF-16']
    : ['UTF-8', 'CP932', 'Shift_JIS', 'UTF-16'];

  let best: Encoding = 'UTF-8';
  let bestScore = Number.POSITIVE_INFINITY;
  for (const enc of candidates) {
    const { score, repl } = scoreDecode(bytes, enc);
    // Hard reject encodings that produce many replacements when another has zero
    if (score < bestScore) {
      bestScore = score;
      best = enc;
    }
    // Early win: perfect decode with Japanese on legacy JP extension
    if (repl === 0 && jpLegacyExt && (enc === 'CP932' || enc === 'Shift_JIS')) {
      const { text } = scoreDecode(bytes, enc);
      if (/[\u3040-\u30ff\u4e00-\u9faf]/.test(text.slice(0, 8000))) {
        return enc === 'Shift_JIS' ? 'CP932' : enc; // prefer CP932 for Windows JP
      }
    }
  }

  // If UTF-8 wins but has replacements and CP932 has none  use CP932
  const utf8 = scoreDecode(bytes, 'UTF-8');
  const cp = scoreDecode(bytes, 'CP932');
  if (utf8.repl > 0 && cp.repl === 0) return 'CP932';
  if (best === 'Shift_JIS') return 'CP932'; // unify display path to CP932 (superset)

  return best;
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
    console.warn(`Decoding with ${encoding} failed, fallback CP932 then UTF-8:`, err);
    try {
      return iconv.decode(buf, 'cp932');
    } catch {
      return iconv.decode(buf, 'utf8');
    }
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
