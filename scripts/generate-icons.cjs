/**
 * Generate CodeMap app icon: Google Maps?style pin (bright, large) + diamond-white "C".
 * Writes assets/icon.png, assets/icon.ico, assets/icon.svg (transparent background).
 */
const fs = require('fs');
const path = require('path');
const pngToIco = require('png-to-ico').default;
const { PNG } = require('pngjs');

const SIZE = 512;

// Google Maps brand-inspired quadrant colors (brighter)
const BLUE = { r: 66, g: 133, b: 244, a: 255 }; // #4285F4
const RED = { r: 234, g: 67, b: 53, a: 255 }; // #EA4335
const YELLOW = { r: 251, g: 188, b: 5, a: 255 }; // #FBBC05
const GREEN = { r: 52, g: 168, b: 83, a: 255 }; // #34A853
const WHITE = { r: 255, g: 255, b: 255, a: 255 };
const DIAMOND = { r: 255, g: 255, b: 255, a: 255 };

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
  if (d <= r - 0.7) return 1;
  if (d >= r + 0.7) return 0;
  return Math.max(0, Math.min(1, (r + 0.7 - d) / 1.4));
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

/** Quadrant color like Google Maps pin icon (NW blue, NE red, SE yellow, SW green). */
function mapsQuadColor(px, py, cx, cy) {
  const dx = px - cx;
  const dy = py - cy;
  if (dx < 0 && dy < 0) return BLUE;
  if (dx >= 0 && dy < 0) return RED;
  if (dx >= 0 && dy >= 0) return YELLOW;
  return GREEN;
}

function brighten(c, factor) {
  return {
    r: Math.min(255, Math.round(c.r * factor + (255 - 255 * factor) * 0.15)),
    g: Math.min(255, Math.round(c.g * factor + (255 - 255 * factor) * 0.15)),
    b: Math.min(255, Math.round(c.b * factor + (255 - 255 * factor) * 0.15)),
    a: c.a,
  };
}

/**
 * Large Google Maps?style pin filling the canvas + diamond-white "C".
 */
