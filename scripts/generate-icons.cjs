/**
 * CodeMap icon: map-pin hot-air balloon (upper) + </> code basket (lower).
 * Style: 3D glossy tech ? navy / silver / gold / cyan glow. Transparent PNG + ICO.
 */
const fs = require('fs');
const path = require('path');
const pngToIco = require('png-to-ico').default;
const { PNG } = require('pngjs');

const SIZE = 512;

const NAVY = { r: 15, g: 40, b: 95, a: 255 };
const NAVY2 = { r: 25, g: 60, b: 130, a: 255 };
const SILVER = { r: 200, g: 210, b: 225, a: 255 };
const SILVER_HI = { r: 240, g: 245, b: 255, a: 255 };
const GOLD = { r: 218, g: 175, b: 70, a: 255 };
const GOLD_HI = { r: 255, g: 220, b: 120, a: 255 };
const CYAN = { r: 80, g: 230, b: 255, a: 255 };
const WHITE = { r: 255, g: 255, b: 255, a: 255 };
const BASKET = { r: 35, g: 55, b: 100, a: 255 };
const BASKET_EDGE = { r: 180, g: 190, b: 210, a: 255 };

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

function lerpColor(a, b, t) {
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
    a: 255,
  };
}

/** Map-pin / balloon half-width at y (classic Maps teardrop). */
function pinHalfWidth(py, headCy, headR, tipY, tipW) {
  if (py < headCy - headR) return -1;
  if (py <= headCy) {
    const dy = headCy - py;
    if (dy > headR) return -1;
    return Math.sqrt(Math.max(0, headR * headR - dy * dy));
  }
  if (py >= tipY) return -1;
  const t = (py - headCy) / (tipY - headCy);
  const ease = Math.pow(t, 1.45);
  return tipW + (headR - tipW) * (1 - ease);
}

