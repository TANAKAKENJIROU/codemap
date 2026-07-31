/**
 * Generate CodeMap app icon: Google Maps-style pin + diamond-white "C".
 * Writes assets/icon.png and assets/icon.ico (transparent background).
 */
const fs = require('fs');
const path = require('path');
const pngToIco = require('png-to-ico').default;
const { PNG } = require('pngjs');

const SIZE = 512;
const PIN = { r: 26, g: 115, b: 232, a: 255 }; // Google Maps blue
const PIN_DARK = { r: 18, g: 84, b: 190, a: 255 };
const PIN_EDGE = { r: 12, g: 60, b: 150, a: 255 };
const WHITE = { r: 255, g: 255, b: 255, a: 255 };
const DIAMOND = { r: 248, g: 252, b: 255, a: 255 };
const DIAMOND_HI = { r: 255, g: 255, b: 255, a: 255 };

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

/** Coverage of pixel (x+0.5,y+0.5) inside circle ? soft AA */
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

function drawRing(data, w, cx, cy, rOuter, rInner, color) {
  const x0 = Math.max(0, Math.floor(cx - rOuter - 2));
  const x1 = Math.min(w - 1, Math.ceil(cx + rOuter + 2));
  const y0 = Math.max(0, Math.floor(cy - rOuter - 2));
  const y1 = Math.min(w - 1, Math.ceil(cy + rOuter + 2));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = dist(x + 0.5, y + 0.5, cx, cy);
      let cov = 0;
      if (d <= rOuter && d >= rInner) {
        const outer = d > rOuter - 0.8 ? (rOuter + 0.2 - d) / 1.0 : 1;
        const inner = d < rInner + 0.8 ? (d - (rInner - 0.2)) / 1.0 : 1;
        cov = Math.max(0, Math.min(1, Math.min(outer, inner)));
      }
      if (cov > 0) setPx(data, w, x, y, color, cov);
    }
  }
}

/**
 * Classic map pin: circle head + tapered point.
 * Inside: bright diamond-white "C".
 */