function drawLogo(size) {
  const png = new PNG({ width: size, height: size });
  png.data.fill(0);
  const data = png.data;
  const w = size;

  // Fill most of the canvas (larger than before)
  const cx = size / 2;
  const headCy = size * 0.38;
  const headR = size * 0.34;
  const tipY = size * 0.97;
  const tipWidth = size * 0.07;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let inside = false;

      const dHead = dist(px, py, cx, headCy);
      if (dHead <= headR) inside = true;

      if (py >= headCy && py <= tipY) {
        const t = (py - headCy) / (tipY - headCy);
        // Smooth taper: stay wide near head, sharp tip (Maps pin silhouette)
        const half = tipWidth + (headR * 0.98 - tipWidth) * Math.pow(1 - t, 1.65);
        if (Math.abs(px - cx) <= half) inside = true;
      }

      if (!inside) continue;

      let cov = 1;
      if (py >= headCy && py <= tipY && dHead > headR * 0.55) {
        const t = (py - headCy) / (tipY - headCy);
        const half = tipWidth + (headR * 0.98 - tipWidth) * Math.pow(1 - t, 1.65);
        const edge = half - Math.abs(px - cx);
        if (edge < 1.4) cov = Math.max(0, edge / 1.4);
      } else if (dHead > headR - 1.3) {
        cov = Math.max(0, (headR + 0.35 - dHead) / 1.65);
      }

      let c = mapsQuadColor(px, py, cx, headCy);
      // Tip region blends toward red (classic Maps marker tip)
      if (py > headCy + headR * 0.35) {
        const tipT = Math.min(1, (py - (headCy + headR * 0.35)) / (tipY - headCy - headR * 0.35));
        c = {
          r: Math.round(c.r * (1 - tipT) + RED.r * tipT),
          g: Math.round(c.g * (1 - tipT) + RED.g * tipT),
          b: Math.round(c.b * (1 - tipT) + RED.b * tipT),
          a: 255,
        };
      }
      // Soft top highlight
      const hi = 1.08 + 0.1 * Math.max(0, (headCy - py) / headR);
      c = brighten(c, Math.min(1.18, hi));
      setPx(data, w, x, y, c, cov);
    }
  }

  // Bright inner well (dark enough so diamond-white C pops ? Maps pin center)
  const discR = headR * 0.50;
  drawFilledCircle(data, w, cx, headCy, discR + 4, { r: 255, g: 255, b: 255, a: 55 });
  drawFilledCircle(data, w, cx, headCy, discR, { r: 26, g: 115, b: 232, a: 255 }); // Maps blue well
  drawFilledCircle(data, w, cx, headCy, discR * 0.92, { r: 18, g: 90, b: 200, a: 255 });

  // Soft rim highlight
  for (let y = Math.floor(headCy - discR - 2); y <= Math.ceil(headCy + discR + 2); y++) {
    for (let x = Math.floor(cx - discR - 2); x <= Math.ceil(cx + discR + 2); x++) {
      const d = dist(x + 0.5, y + 0.5, cx, headCy);
      if (d > discR - 5 && d <= discR) {
        const a = ((d - (discR - 5)) / 5) * 0.35;
        setPx(data, w, x, y, { r: 255, g: 255, b: 255, a: 255 }, a);
      }
    }
  }

  // Large diamond-white "C"
  const cR = headR * 0.28;
  const cThick = headR * 0.155;
  const openStart = (-48 * Math.PI) / 180;
  const openEnd = (48 * Math.PI) / 180;

  for (let y = Math.floor(headCy - cR - cThick - 3); y <= Math.ceil(headCy + cR + cThick + 3); y++) {
    for (let x = Math.floor(cx - cR - cThick - 3); x <= Math.ceil(cx + cR + cThick + 3); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - headCy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < cR - cThick * 0.55 || d > cR + cThick * 0.55) continue;
      const ang = Math.atan2(dy, dx);
      if (ang > openStart && ang < openEnd) continue;

      const radial = 1 - Math.abs(d - cR) / (cThick * 0.55);
      const angEdge =
        ang > openStart - 0.14 && ang < openStart
          ? (openStart - ang) / 0.14
          : ang < openEnd + 0.14 && ang > openEnd
            ? (ang - openEnd) / 0.14
            : 1;
      const cov = Math.max(0, Math.min(1, radial * angEdge));

      const facet = 0.9 + 0.1 * Math.max(0, (-dx * 0.35 - dy * 0.7) / cR + 0.55);
      const col = {
        r: Math.min(255, Math.round(245 * facet + 10)),
        g: Math.min(255, Math.round(250 * facet + 5)),
        b: 255,
        a: 255,
      };
      const core = Math.abs(d - cR) < cThick * 0.28;
      setPx(data, w, x, y, core ? DIAMOND : col, cov);
    }
  }

  const termR = cThick * 0.55;
  drawFilledCircle(data, w, cx + Math.cos(openStart) * cR, headCy + Math.sin(openStart) * cR, termR, DIAMOND);
  drawFilledCircle(data, w, cx + Math.cos(openEnd) * cR, headCy + Math.sin(openEnd) * cR, termR, DIAMOND);

  // Specular glint on pin head
  drawFilledCircle(data, w, cx - headR * 0.22, headCy - headR * 0.28, headR * 0.09, {
    r: 255,
    g: 255,
    b: 255,
    a: 120,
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
  console.log('Wrote assets/icon.png (Maps-style pin + diamond C)');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="tip" x1="50%" y1="40%" x2="50%" y2="100%">
      <stop offset="0%" stop-color="#EA4335" stop-opacity="0"/>
      <stop offset="100%" stop-color="#EA4335"/>
    </linearGradient>
    <clipPath id="pin">
      <path d="M256 18c-98 0-178 80-178 178 0 128 178 298 178 298s178-170 178-298C434 98 354 18 256 18z"/>
    </clipPath>
  </defs>
  <g clip-path="url(#pin)">
    <rect x="78" y="18" width="178" height="178" fill="#4285F4"/>
    <rect x="256" y="18" width="178" height="178" fill="#EA4335"/>
    <rect x="78" y="196" width="178" height="300" fill="#34A853"/>
    <rect x="256" y="196" width="178" height="300" fill="#FBBC05"/>
    <rect x="78" y="280" width="356" height="250" fill="url(#tip)"/>
  </g>
  <path fill="none" stroke="#ffffff" stroke-opacity=".25" stroke-width="6"
        d="M256 18c-98 0-178 80-178 178 0 128 178 298 178 298s178-170 178-298C434 98 354 18 256 18z"/>
  <circle cx="256" cy="196" r="92" fill="#1A73E8"/>
  <circle cx="256" cy="196" r="84" fill="#1254BE"/>
  <path fill="none" stroke="#FFFFFF" stroke-width="44" stroke-linecap="round"
        d="M318 140c-34-34-90-34-124 0s-34 90 0 124 90 34 124 0"/>
</svg>
`;
  fs.writeFileSync(outSvg, svg);

  const buffer = await pngToIco(outPng);
  fs.writeFileSync(outIco, buffer);
  console.log('Generated assets/icon.ico');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