function drawLogo(size) {
  const png = new PNG({ width: size, height: size });
  png.data.fill(0);
  const data = png.data;
  const w = size;

  const cx = size / 2;
  // Balloon (map-pin) occupies upper ~72%; basket below
  const headCy = size * 0.32;
  const headR = size * 0.30;
  const tipY = size * 0.68;
  const tipW = size * 0.04;

  // --- Balloon / map-pin body (navy glossy + silver/gold accents) ---
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const half = pinHalfWidth(py, headCy, headR, tipY, tipW);
      if (half < 0) continue;
      const edge = half - Math.abs(px - cx);
      if (edge < -1) continue;
      const cov = edge >= 1 ? 1 : Math.max(0, (edge + 1) / 2);

      // Base navy vertical gradient
      const vt = Math.min(1, Math.max(0, (py - (headCy - headR)) / (tipY - (headCy - headR))));
      let c = lerpColor(NAVY2, NAVY, vt);

      // Silver meridian bands
      const ang = Math.atan2(py - headCy, px - cx);
      const band = Math.abs(Math.sin(ang * 3));
      if (band > 0.92 && py < tipY - 20) {
        c = lerpColor(c, SILVER, 0.35);
      }

      // Gold equator ring near mid balloon
      const midR = dist(px, py, cx, headCy);
      if (Math.abs(midR - headR * 0.72) < 4 && py < headCy + headR * 0.55) {
        c = lerpColor(c, GOLD, 0.55);
      }

      // Glossy highlight upper-left
      const hi = Math.max(0, 1 - dist(px, py, cx - headR * 0.35, headCy - headR * 0.35) / (headR * 0.55));
      if (hi > 0) c = lerpColor(c, SILVER_HI, hi * 0.45);

      // Tip darker navy ¨ gold trim
      if (py > tipY - headR * 0.35) {
        const tipT = (py - (tipY - headR * 0.35)) / (headR * 0.35);
        c = lerpColor(c, GOLD, tipT * 0.35);
      }

      setPx(data, w, x, y, c, cov);

      // White glossy outer outline
      if (edge >= -0.5 && edge < 3.2) {
        const oa = Math.max(0, 1 - Math.abs(edge - 1.2) / 2.2);
        setPx(data, w, x, y, WHITE, oa * 0.95);
      }
    }
  }

  // Cyan neon glow disc behind C
  const wellR = headR * 0.48;
  drawFilledCircle(data, w, cx, headCy, wellR + 10, { r: CYAN.r, g: CYAN.g, b: CYAN.b, a: 55 });
  drawFilledCircle(data, w, cx, headCy, wellR, NAVY);
  drawFilledCircle(data, w, cx, headCy, wellR * 0.88, NAVY2);
  // Cyan center light
  drawFilledCircle(data, w, cx, headCy, wellR * 0.35, { r: 40, g: 180, b: 220, a: 90 });

  // Stylized bold C ? silver/gold with cyan core
  const cR = headR * 0.30;
  const cThick = headR * 0.16;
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
      const core = Math.abs(d - cR) < cThick * 0.22;
      const facet = 0.85 + 0.15 * Math.max(0, (-dx * 0.3 - dy * 0.6) / cR + 0.4);
      let col = core
        ? { r: Math.min(255, Math.round(CYAN.r * facet)), g: Math.min(255, Math.round(CYAN.g * facet)), b: 255, a: 255 }
        : lerpColor(SILVER, GOLD_HI, Math.max(0, (-dy) / cR) * 0.4);
      if (!core) {
        col = {
          r: Math.min(255, Math.round(col.r * facet + 20)),
          g: Math.min(255, Math.round(col.g * facet + 15)),
          b: Math.min(255, Math.round(col.b * facet + 10)),
          a: 255,
        };
      }
      setPx(data, w, x, y, col, cov);
    }
  }
  const termR = cThick * 0.55;
  drawFilledCircle(data, w, cx + Math.cos(openStart) * cR, headCy + Math.sin(openStart) * cR, termR, GOLD_HI);
  drawFilledCircle(data, w, cx + Math.cos(openEnd) * cR, headCy + Math.sin(openEnd) * cR, termR, SILVER_HI);

  // Specular on balloon
  drawFilledCircle(data, w, cx - headR * 0.28, headCy - headR * 0.32, headR * 0.1, {
    r: 255,
    g: 255,
    b: 255,
    a: 140,
  });

  // --- Suspension cords ---
  const basketTop = size * 0.72;
  const basketBot = size * 0.92;
  const basketW = headR * 2 * 0.6; // ~60% of balloon width
  const basketH = basketBot - basketTop;
  const bx0 = cx - basketW / 2;
  const bx1 = cx + basketW / 2;

  for (const tx of [cx - basketW * 0.32, cx + basketW * 0.32]) {
    for (let y = tipY - 2; y <= basketTop + 2; y++) {
      const t = (y - (tipY - 2)) / (basketTop - tipY + 4);
      const x = cx + (tx - cx) * t;
      for (let dx = -1; dx <= 1; dx++) {
        setPx(data, w, x + dx, y, SILVER, 0.85);
      }
    }
  }

  // --- Code basket with </> on elevated walls ---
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

      // Wall band (elevated rim)
      const onWall = py <= basketTop + basketH * 0.38 || py >= basketBot - 6 || edgeX < 7;
      let c = onWall ? BASKET_EDGE : BASKET;
      if (onWall) c = lerpColor(BASKET, SILVER, 0.35);
      // Gold trim on top rim
      if (py <= basketTop + 5) c = GOLD;
      setPx(data, w, x, y, c, cov);
      // White outline
      if (edgeX < 2.5 || edgeY < 2.5) setPx(data, w, x, y, WHITE, 0.5 * cov);
    }
  }

  // Draw </> as thick strokes on basket wall (horizontal layout)
  const glyphY = basketTop + basketH * 0.22;
  const glyphH = basketH * 0.28;
  const leftX = cx - basketW * 0.28;
  const rightX = cx + basketW * 0.28;
  // <
  for (let i = 0; i <= glyphH; i++) {
    const t = i / glyphH;
    const x1 = leftX + 8;
    const y1 = glyphY + i;
    const xL = x1 - (1 - Math.abs(t - 0.5) * 2) * 14;
    for (let t2 = 0; t2 <= 1; t2 += 0.08) {
      const xx = x1 + (xL - x1) * t2;
      const yy = y1;
      for (let d = -2; d <= 2; d++) setPx(data, w, xx, yy + d * 0.3, CYAN, 0.95);
      setPx(data, w, xx, yy, WHITE, 1);
    }
  }
  // /
  for (let i = 0; i <= glyphH; i++) {
    const t = i / glyphH;
    const xx = cx - 6 + t * 12;
    const yy = glyphY + glyphH - i;
    for (let d = -2; d <= 2; d++) setPx(data, w, xx + d * 0.2, yy, GOLD_HI, 0.95);
    setPx(data, w, xx, yy, WHITE, 1);
  }
  // >
  for (let i = 0; i <= glyphH; i++) {
    const t = i / glyphH;
    const x1 = rightX - 8;
    const y1 = glyphY + i;
    const xR = x1 + (1 - Math.abs(t - 0.5) * 2) * 14;
    for (let t2 = 0; t2 <= 1; t2 += 0.08) {
      const xx = x1 + (xR - x1) * t2;
      const yy = y1;
      for (let d = -2; d <= 2; d++) setPx(data, w, xx, yy + d * 0.3, CYAN, 0.95);
      setPx(data, w, xx, yy, WHITE, 1);
    }
  }

  return png;
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const outPng = path.join(root, 'assets', 'icon.png');
  const outIco = path.join(root, 'assets', 'icon.ico');
  const outSvg = path.join(root, 'assets', 'icon.svg');

  fs.writeFileSync(outPng, PNG.sync.write(drawLogo(SIZE)));
  console.log('Wrote assets/icon.png (balloon map-pin + code basket)');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="pin" x1="30%" y1="0%" x2="70%" y2="100%">
      <stop offset="0%" stop-color="#1E3C82"/>
      <stop offset="100%" stop-color="#0F285F"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="40%" r="40%">
      <stop offset="0%" stop-color="#50E6FF" stop-opacity=".55"/>
      <stop offset="100%" stop-color="#0F285F" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <path fill="url(#pin)" stroke="#FFFFFF" stroke-width="10"
        d="M256 20c-90 0-164 74-164 164 0 118 164 268 164 268s164-150 164-268C420 94 346 20 256 20z"/>
  <circle cx="256" cy="164" r="78" fill="url(#glow)"/>
  <circle cx="256" cy="164" r="58" fill="#193C82"/>
  <path fill="none" stroke="#50E6FF" stroke-width="28" stroke-linecap="round"
        d="M310 118c-30-30-78-30-108 0s-30 78 0 108 78 30 108 0"/>
  <line x1="220" y1="340" x2="200" y2="370" stroke="#C8D2E1" stroke-width="4"/>
  <line x1="292" y1="340" x2="312" y2="370" stroke="#C8D2E1" stroke-width="4"/>
  <rect x="160" y="368" width="192" height="100" rx="10" fill="#23376C" stroke="#FFFFFF" stroke-width="6"/>
  <rect x="160" y="368" width="192" height="28" fill="#DABF46"/>
  <text x="256" y="430" text-anchor="middle" font-family="Consolas,monospace" font-size="42" font-weight="700" fill="#FFFFFF">&lt;/&gt;</text>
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
