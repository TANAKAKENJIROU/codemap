/**
 * CodeMap icon: larger map-pin balloon + boxed </> basket.
 * Brighter Maps-inspired colors (blue/red/yellow/green) + cyan C glow.
 * Transparent PNG + ICO (512 source; electron-builder scales for .exe).
 */
const fs = require('fs');
const path = require('path');
const pngToIco = require('png-to-ico').default;
const { PNG } = require('pngjs');

const SIZE = 512;

// Brighter palette (Maps-like + previous v3.2.21 accents)
const BLUE = { r: 66, g: 133, b: 244, a: 255 };
const RED = { r: 234, g: 67, b: 53, a: 255 };
const YELLOW = { r: 251, g: 188, b: 5, a: 255 };
const GREEN = { r: 52, g: 168, b: 83, a: 255 };
const NAVY = { r: 26, g: 115, b: 232, a: 255 };
const WELL = { r: 18, g: 90, b: 200, a: 255 };
const WELL_DEEP = { r: 13, g: 71, b: 161, a: 255 };
const CYAN = { r: 120, g: 240, b: 255, a: 255 };
const GOLD = { r: 255, g: 200, b: 60, a: 255 };
const SILVER = { r: 230, g: 236, b: 245, a: 255 };
const WHITE = { r: 255, g: 255, b: 255, a: 255 };
const BASKET_FILL = { r: 30, g: 70, b: 150, a: 255 };
const BASKET_WALL = { r: 55, g: 120, b: 220, a: 255 };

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
  return Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
}

function circleCover(px, py, cx, cy, r) {
  const d = dist(px + 0.5, py + 0.5, cx, cy);
  if (d <= r - 0.7) return 1;
  if (d >= r + 0.7) return 0;
  return Math.max(0, Math.min(1, (r + 0.7 - d) / 1.4));
}

function drawFilledCircle(data, w, cx, cy, r, color) {
  for (let y = Math.max(0, Math.floor(cy - r - 2)); y <= Math.min(w - 1, Math.ceil(cy + r + 2)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r - 2)); x <= Math.min(w - 1, Math.ceil(cx + r + 2)); x++) {
      const cov = circleCover(x, y, cx, cy, r);
      if (cov > 0) setPx(data, w, x, y, color, cov);
    }
  }
}

function lerpColor(a, b, t) {
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
    a: 255,
  };
}

function mapsQuad(px, py, cx, cy) {
  const dx = px - cx;
  const dy = py - cy;
  if (dx < 0 && dy < 0) return BLUE;
  if (dx >= 0 && dy < 0) return RED;
  if (dx >= 0 && dy >= 0) return YELLOW;
  return GREEN;
}

function pinHalfWidth(py, headCy, headR, tipY, tipW) {
  if (py < headCy - headR) return -1;
  if (py <= headCy) {
    const dy = headCy - py;
    if (dy > headR) return -1;
    return Math.sqrt(Math.max(0, headR * headR - dy * dy));
  }
  if (py >= tipY) return -1;
  const t = (py - headCy) / (tipY - headCy);
  return tipW + (headR - tipW) * (1 - Math.pow(t, 1.4));
}

function drawThickStroke(data, w, x0, y0, x1, y1, thickness, color) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const steps = Math.ceil(len);
  const nx = -dy / len;
  const ny = dx / len;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + dx * t;
    const y = y0 + dy * t;
    for (let k = -thickness; k <= thickness; k++) {
      setPx(data, w, x + nx * k * 0.55, y + ny * k * 0.55, color, 1);
    }
  }
}

