export type Encoding = 'UTF-8' | 'Shift_JIS' | 'UTF-16' | 'CP932';

export function detectEncoding(bytes: Uint8Array): Encoding {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return 'UTF-8';
  }
  if (bytes.length >= 2) {
    if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
      return 'UTF-16';
    }
  }

  let sjisHits = 0;
  let utf8Hits = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 0xc2 && b <= 0xf4) {
      utf8Hits++;
    }
    if ((b >= 0x81 && b <= 0x9f) || (b >= 0xe0 && b <= 0xef)) {
      if (i + 1 < bytes.length) {
        const n = bytes[i + 1];
        if ((n >= 0x40 && n <= 0x7e) || (n >= 0x80 && n <= 0xfc)) {
          sjisHits++;
          i++;
        }
      }
    }
  }

  if (sjisHits > 2 && sjisHits > utf8Hits) return 'Shift_JIS';
  return 'UTF-8';
}

export function decodeBytes(bytes: Uint8Array, encoding: Encoding): string {
  try {
    if (encoding === 'UTF-16') {
      const little = bytes[0] === 0xff && bytes[1] === 0xfe;
      return new TextDecoder(little ? 'utf-16le' : 'utf-16be').decode(bytes);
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
    Shift_JIS: 'Shift_JIS (“ú–{Œê)',
    'UTF-16': 'UTF-16',
    CP932: 'CP932 (Windows)',
  };
  return labels[encoding];
}
