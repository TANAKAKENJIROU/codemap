/**
 * Generate CodeMap app icon: large Google Maps?style pin + bold diamond-white "C".
 * Pin fills nearly the full canvas. Transparent background.
 */
const fs = require('fs');
const path = require('path');
const pngToIco = require('png-to-ico').default;
const { PNG } = require('pngjs');

const SIZE = 512;

const BLUE = { r: 66, g: 133, b: 244, a: 255 };
const RED = { r: 234, g: 67, b: 53, a: 255 };
const YELLOW = { r: 251, g: 188, b: 5, a: 255 };
const GREEN = { r: 52, g: 168, b: 83, a: 255 };
const WHITE = { r: 255, g: 255, b: 255, a: 255 };
const WELL = { r: 21, g: 101, b: 192, a: 255 };
const WELL_DEEP = { r: 13, g: 71, b: 161, a: 255 };

function setPx(data, w, x, y, c, alpha = 1) {
  if (x < 0 || y < 0 || x >= w || y >= w) return;
  const i = (Math.floor(y) * w + Math.floor(x)) * 4;
  const a = Math.max(0, Math.min(1, alpha)) * (c.a / 255);
  const oa = data[i + 3] / 255;
  const outA = a + oa * (1 - a);
  if (outA <= 0) return;
  data[i] = Math.round((c.r * a + data[i] * oa * (1 - a)) / outA);
  data[i + 1] = Math.round((c.g * a + data[i + 1] * oa * (1 - a)) / outA);
  data[i + 2] = Math.round((c.b * a + data[i + 2] * oa * (1 - a)) / outA);
  data[i + 3] = Math.round(outA * 255);
}

function dist(x, y, cx, cy) {
  const dx = x - cx;
  const dy = y - cy;
  return Math.sqrt(dx * dx + dy * dy);
}

function circleCover(px, py, cx, cy, r) {
  const d = dist(px + 0.5, py + 0.5, cx, cy);
  if (d <= r - 0.75) return 1;
  if (d >= r + 0.75) return 0;
  return Math.max(0, Math.min(1, (r + 0.75 - d) / 1.5));
}

function drawFilledCircle(data, w, cx, cy, r, color) {
  const x0 = Math.max(0, Math.floor(cx - r - 2));
  const x1 = Math.min(w - 1, Math.ceil(cx + r + 2));
  const y0 = Math.max(0, Math.floor(cy - r - 2));
  const y1 = Math.min(w - 1, Math.ceil(cy + r + 2));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cov = circleCover(x, y, cx, cy, r);
      if (cov > 0) setPx(data, w, x, y, color, cov);
    }
  }
}

function mapsQuadColor(px, py, cx, cy) {
  const dx = px - cx;
  const dy = py - cy;
  if (dx < 0 && dy < 0) return BLUE;
  if (dx >= 0 && dy < 0) return RED;
  if (dx >= 0 && dy >= 0) return YELLOW;
  return GREEN;
}

/**
 * Google Maps pin silhouette:
 * round head + continuous curved taper to a sharp tip (teardrop / drop inverted).
 * Nearly fills the 512 canvas.
 */
function pinHalfWidth(py, headCy, headR, tipY, tipW) {
  if (py <= headCy) {
    const dy = headCy - py;
    if (dy > headR) return -1;
    return Math.sqrt(Math.max(0, headR * headR - dy * dy));
  }
  if (py >= tipY) return -1;
  const t = (py - headCy) / (tipY - headCy);
  // Stay almost head-wide near equator, then accelerate taper (Maps look)
  const ease = Math.pow(t, 1.35);
  return tipW + (headR - tipW) * (1 - ease);
}