function drawLogo(size) {
  const png = new PNG({ width: size, height: size });
  png.data.fill(0);
  const data = png.data;
  const w = size;

  const cx = size / 2;
  // Slightly larger balloon in frame
  const headCy = size * 0.30;
  const headR = size * 0.33;
  const tipY = size * 0.64;
  const tipW = size * 0.038;

  // Balloon / map-pin
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const half = pinHalfWidth(py, headCy, headR, tipY, tipW);
      if (half < 0) continue;
      const edge = half - Math.abs(px - cx);
      if (edge < -1) continue;
      const cov = edge >= 1 ? 1 : Math.max(0, (edge + 1) / 2);

      let c = mapsQuad(px, py, cx, headCy);
      if (py > headCy + headR * 0.2) {
        const tipT = Math.min(1, (py - (headCy + headR * 0.2)) / (tipY - headCy - headR * 0.2));
        c = lerpColor(c, RED, Math.pow(tipT, 1.05) * 0.85);
      }
      const hi = Math.max(0, 1 - dist(px, py, cx - headR * 0.32, headCy - headR * 0.32) / (headR * 0.5));
      if (hi > 0) c = lerpColor(c, WHITE, hi * 0.35);
      // Brighten overall
      c = { r: Math.min(255, c.r + 12), g: Math.min(255, c.g + 10), b: Math.min(255, c.b + 8), a: 255 };
      setPx(data, w, x, y, c, cov);
      if (edge >= -0.4 && edge < 3.0) {
        setPx(data, w, x, y, WHITE, Math.max(0, 1 - Math.abs(edge - 1.1) / 2.0) * 0.95);
      }
    }
  }

  // Center well + cyan C
  const wellR = headR * 0.50;
  drawFilledCircle(data, w, cx, headCy, wellR + 8, { r: CYAN.r, g: CYAN.g, b: CYAN.b, a: 70 });
  drawFilledCircle(data, w, cx, headCy, wellR, WELL);
  drawFilledCircle(data, w, cx, headCy, wellR * 0.9, WELL_DEEP);
  drawFilledCircle(data, w, cx, headCy, wellR * 0.4, { r: 60, g: 200, b: 240, a: 80 });

  const cR = headR * 0.30;
  const cThick = headR * 0.17;
  const openStart = (-40 * Math.PI) / 180;
  const openEnd = (40 * Math.PI) / 180;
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
        ang > openStart - 0.14 && ang < openStart
          ? (openStart - ang) / 0.14
          : ang < openEnd + 0.14 && ang > openEnd
            ? (ang - openEnd) / 0.14
            : 1;
      const cov = Math.max(0, Math.min(1, radial * angEdge));
      const core = Math.abs(d - cR) < cThick * 0.28;
      setPx(data, w, x, y, core ? WHITE : CYAN, cov);
    }
  }
  drawFilledCircle(data, w, cx + Math.cos(openStart) * cR, headCy + Math.sin(openStart) * cR, cThick * 0.55, GOLD);
  drawFilledCircle(data, w, cx + Math.cos(openEnd) * cR, headCy + Math.sin(openEnd) * cR, cThick * 0.55, WHITE);
  drawFilledCircle(data, w, cx - headR * 0.25, headCy - headR * 0.28, headR * 0.09, { r: 255, g: 255, b: 255, a: 150 });

  // Suspension cords
  const basketTop = size * 0.685;
  const basketBot = size * 0.955;
  const basketW = headR * 2 * 0.62;
  const wall = Math.max(10, size * 0.028); // high walls = box feel
  const bx0 = cx - basketW / 2;
  const bx1 = cx + basketW / 2;

  for (const tx of [cx - basketW * 0.28, cx + basketW * 0.28]) {
    for (let y = tipY - 2; y <= basketTop + 2; y++) {
      const t = (y - (tipY - 2)) / (basketTop - tipY + 4);
      const x = cx + (tx - cx) * t;
      for (let d = -1; d <= 1; d++) setPx(data, w, x + d, y, SILVER, 0.9);
    }
  }

  // Basket box with elevated walls
  for (let y = Math.floor(basketTop); y <= Math.ceil(basketBot); y++) {
    for (let x = Math.floor(bx0); x <= Math.ceil(bx1); x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      if (px < bx0 || px > bx1 || py < basketTop || py > basketBot) continue;
      const edgeX = Math.min(px - bx0, bx1 - px);
      const edgeY = Math.min(py - basketTop, basketBot - py);
      let cov = 1;
      if (edgeX < 1.2) cov = Math.min(cov, edgeX / 1.2);
      if (edgeY < 1.2) cov = Math.min(cov, edgeY / 1.2);

      const onWall = edgeX < wall || py <= basketTop + wall || py >= basketBot - wall * 0.7;
      let c = onWall ? BASKET_WALL : BASKET_FILL;
      if (py <= basketTop + wall * 0.55) c = GOLD; // top rim
      if (edgeX < 2.2 || edgeY < 2.2) {
        setPx(data, w, x, y, WHITE, 0.55 * cov);
      }
      setPx(data, w, x, y, c, cov);
    }
  }

  // Horizontal </> inside basket (laid flat across)
  const gy = (basketTop + basketBot) / 2 + 2;
  const gh = (basketBot - basketTop) * 0.28;
  const left = cx - basketW * 0.30;
  const right = cx + basketW * 0.30;
  // <
  drawThickStroke(data, w, left + 16, gy - gh, left, gy, 2.6, CYAN);
  drawThickStroke(data, w, left, gy, left + 16, gy + gh, 2.6, CYAN);
  drawThickStroke(data, w, left + 16, gy - gh, left, gy, 1.2, WHITE);
  drawThickStroke(data, w, left, gy, left + 16, gy + gh, 1.2, WHITE);
  // /
  drawThickStroke(data, w, cx - 8, gy + gh, cx + 8, gy - gh, 2.8, GOLD);
  drawThickStroke(data, w, cx - 8, gy + gh, cx + 8, gy - gh, 1.2, WHITE);
  // >
  drawThickStroke(data, w, right - 16, gy - gh, right, gy, 2.6, CYAN);
  drawThickStroke(data, w, right, gy, right - 16, gy + gh, 2.6, CYAN);
  drawThickStroke(data, w, right - 16, gy - gh, right, gy, 1.2, WHITE);
  drawThickStroke(data, w, right, gy, right - 16, gy + gh, 1.2, WHITE);

  return png;
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const outPng = path.join(root, 'assets', 'icon.png');
  const outIco = path.join(root, 'assets', 'icon.ico');
  const outSvg = path.join(root, 'assets', 'icon.svg');

  fs.writeFileSync(outPng, PNG.sync.write(drawLogo(SIZE)));
  console.log('Wrote assets/icon.png (brighter Maps balloon + boxed </>)');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <clipPath id="pin"><path d="M256 12c-96 0-174 78-174 174 0 128 174 286 174 286s174-158 174-286C430 90 352 12 256 12z"/></clipPath>
  </defs>
  <g clip-path="url(#pin)">
    <rect x="82" y="12" width="174" height="174" fill="#4285F4"/>
    <rect x="256" y="12" width="174" height="174" fill="#EA4335"/>
    <rect x="82" y="186" width="174" height="300" fill="#34A853"/>
    <rect x="256" y="186" width="174" height="300" fill="#FBBC05"/>
    <rect x="82" y="280" width="348" height="220" fill="#EA4335" opacity=".9"/>
  </g>
  <path fill="none" stroke="#FFFFFF" stroke-width="10"
        d="M256 12c-96 0-174 78-174 174 0 128 174 286 174 286s174-158 174-286C430 90 352 12 256 12z"/>
  <circle cx="256" cy="154" r="88" fill="#1254BE"/>
  <path fill="none" stroke="#78F0FF" stroke-width="36" stroke-linecap="round"
        d="M322 104c-36-36-96-36-132 0s-36 96 0 132 96 36 132 0"/>
  <line x1="220" y1="320" x2="200" y2="352" stroke="#E6ECF5" stroke-width="5"/>
  <line x1="292" y1="320" x2="312" y2="352" stroke="#E6ECF5" stroke-width="5"/>
  <rect x="148" y="350" width="216" height="130" rx="12" fill="#1E4696" stroke="#FFFFFF" stroke-width="8"/>
  <rect x="148" y="350" width="216" height="28" fill="#FFC83C"/>
  <text x="256" y="430" text-anchor="middle" font-family="Consolas,monospace" font-size="48" font-weight="700" fill="#FFFFFF">&lt;/&gt;</text>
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
