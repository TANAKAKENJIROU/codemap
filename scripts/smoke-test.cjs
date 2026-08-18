/**
 * Smoke tests for format detection + encoding (no Electron UI).
 * Run: node scripts/smoke-test.cjs
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { parseStringPromise } = require('xml2js');
const Papa = require('papaparse');
const iconv = require('iconv-lite');

const fixtures = path.join(__dirname, '../test-fixtures');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    console.log('  PASS:', msg);
    passed++;
  } else {
    console.error('  FAIL:', msg);
    failed++;
  }
}

function countRepl(text) {
  return (text.match(/\uFFFD/g) || []).length;
}

function countReplChars(text) {
  return (text.match(/\uFFFD/g) || []).length;
}

function isVietnameseChar(c) {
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

function scoreReadable(text) {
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

function isWellFormedUtf8(bytes) {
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

function detectEncoding(bytes, filePathHint = '') {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'UTF-8';
  if (bytes.length >= 2) {
    if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return 'UTF-16';
  }
  const head = Buffer.from(bytes.slice(0, 4096)).toString('latin1');
  const decl =
    head.match(/encoding\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i) ||
    head.match(/charset\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i);
  if (decl) {
    const v = decl[1].toLowerCase().replace(/[^a-z0-9]/g, '');
    if (v.includes('utf8')) return 'UTF-8';
    if (v.includes('utf16')) return 'UTF-16';
    if (v.includes('1258') || v.includes('windows1258') || v.includes('cp1258') || v === 'viscii') {
      return 'Windows-1258';
    }
    if (
      v.includes('shiftjis') ||
      v.includes('sjis') ||
      v.includes('cp932') ||
      v.includes('ms932') ||
      v.includes('windows31j') ||
      v.includes('932')
    ) {
      return 'CP932';
    }
  }
  void filePathHint;
  const utf8Text = iconv.decode(Buffer.from(bytes), 'utf8');
  const utf8Repl = countReplChars(utf8Text);
  const utf8Ok = isWellFormedUtf8(bytes) && utf8Repl === 0;
  const utf8Score = scoreReadable(utf8Text);
  const cpScore = scoreReadable(iconv.decode(Buffer.from(bytes), 'cp932'));
  const vnScore = scoreReadable(iconv.decode(Buffer.from(bytes), 'win1258'));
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

function detectFormat(content, filePath = '') {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  if (['js', 'jsx', 'ts', 'tsx', 'py', 'cs', 'aspx'].includes(ext)) return 'code';
  if (ext === 'json') return 'json';
  if (['yml', 'yaml'].includes(ext)) return 'yaml';
  if (['xml', 'xsl', 'xslt', 'html'].includes(ext)) return 'xml';
  if (['csv', 'tsv'].includes(ext)) return 'csv';
  if (['mmd', 'mermaid'].includes(ext)) return 'mermaid';
  const trimmed = content.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {}
  }
  if (trimmed.startsWith('<?xml') || (trimmed.startsWith('<') && trimmed.includes('>'))) return 'xml';
  if (trimmed.startsWith('---') || /^\w+:\s/m.test(trimmed)) return 'yaml';
  if (/^(graph|flowchart|sequenceDiagram)/m.test(trimmed)) return 'mermaid';
  if (/function\s|class\s|def\s/.test(trimmed)) return 'code';
  if (trimmed.includes(',') && trimmed.includes('\n')) return 'csv';
  return 'custom';
}

async function main() {
  console.log('\n=== Format Detection ===');
  const formatCases = [
    ['data.json', 'json'],
    ['config.yaml', 'yaml'],
    ['feed.xml', 'xml'],
    ['data.csv', 'csv'],
    ['script.js', 'code'],
    ['diagram.mermaid', 'mermaid'],
    ['custom.txt', 'custom'],
  ];

  for (const [file, expected] of formatCases) {
    const content = fs.readFileSync(path.join(fixtures, file), 'utf-8');
    const got = detectFormat(content, file);
    assert(got === expected, `${file} -> ${expected} (got ${got})`);
  }

  console.log('\n=== Parse Smoke ===');
  {
    const json = JSON.parse(fs.readFileSync(path.join(fixtures, 'data.json'), 'utf-8'));
    assert(Array.isArray(json.users) && json.users.length === 2, 'JSON users array length 2');
  }
  {
    const yml = yaml.load(fs.readFileSync(path.join(fixtures, 'config.yaml'), 'utf-8'));
    assert(yml.database?.port === 5432, 'YAML database.port === 5432');
  }
  {
    const xml = await parseStringPromise(fs.readFileSync(path.join(fixtures, 'feed.xml'), 'utf-8'), {
      explicitArray: false,
    });
    assert(xml.feed?.title === 'CodeMap Feed', 'XML feed.title');
  }
  {
    const csv = Papa.parse(fs.readFileSync(path.join(fixtures, 'data.csv'), 'utf-8'), {
      header: true,
      skipEmptyLines: true,
    });
    assert(csv.data.length === 3, 'CSV 3 rows');
  }

  console.log('\n=== Encoding Detection ===');
  {
    const utf8 = fs.readFileSync(path.join(fixtures, 'data.json'));
    assert(detectEncoding(new Uint8Array(utf8), 'data.json') === 'UTF-8', 'data.json -> UTF-8');
  }
  {
    const sjisPath = path.join(fixtures, 'japanese_sjis.txt');
    if (fs.existsSync(sjisPath)) {
      const buf = fs.readFileSync(sjisPath);
      const enc = detectEncoding(new Uint8Array(buf), 'japanese_sjis.txt');
      assert(enc === 'CP932', `japanese_sjis.txt (no charset) -> CP932 (got ${enc})`);
      const text = iconv.decode(buf, 'cp932');
      const hasJP =
        text.includes('\u30c6\u30b9\u30c8') ||
        text.includes('\u65e5\u672c\u8a9e') ||
        text.includes('\u7530\u4e2d');
      assert(hasJP, `CP932 decode shows Japanese for japanese_sjis.txt (len=${text.length})`);
    } else {
      assert(false, 'japanese_sjis.txt missing');
    }
  }
  {
    const utf16Path = path.join(fixtures, 'utf16_test.txt');
    if (fs.existsSync(utf16Path)) {
      const buf = fs.readFileSync(utf16Path);
      const enc = detectEncoding(new Uint8Array(buf), 'utf16_test.txt');
      assert(enc === 'UTF-16', `utf16_test.txt -> UTF-16 (got ${enc})`);
    } else {
      assert(false, 'utf16_test.txt missing');
    }
  }
  {
    const aspxPath = path.join(fixtures, '4204', 'product_left_result.aspx');
    if (fs.existsSync(aspxPath)) {
      const buf = fs.readFileSync(aspxPath);
      const enc = detectEncoding(new Uint8Array(buf), aspxPath);
      assert(enc === 'CP932', `4204 aspx (no charset) -> CP932 (got ${enc})`);
      const text = iconv.decode(buf, enc === 'CP932' ? 'cp932' : 'utf8');
      assert(text.includes('\u30d5\u30ea\u30fc'), '4204 aspx decoded text contains freegana');
    } else {
      assert(false, '4204/product_left_result.aspx missing');
    }
  }
  {
    const declared = Buffer.from('<?xml version="1.0" encoding="Shift_JIS"?><root/>', 'utf8');
    assert(detectEncoding(new Uint8Array(declared), 'x.xml') === 'CP932', 'declared Shift_JIS -> CP932');
  }
  {
    const vnUtf8 = 'Xin ch\u00e0o th\u1ebf gi\u1edbi, Nguy\u1ec5n V\u0103n A';
    const utf8 = Buffer.from(vnUtf8, 'utf8');
    assert(detectEncoding(new Uint8Array(utf8), 'vn.txt') === 'UTF-8', 'Vietnamese UTF-8 stays UTF-8');
    const decoded = iconv.decode(utf8, 'utf8');
    assert(decoded.includes('Nguy\u1ec5n') && decoded.includes('ch\u00e0o'), 'Vietnamese UTF-8 displays correctly');
    const vnLegacy = 'Xin ch\u00e0o V\u0103n';
    const win1258 = iconv.encode(vnLegacy, 'win1258');
    const enc = detectEncoding(new Uint8Array(win1258), 'vn-1258.txt');
    assert(enc === 'Windows-1258', `Vietnamese Windows-1258 detected (got ${enc})`);
    const text1258 = iconv.decode(win1258, 'win1258');
    assert(text1258.includes('ch\u00e0o') && text1258.includes('V\u0103n'), 'Windows-1258 Vietnamese displays correctly');
  }
  {
    const got = detectFormat('<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"/>', 'style.xsl');
    assert(got === 'xml', `style.xsl -> xml (got ${got})`);
  }

  console.log(`\n=== Result: ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