function drawLogo(size) {
  const png = new PNG({ width: size, height: size });
  png.data.fill(0);
  const data = png.data;
  const w = size;

  // Maximize pin in frame (tiny padding)
  const cx = size / 2;
  const headCy = size * 0.36;
  const headR = size * 0.38; // large head
  const tipY = size * 0.995;
  const tipW = size * 0.035;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const half = pinHalfWidth(py, headCy, headR, tipY, tipW);
      if (half < 0) continue;
      const edge = half - Math.abs(px - cx);
      if (edge < -0.9) continue;
      const cov = edge >= 0.9 ? 1 : Math.max(0, (edge + 0.9) / 1.8);

      let c = mapsQuadColor(px, py, cx, headCy);
      // Tip blends to classic Maps red
      if (py > headCy + headR * 0.25) {
        const tipT = Math.min(1, (py - (headCy + headR * 0.25)) / (tipY - headCy - headR * 0.25));
        const blend = Math.pow(tipT, 1.1);
        c = {
          r: Math.round(c.r * (1 - blend) + RED.r * blend),
          g: Math.round(c.g * (1 - blend) + RED.g * blend),
          b: Math.round(c.b * (1 - blend) + RED.b * blend),
          a: 255,
        };
      }
      // Brighten upper-left
      const hi = 1 + 0.12 * Math.max(0, (headCy - 20 - py) / headR) + 0.06 * Math.max(0, (cx - px) / headR);
      c = {
        r: Math.min(255, Math.round(c.r * Math.min(1.2, hi))),
        g: Math.min(255, Math.round(c.g * Math.min(1.2, hi))),
        b: Math.min(255, Math.round(c.b * Math.min(1.2, hi))),
        a: 255,
      };
      setPx(data, w, x, y, c, cov);
    }
  }

  // Inner well for C contrast
  const discR = headR * 0.52;
  drawFilledCircle(data, w, cx, headCy, discR + 5, { r: 255, g: 255, b: 255, a: 70 });
  drawFilledCircle(data, w, cx, headCy, discR, WELL);
  drawFilledCircle(data, w, cx, headCy, discR * 0.9, WELL_DEEP);

  // Bold thick diamond-white "C" (larger than before)
  const cR = headR * 0.34;
  const cThick = headR * 0.20; // bold stroke
  const openStart = (-42 * Math.PI) / 180;
  const openEnd = (42 * Math.PI) / 180;

  for (let y = Math.floor(headCy - cR - cThick - 4); y <= Math.ceil(headCy + cR + cThick + 4); y++) {
    for (let x = Math.floor(cx - cR - cThick - 4); x <= Math.ceil(cx + cR + cThick + 4); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - headCy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < cR - cThick * 0.55 || d > cR + cThick * 0.55) continue;
      const ang = Math.atan2(dy, dx);
      if (ang > openStart && ang < openEnd) continue;

      const radial = 1 - Math.abs(d - cR) / (cThick * 0.55);
      const angEdge =
        ang > openStart - 0.16 && ang < openStart
          ? (openStart - ang) / 0.16
          : ang < openEnd + 0.16 && ang > openEnd
            ? (ang - openEnd) / 0.16
            : 1;
      const cov = Math.max(0, Math.min(1, radial * angEdge));
      const facet = 0.88 + 0.12 * Math.max(0, (-dx * 0.3 - dy * 0.7) / cR + 0.5);
      const col = {
        r: Math.min(255, Math.round(240 * facet + 15)),
        g: Math.min(255, Math.round(248 * facet + 7)),
        b: 255,
        a: 255,
      };
      setPx(data, w, x, y, Math.abs(d - cR) < cThick * 0.3 ? WHITE : col, cov);
    }
  }

  // Rounded bold terminals
  const termR = cThick * 0.58;
  drawFilledCircle(data, w, cx + Math.cos(openStart) * cR, headCy + Math.sin(openStart) * cR, termR, WHITE);
  drawFilledCircle(data, w, cx + Math.cos(openEnd) * cR, headCy + Math.sin(openEnd) * cR, termR, WHITE);

  // Specular
  drawFilledCircle(data, w, cx - headR * 0.25, headCy - headR * 0.3, headR * 0.1, {
    r: 255,
    g: 255,
    b: 255,
    a: 130,
  });

  return png;
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const outPng = path.join(root, 'assets', 'icon.png');
  const outIco = path.join(root, 'assets', 'icon.ico');
  const outSvg = path.join(root, 'assets', 'icon.svg');

  const png = drawLogo(SIZE);
  fs.writeFileSync(outPng, PNG.sync.write(png));
  console.log('Wrote assets/icon.png (max Maps pin + bold C)');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <clipPath id="pin"><path d="M256 8C148 8 60 96 60 204c0 140 196 300 196 300s196-160 196-300C452 96 364 8 256 8z"/></clipPath>
  </defs>
  <g clip-path="url(#pin)">
    <rect x="60" y="8" width="196" height="196" fill="#4285F4"/>
    <rect x="256" y="8" width="196" height="196" fill="#EA4335"/>
    <rect x="60" y="204" width="196" height="308" fill="#34A853"/>
    <rect x="256" y="204" width="196" height="308" fill="#FBBC05"/>
    <rect x="60" y="300" width="392" height="220" fill="#EA4335" opacity=".85"/>
  </g>
  <circle cx="256" cy="184" r="100" fill="#1565C0"/>
  <circle cx="256" cy="184" r="90" fill="#0D47A1"/>
  <path fill="none" stroke="#FFFFFF" stroke-width="52" stroke-linecap="round"
        d="M330 118c-40-40-106-40-146 0s-40 106 0 146 106 40 146 0"/>
</svg>
`;
  fs.writeFileSync(outSvg, svg);

  fs.writeFileSync(outIco, await pngToIco(outPng));
  console.log('Generated assets/icon.ico');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