function drawLogo(size) {
  const png = new PNG({ width: size, height: size });
  png.data.fill(0);
  const data = png.data;
  const w = size;

  const cx = size / 2;
  const headCy = size * 0.40;
  const headR = size * 0.28;
  const tipY = size * 0.92;
  const tipWidth = size * 0.095;

  // Pin body (teardrop): circle + triangle to tip
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let inside = 0;

      // Circle head
      const dHead = dist(px, py, cx, headCy);
      if (dHead <= headR) inside = 1;

      // Taper from circle bottom to tip
      if (py >= headCy && py <= tipY) {
        const t = (py - headCy) / (tipY - headCy);
        const half = tipWidth + (headR * 0.92 - tipWidth) * (1 - t) * (1 - t);
        if (Math.abs(px - cx) <= half) inside = Math.max(inside, 1);
      }

      if (!inside) continue;

      // Soft edge AA for tip sides
      let cov = 1;
      if (py >= headCy && py <= tipY) {
        const t = (py - headCy) / (tipY - headCy);
        const half = tipWidth + (headR * 0.92 - tipWidth) * (1 - t) * (1 - t);
        const edge = half - Math.abs(px - cx);
        if (edge < 1.2) cov = Math.max(0, edge / 1.2);
      } else if (dHead > headR - 1.2) {
        cov = Math.max(0, (headR + 0.3 - dHead) / 1.5);
      }

      // Subtle vertical shading
      const shade = 0.88 + 0.12 * (1 - (py / size));
      const leftHi = 1 + 0.08 * Math.max(0, (cx - px) / headR);
      const c = {
        r: Math.min(255, Math.round(PIN.r * shade * leftHi)),
        g: Math.min(255, Math.round(PIN.g * shade * leftHi)),
        b: Math.min(255, Math.round(PIN.b * shade * leftHi)),
        a: 255,
      };
      // Darker near tip
      if (py > headCy + headR * 0.55) {
        const tipT = Math.min(1, (py - (headCy + headR * 0.55)) / (tipY - headCy - headR * 0.55));
        c.r = Math.round(c.r * (1 - 0.25 * tipT) + PIN_DARK.r * 0.25 * tipT);
        c.g = Math.round(c.g * (1 - 0.25 * tipT) + PIN_DARK.g * 0.25 * tipT);
        c.b = Math.round(c.b * (1 - 0.25 * tipT) + PIN_DARK.b * 0.25 * tipT);
      }
      setPx(data, w, x, y, c, cov);
    }
  }

  // Outer rim highlight on head
  drawRing(data, w, cx, headCy, headR * 0.98, headR * 0.90, PIN_EDGE);

  // Inner disc (slightly darker blue well)
  drawFilledCircle(data, w, cx, headCy, headR * 0.62, PIN_DARK);
  drawFilledCircle(data, w, cx, headCy, headR * 0.55, { r: 20, g: 70, b: 170, a: 255 });

  // Diamond-white "C" as thick open ring (arc from ~40Åã to ~320Åã)
  const cR = headR * 0.38;
  const cThick = headR * 0.13;
  const openStart = (-50 * Math.PI) / 180; // radians, open on the right
  const openEnd = (50 * Math.PI) / 180;

  for (let y = Math.floor(headCy - cR - cThick - 2); y <= Math.ceil(headCy + cR + cThick + 2); y++) {
    for (let x = Math.floor(cx - cR - cThick - 2); x <= Math.ceil(cx + cR + cThick + 2); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - headCy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < cR - cThick * 0.55 || d > cR + cThick * 0.55) continue;
      let ang = Math.atan2(dy, dx); // -PI..PI, 0 = right
      // Open gap on the right side of C
      if (ang > openStart && ang < openEnd) continue;

      // Soft edges
      const radial = 1 - Math.abs(d - cR) / (cThick * 0.55);
      const angEdge =
        ang > openStart - 0.12 && ang < openStart
          ? (openStart - ang) / 0.12
          : ang < openEnd + 0.12 && ang > openEnd
            ? (ang - openEnd) / 0.12
            : 1;
      const cov = Math.max(0, Math.min(1, radial * angEdge));

      // Diamond sparkle: brighter on upper-left of stroke
      const sparkle = 0.82 + 0.18 * Math.max(0, (-dx * 0.4 - dy * 0.6) / cR + 0.5);
      const col = {
        r: Math.min(255, Math.round(DIAMOND.r * sparkle + 20)),
        g: Math.min(255, Math.round(DIAMOND.g * sparkle + 15)),
        b: Math.min(255, Math.round(DIAMOND.b * sparkle + 10)),
        a: 255,
      };
      setPx(data, w, x, y, col, cov);
    }
  }

  // Cap ends of C (rounded terminals)
  const termR = cThick * 0.48;
  const t1x = cx + Math.cos(openStart) * cR;
  const t1y = headCy + Math.sin(openStart) * cR;
  const t2x = cx + Math.cos(openEnd) * cR;
  const t2y = headCy + Math.sin(openEnd) * cR;
  drawFilledCircle(data, w, t1x, t1y, termR, DIAMOND_HI);
  drawFilledCircle(data, w, t2x, t2y, termR, DIAMOND_HI);

  // Specular glint on pin head
  drawFilledCircle(data, w, cx - headR * 0.28, headCy - headR * 0.32, headR * 0.08, {
    r: 180,
    g: 210,
    b: 255,
    a: 90,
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
  console.log('Wrote assets/icon.png (map-pin + diamond C)');

  // Matching SVG source for reference / future edits
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="pin" x1="20%" y1="0%" x2="80%" y2="100%">
      <stop offset="0%" stop-color="#4C8BF5"/>
      <stop offset="55%" stop-color="#1A73E8"/>
      <stop offset="100%" stop-color="#1254BE"/>
    </linearGradient>
    <radialGradient id="well" cx="50%" cy="42%" r="45%">
      <stop offset="0%" stop-color="#1450C0"/>
      <stop offset="100%" stop-color="#0B3A96"/>
    </radialGradient>
    <linearGradient id="diamond" x1="20%" y1="15%" x2="80%" y2="90%">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="45%" stop-color="#F4F8FF"/>
      <stop offset="100%" stop-color="#D7E6FF"/>
    </linearGradient>
  </defs>
  <path fill="url(#pin)" d="M256 36c-86 0-156 70-156 156 0 114 156 284 156 284s156-170 156-284C412 106 342 36 256 36z"/>
  <circle cx="256" cy="192" r="92" fill="url(#well)"/>
  <path fill="none" stroke="url(#diamond)" stroke-width="38" stroke-linecap="round"
        d="M318 140c-34-34-90-34-124 0s-34 90 0 124 90 34 124 0" />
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
