const fs = require('fs');
const path = require('path');
const pngToIco = require('png-to-ico').default;
const { PNG } = require('pngjs');

function isLightNeutral(r, g, b, a) {
  if (a === 0) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const brightness = (r + g + b) / 3;
  const saturation = max - min;
  return brightness >= 232 && saturation <= 18;
}

function makeBackgroundTransparent(pngPath) {
  const input = fs.readFileSync(pngPath);
  const png = PNG.sync.read(input);
  const { width, height, data } = png;
  const visited = new Uint8Array(width * height);
  const queue = [];

  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const idx = y * width + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    const off = idx * 4;
    if (!isLightNeutral(data[off], data[off + 1], data[off + 2], data[off + 3])) return;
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

  let changed = false;
  for (let i = 0; i < queue.length; i++) {
    const idx = queue[i];
    const x = idx % width;
    const y = Math.floor(idx / width);
    const off = idx * 4;
    if (data[off + 3] !== 0) {
      data[off + 3] = 0;
      changed = true;
    }
    push(x - 1, y);
    push(x + 1, y);
    push(x, y - 1);
    push(x, y + 1);
  }

  if (changed) {
    fs.writeFileSync(pngPath, PNG.sync.write(png));
    console.log('Removed light background from assets/icon.png');
  } else {
    console.log('icon.png background already looks transparent');
  }
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const pngPath = path.join(root, 'assets', 'icon.png');
  const icoPath = path.join(root, 'assets', 'icon.ico');

  if (!fs.existsSync(pngPath)) {
    throw new Error(`Missing source icon: ${pngPath}`);
  }

  makeBackgroundTransparent(pngPath);

  const pngStat = fs.statSync(pngPath);
  const icoStat = fs.existsSync(icoPath) ? fs.statSync(icoPath) : null;
  if (icoStat && icoStat.mtimeMs >= pngStat.mtimeMs) {
    console.log('icon.ico is already up to date');
    return;
  }

  const buffer = await pngToIco(pngPath);
  fs.writeFileSync(icoPath, buffer);
  console.log(`Generated ${path.relative(root, icoPath)} from assets/icon.png`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
