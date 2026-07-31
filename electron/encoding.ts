import * as iconv from 'iconv-lite';

export type Encoding = 'UTF-8' | 'Shift_JIS' | 'UTF-16' | 'CP932';

function countReplacementChars(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0xfffd) n++;
  }
  return n;
}

/** Prefer kana/CJK density; penalize replacement chars (mojibake). */
function scoreReadableText(text: string): number {
  let score = 0;
  const sample = text.length > 8000 ? text.slice(0, 8000) : text;
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i);
    if (c === 0xfffd) score -= 8;
    else if (c >= 0x3040 && c <= 0x30ff) score += 4; // hiragana/katakana
    else if (c >= 0xff66 && c <= 0xff9f) score += 3; // halfwidth kana
    else if (c >= 0x3400 && c <= 0x9fff) score += 2; // CJK
    else if (c >= 0x00c0 && c <= 0x024f) score += 1; // Latin extended (VN accents etc.)
  }
  return score;
}

/** Strict UTF-8 structural check (rejects lone SJIS lead bytes). */
function isWellFormedUtf8(bytes: Uint8Array): boolean {
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b <= 0x7f) {
      i++;
      continue;
    }
    let need = 0;
    if (b >= 0xc2 && b <= 0xdf) need = 1;
    else if (b >= 0xe0 && b <= 0xef) need = 2;
    else if (b >= 0xf0 && b <= 0xf4) need = 3;
    else return false;
    if (i + need >= bytes.length) return false;
    for (let j = 1; j <= need; j++) {
      if ((bytes[i + j] & 0xc0) !== 0x80) return false;
    }
    i += need + 1;
  }
  return true;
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
 * 3) heuristic: if UTF-8 is ill-formed / full of ?, prefer CP932 when Japanese reads cleanly
 * 4) otherwise UTF-8 (user can override via dropdown)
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

  const utf8Text = decodeBytes(bytes, 'UTF-8');
  const utf8Repl = countReplacementChars(utf8Text);
  const utf8Ok = isWellFormedUtf8(bytes) && utf8Repl === 0;
  const utf8Score = scoreReadableText(utf8Text);

  if (!utf8Ok || utf8Repl > 0) {
    const cpText = decodeBytes(bytes, 'CP932');
    const cpScore = scoreReadableText(cpText);
    if (cpScore > utf8Score + 2) return 'CP932';
  } else {
    // Rare: valid UTF-8 byte-wise but still mojibake vs CP932 Japanese body
    const cpText = decodeBytes(bytes, 'CP932');
    const cpScore = scoreReadableText(cpText);
    if (cpScore >= 8 && cpScore > utf8Score * 2 + 4) return 'CP932';
  }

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
