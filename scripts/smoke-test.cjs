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
  // No declaration Å® UTF-8 (user can override in UI)
  void filePathHint;
  return 'UTF-8';
}

function detectFormat(content, filePath = '') {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  if (['js', 'jsx', 'ts', 'tsx', 'py', 'cs', 'aspx'].includes(ext)) return 'code';
  if (ext === 'json') return 'json';
  if (['yml', 'yaml'].includes(ext)) return 'yaml';
  if (['xml', 'html'].includes(ext)) return 'xml';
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
    assert(got === expected, `${file} Å® ${expected} (got ${got})`);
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
    assert(detectEncoding(new Uint8Array(utf8), 'data.json') === 'UTF-8', 'data.json Å® UTF-8');
  }
  {
    const sjisPath = path.join(fixtures, 'japanese_sjis.txt');
    if (fs.existsSync(sjisPath)) {
      const buf = fs.readFileSync(sjisPath);
      const enc = detectEncoding(new Uint8Array(buf), 'japanese_sjis.txt');
      assert(enc === 'UTF-8', `japanese_sjis.txt (no charset) Å® UTF-8 (got ${enc})`);
      const text = iconv.decode(buf, 'cp932');
      const hasJP =
        text.includes('\u30c6\u30b9\u30c8') ||
        text.includes('\u65e5\u672c\u8a9e') ||
        text.includes('\u7530\u4e2d');
      assert(hasJP, `CP932 decode still works for japanese_sjis.txt (len=${text.length})`);
    } else {
      assert(false, 'japanese_sjis.txt missing');
    }
  }
  {
    const utf16Path = path.join(fixtures, 'utf16_test.txt');
    if (fs.existsSync(utf16Path)) {
      const buf = fs.readFileSync(utf16Path);
      const enc = detectEncoding(new Uint8Array(buf), 'utf16_test.txt');
      assert(enc === 'UTF-16', `utf16_test.txt Å® UTF-16 (got ${enc})`);
    } else {
      assert(false, 'utf16_test.txt missing');
    }
  }
  {
    const aspxPath = path.join(fixtures, '4204', 'product_left_result.aspx');
    if (fs.existsSync(aspxPath)) {
      const buf = fs.readFileSync(aspxPath);
      const enc = detectEncoding(new Uint8Array(buf), aspxPath);
      assert(enc === 'UTF-8', `4204 aspx (no charset) Å® UTF-8 (got ${enc})`);
      const text = iconv.decode(buf, 'cp932');
      assert(text.includes('\u30d5\u30ea\u30fc'), '4204 aspx CP932-decode contains ÉtÉäÅ[');
    } else {
      assert(false, '4204/product_left_result.aspx missing');
    }
  }
  {
    const declared = Buffer.from('<?xml version="1.0" encoding="Shift_JIS"?><root/>', 'utf8');
    assert(detectEncoding(new Uint8Array(declared), 'x.xml') === 'CP932', 'declared Shift_JIS Å® CP932');
  }

  console.log(`\n=== Result: ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
