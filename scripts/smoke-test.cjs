/**
 * Smoke tests for format detection + encoding (no Electron UI).
 * Run: node scripts/smoke-test.cjs
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { parseStringPromise } = require('xml2js');
const Papa = require('papaparse');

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

function detectEncoding(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'UTF-8';
  if (bytes.length >= 2) {
    if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return 'UTF-16';
  }
  let sjisHits = 0;
  let utf8Hits = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 0xc2 && b <= 0xf4) utf8Hits++;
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
    assert(got === expected, `${file} → ${expected} (got ${got})`);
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
    assert(detectEncoding(new Uint8Array(utf8)) === 'UTF-8', 'data.json → UTF-8');
  }
  {
    const sjisPath = path.join(fixtures, 'japanese_sjis.txt');
    if (fs.existsSync(sjisPath)) {
      const buf = fs.readFileSync(sjisPath);
      const enc = detectEncoding(new Uint8Array(buf));
      assert(enc === 'Shift_JIS', `japanese_sjis.txt → Shift_JIS (got ${enc})`);
      const text = new TextDecoder('shift_jis').decode(buf);
      // Avoid source-file encoding issues: check via code points / known substrings in UTF-8 escapes
      const hasJP =
        text.includes('\u30c6\u30b9\u30c8') || // テスト
        text.includes('\u65e5\u672c\u8a9e') || // 日本語
        text.includes('\u7530\u4e2d'); // 田中
      assert(hasJP, `Shift_JIS decodes Japanese (len=${text.length})`);
    } else {
      assert(false, 'japanese_sjis.txt missing');
    }
  }
  {
    const utf16Path = path.join(fixtures, 'utf16_test.txt');
    if (fs.existsSync(utf16Path)) {
      const buf = fs.readFileSync(utf16Path);
      const enc = detectEncoding(new Uint8Array(buf));
      assert(enc === 'UTF-16', `utf16_test.txt → UTF-16 (got ${enc})`);
    } else {
      assert(false, 'utf16_test.txt missing');
    }
  }

  console.log(`\n=== Result: ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
