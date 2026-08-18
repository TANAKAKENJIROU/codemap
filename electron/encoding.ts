import * as iconv from 'iconv-lite';

export type Encoding = 'UTF-8' | 'Shift_JIS' | 'UTF-16' | 'CP932' | 'Windows-1258';

function countReplacementChars(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0xfffd) n++;
  }
  return n;
}

function isVietnameseChar(c: number): boolean {
  if (c >= 0x1ea0 && c <= 0x1ef9) return true;
  if (c === 0x0102 || c === 0x0103 || c === 0x0110 || c === 0x0111) return true;
  if (c === 0x01a0 || c === 0x01a1 || c === 0x01af || c === 0x01b0) return true;
  if (c === 0x0300 || c === 0x0301 || c === 0x0303 || c === 0x0309 || c === 0x0323) return true;
  if (c >= 0x00c0 && c <= 0x00c5) return true;
  if (c >= 0x00c8 && c <= 0x00cf) return true;
  if (c >= 0x00d2 && c <= 0x00d5) return true;
  if (c >= 0x00d9 && c <= 0x00dd) return true;
  if (c >= 0x00e0 && c <= 0x00e5) return true;
  if (c >= 0x00e8 && c <= 0x00ef) return true;
  if (c >= 0x00f2 && c <= 0x00f5) return true;
  if (c >= 0x00f9 && c <= 0x00fd) return true;
  return false;
}

/** Prefer kana/CJK or Vietnamese diacritics; penalize replacement chars (mojibake). */
function scoreReadableText(text: string): { total: number; jp: number; vn: number } {
  let jp = 0;
  let vn = 0;
  let extra = 0;
  const sample = text.length > 8000 ? text.slice(0, 8000) : text;
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i);
    if (c === 0xfffd) extra -= 8;
    else if (c >= 0x3040 && c <= 0x30ff) jp += 4;
    else if (c >= 0xff66 && c <= 0xff9f) jp += 3;
    else if (c >= 0x3400 && c <= 0x9fff) jp += 2;
    else if (isVietnameseChar(c)) vn += 4;
    else if (c >= 0x00c0 && c <= 0x024f) extra += 1;
  }
  return { total: jp + vn + extra, jp, vn };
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

function iconvName(encoding: Encoding): string {
  if (encoding === 'UTF-16') return 'utf16-le';
  if (encoding === 'Shift_JIS') return 'shift_jis';
  if (encoding === 'CP932') return 'cp932';
  if (encoding === 'Windows-1258') return 'win1258';
  return 'utf8';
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
  if (v.includes('1258') || v.includes('windows1258') || v.includes('cp1258') || v === 'viscii') {
    return 'Windows-1258';
  }
  if (v.includes('shiftjis') || v.includes('sjis') || v.includes('csshiftjis') || v.includes('windows31j')) return 'CP932';
  if (v.includes('cp932') || v.includes('ms932') || v.includes('windows932')) return 'CP932';
  return null;
}

/**
 * Encoding policy (VS Code-like):
 * 1) BOM
 * 2) charset/encoding declared in file header
 * 3) well-formed UTF-8 stays UTF-8, including Vietnamese
 * 4) otherwise pick CP932 (Japanese) or Windows-1258 (Vietnamese)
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
  const cpScore = scoreReadableText(decodeBytes(bytes, 'CP932'));
  const vnScore = scoreReadableText(decodeBytes(bytes, 'Windows-1258'));

  if (utf8Ok) {
    if (utf8Score.vn >= 2) return 'UTF-8';
    if (cpScore.jp >= 8 && cpScore.jp > utf8Score.jp * 2 + 4 && utf8Score.vn === 0) return 'CP932';
    return 'UTF-8';
  }

  if (vnScore.vn >= 2 && vnScore.vn >= cpScore.jp) return 'Windows-1258';
  if (cpScore.jp >= 8 && cpScore.jp > vnScore.vn * 2) return 'CP932';
  if (vnScore.total > utf8Score.total + 2 && vnScore.total >= cpScore.total) return 'Windows-1258';
  if (cpScore.total > utf8Score.total + 2) return 'CP932';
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
    return iconv.decode(buf, iconvName(encoding));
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
  return iconv.encode(content, iconvName(encoding));
}

export function detectAndDecode(buffer: ArrayBuffer | Uint8Array, filePathHint = ''): {
  content: string;
  encoding: Encoding;
} {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const encoding = detectEncoding(bytes, filePathHint);
  return { content: decodeBytes(bytes, encoding), encoding };
}
