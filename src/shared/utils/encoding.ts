/**
 * Renderer-side helpers (labels + fallback decode).
 * Primary decode happens in Electron main via iconv-lite (CP932/Shift_JIS).
 * Detection heuristics mirror electron/encoding.ts so offline fallbacks match.
 */
export type Encoding = 'UTF-8' | 'Shift_JIS' | 'UTF-16' | 'CP932';

function countReplacementChars(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0xfffd) n++;
  }
  return n;
}

function scoreReadableText(text: string): number {
  let score = 0;
  const sample = text.length > 8000 ? text.slice(0, 8000) : text;
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i);
    if (c === 0xfffd) score -= 8;
    else if (c >= 0x3040 && c <= 0x30ff) score += 4;
    else if (c >= 0xff66 && c <= 0xff9f) score += 3;
    else if (c >= 0x3400 && c <= 0x9fff) score += 2;
    else if (c >= 0x00c0 && c <= 0x024f) score += 1;
  }
  return score;
}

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

  const utf8Text = decodeBytes(bytes, 'UTF-8');
  const utf8Repl = countReplacementChars(utf8Text);
  const utf8Ok = isWellFormedUtf8(bytes) && utf8Repl === 0;
  const utf8Score = scoreReadableText(utf8Text);

  if (!utf8Ok || utf8Repl > 0) {
    const cpText = decodeBytes(bytes, 'CP932');
    if (scoreReadableText(cpText) > utf8Score + 2) return 'CP932';
  } else {
    const cpText = decodeBytes(bytes, 'CP932');
    const cpScore = scoreReadableText(cpText);
    if (cpScore >= 8 && cpScore > utf8Score * 2 + 4) return 'CP932';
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
      // Browser TextDecoder shift_jis ? CP932 for most Japanese text files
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
