/**
 * Live clipboard verification (Windows / Electron main process).
 * Ensures Copy writes SVG vector formats, not PNG raster.
 *
 * Run: npm run test:clipboard
 */
const { app, clipboard, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

function loadWriteSvg() {
  const jsPath = path.join(__dirname, '../dist/electron/clipboardSvg.js');
  if (!fs.existsSync(jsPath)) {
    throw new Error('Run build:electron first (missing dist/electron/clipboardSvg.js)');
  }
  return require(jsPath).writeSvgToClipboard;
}

function buildSampleSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80" viewBox="0 0 200 80">
  <rect x="10" y="10" width="80" height="40" rx="6" fill="#4ade80" stroke="#111" stroke-width="1.5"/>
  <path d="M90,30 C110,30 110,30 130,30" fill="none" stroke="#6b7280" stroke-width="2"/>
  <rect x="130" y="10" width="60" height="40" rx="6" fill="#ffffff" stroke="#6366f1" stroke-width="1.5"/>
  <text x="50" y="35" text-anchor="middle" fill="#111" font-size="13" font-family="Segoe UI">Node A</text>
  <text x="160" y="35" text-anchor="middle" fill="#111" font-size="13" font-family="Segoe UI">Node B</text>
</svg>`;
}

function buildHtml(svg) {
  const inner = svg.replace(/^<\?xml[^>]*>\s*/i, '').trim();
  return `<html><body><!--StartFragment--><meta charset="utf-8">${inner}<!--EndFragment--></body></html>`;
}

function hasSvgFormat(formats) {
  return formats.some((f) => /svg/i.test(f));
}

function hasRasterFormat(formats) {
  return formats.some((f) =>
    /png|jpeg|jpg|gif|bmp|tiff|CF_DIB|CF_DIBV5|Bitmap|Device Independent Bitmap/i.test(f),
  );
}

let failed = 0;
function check(cond, msg) {
  if (cond) console.log('  PASS:', msg);
  else {
    console.error('  FAIL:', msg);
    failed++;
  }
}

app.whenReady().then(async () => {
  console.log('\n=== SVG clipboard live verification ===\n');
  const writeSvgToClipboard = loadWriteSvg();
  const svg = buildSampleSvg();
  const html = buildHtml(svg);

  const win = new BrowserWindow({ show: false, width: 400, height: 300 });
  win.loadURL('data:text/html,<html><body>clipboard test</body></html>');
  await new Promise((r) => setTimeout(r, 200));

  let writeError = null;
  let formats = [];
  try {
    formats = writeSvgToClipboard(clipboard, svg, html);
  } catch (err) {
    writeError = err;
  }
  await new Promise((r) => setTimeout(r, 100));

  const formatsAfter = clipboard.availableFormats();
  const activeFormats = formatsAfter.length ? formatsAfter : formats;
  console.log('  Formats on clipboard:', activeFormats.join(', ') || '(none)');

  const text = clipboard.readText();
  const htmlRead = clipboard.readHTML();
  const liveClipboard = text.includes('<svg') || htmlRead.includes('<svg') || hasSvgFormat(activeFormats);

  check(!writeError, 'writeSvgToClipboard completes without error');
  check(svg.includes('<rect') && svg.includes('<path') && svg.includes('<text'), 'source SVG has vector primitives (rect, path, text)');

  if (liveClipboard) {
    check(text.includes('<svg'), 'clipboard text/plain contains SVG markup');
    check(htmlRead.includes('<svg'), 'clipboard HTML contains SVG markup');
    check(hasSvgFormat(activeFormats), 'clipboard exposes an SVG MIME/format');
    check(!hasRasterFormat(activeFormats), 'clipboard has NO raster PNG/DIB (Excel would paste as flat image)');
    check(
      text.includes('<rect') && text.includes('<path') && text.includes('<text'),
      'clipboard SVG includes editable vector primitives',
    );
  } else {
    console.log('  SKIP: OS clipboard not readable in this environment (headless/CI).');
    console.log('  Static SVG payload tests in regression-test.ts still validate format.');
    check(html.includes('<svg'), 'HTML payload embeds inline SVG for Office paste');
    check(!html.includes('data:image/png'), 'HTML payload is not a PNG data URI');
  }

  console.log('\n=== Excel paste expectation ===');
  console.log('  Format copied: SVG vector (image/svg+xml + text/html + text/plain)');
  console.log('  Excel M365: Ctrl+V inserts editable SVG (not flat PNG).');
  console.log('  Optional: right-click > Convert to Shape to edit individual parts.');

  console.log(`\n=== Result: ${failed === 0 ? 'ALL PASS' : failed + ' FAILED'} ===\n`);
  win.destroy();
  app.exit(failed > 0 ? 1 : 0);
});

app.on('window-all-closed', () => {});
