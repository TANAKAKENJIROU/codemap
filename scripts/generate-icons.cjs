const fs = require('fs');
const path = require('path');
const jpeg = require('jpeg-js');
const pngToIco = require('png-to-ico').default;
const { PNG } = require('pngjs');

function isBackgroundPixel(r, g, b, a) {
  if (a === 0) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const brightness = (r + g + b) / 3;
  const saturation = max - min;
  // Logo.jpg sits on light grey / off-white; also clear soft floor shadow.
  return brightness >= 175 && saturation <= 28;
}

function removeBackground(png) {
  const { width, height, data } = png;
  const visited = new Uint8Array(width * height);
  const queue = [];

  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const idx = y * width + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    const off = idx * 4;
    if (!isBackgroundPixel(data[off], data[off + 1], data[off + 2], data[off + 3])) return;
    queue.push(idx);
  };

  for (let x = 0; x < width; x++) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    push(0, y);
    push(width - 1, y);
  }

  let changed = 0;
  for (let i = 0; i < queue.length; i++) {
    const idx = queue[i];
    const x = idx % width;
    const y = Math.floor(idx / width);
    const off = idx * 4;
    if (data[off + 3] !== 0) {
      data[off + 3] = 0;
      changed++;
    }
    push(x - 1, y);
    push(x + 1, y);
    push(x, y - 1);
    push(x, y + 1);
  }
  return changed;
}

function jpgToPng(jpgPath) {
  const raw = fs.readFileSync(jpgPath);
  const decoded = jpeg.decode(raw, { useTArray: true, formatAsRGBA: true });
  const png = new PNG({ width: decoded.width, height: decoded.height });
  png.data = Buffer.from(decoded.data);
  return png;
}

function loadSourcePng(pngPath) {
  return PNG.sync.read(fs.readFileSync(pngPath));
}

function resolveLogoSource(root) {
  const candidates = [
    path.join(root, 'assets', 'Logo.jpg'),
    path.join(root, 'assets', 'logo.jpg'),
    path.join(root, 'assets', 'LOGO.jpg'),
    path.join(root, 'assets', 'icon.png'),
    path.join(root, 'assets', 'Icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const outPng = path.join(root, 'assets', 'icon.png');
  const outIco = path.join(root, 'assets', 'icon.ico');
  const source = resolveLogoSource(root);
  if (!source) {
    throw new Error('Missing logo source (expected assets/Logo.jpg)');
  }

  const ext = path.extname(source).toLowerCase();
  let png = ext === '.jpg' || ext === '.jpeg' ? jpgToPng(source) : loadSourcePng(source);
  const cleared = removeBackground(png);
  fs.writeFileSync(outPng, PNG.sync.write(png));
  console.log(
    `Wrote assets/icon.png from ${path.relative(root, source)}` +
      (cleared ? ` (cleared ${cleared} background pixels)` : ' (background already clean)'),
  );

  const buffer = await pngToIco(outPng);
  fs.writeFileSync(outIco, buffer);
  console.log('Generated assets/icon.ico');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
