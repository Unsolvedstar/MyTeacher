// Draw the app icon: three stations on a rising route line, like the route
// map on the home screen (passed, studying now, to do). Writes the SVG and the
// PNG sizes the manifest and phones ask for into public/icons.
// Run with: npm run icons   (no dependencies: PNGs are drawn and encoded here)
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'icons');

const BG = '#0b0b0c', TEAL = '#5fd39a', WHITE = '#ffffff';
const A = [156, 356], B = [256, 256], C = [356, 156]; // station centres on a 512 grid
// Everything sits within 200 of the centre, inside the safe zone of a maskable icon (204.8).
const ROUTE = [
  { kind: 'line', pts: [A, C], width: 24, color: TEAL },
  { kind: 'circle', at: A, r: 52, color: TEAL }, // passed
  { kind: 'line', pts: [[A[0] - 22, A[1]], [A[0] - 7, A[1] + 15], [A[0] + 22, A[1] - 16]], width: 13, color: BG }, // its tick
  { kind: 'circle', at: B, r: 52, color: WHITE }, // studying now
  { kind: 'circle', at: C, r: 42, color: BG }, // to do: a ring
  { kind: 'ring', at: C, r: 42, width: 20, color: TEAL },
];
// "any": a rounded tile. "full": edge to edge, for maskable icons and iPhones (they round it themselves).
const tile = (full) => [{ kind: 'box', r: full ? 0 : 112, color: BG }, ...ROUTE];

// ---------- SVG ----------
function svg(shapes) {
  const el = (s) => {
    if (s.kind === 'box') return `<rect width="512" height="512"${s.r ? ` rx="${s.r}"` : ''} fill="${s.color}"/>`;
    if (s.kind === 'circle') return `<circle cx="${s.at[0]}" cy="${s.at[1]}" r="${s.r}" fill="${s.color}"/>`;
    if (s.kind === 'ring') return `<circle cx="${s.at[0]}" cy="${s.at[1]}" r="${s.r}" fill="none" stroke="${s.color}" stroke-width="${s.width}"/>`;
    const d = 'M' + s.pts.map((p) => p.join(' ')).join('L');
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"/>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${shapes.map(el).join('')}</svg>\n`;
}

// ---------- PNG ----------
// Signed distance from (x, y) to each shape, in grid units (negative inside).
function segDist(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
function dist(s, x, y) {
  if (s.kind === 'box') {
    const r = s.r, qx = Math.abs(x - 256) - (256 - r), qy = Math.abs(y - 256) - (256 - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  }
  if (s.kind === 'circle') return Math.hypot(x - s.at[0], y - s.at[1]) - s.r;
  if (s.kind === 'ring') return Math.abs(Math.hypot(x - s.at[0], y - s.at[1]) - s.r) - s.width / 2;
  let d = Infinity;
  for (let i = 1; i < s.pts.length; i++) d = Math.min(d, segDist(x, y, s.pts[i - 1], s.pts[i]));
  return d - s.width / 2;
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function raster(shapes, size) {
  const k = 512 / size, px = new Float64Array(size * size * 4); // premultiplied RGBA
  for (const s of shapes) {
    const [r, g, b] = rgb(s.color);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Coverage of the pixel, from the distance to the edge measured in pixels.
        const a = Math.max(0, Math.min(1, 0.5 - dist(s, (x + 0.5) * k, (y + 0.5) * k) / k));
        if (!a) continue;
        const i = (y * size + x) * 4;
        px[i] = r * a + px[i] * (1 - a);
        px[i + 1] = g * a + px[i + 1] * (1 - a);
        px[i + 2] = b * a + px[i + 2] * (1 - a);
        px[i + 3] = a + px[i + 3] * (1 - a);
      }
    }
  }
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < out.length; i += 4) {
    const a = px[i + 3];
    for (let c = 0; c < 3; c++) out[i + c] = a ? Math.round((px[i + c] / a) * 255) : 0;
    out[i + 3] = Math.round(a * 255);
  }
  return out;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA, no interlace
  const rows = Buffer.alloc((size * 4 + 1) * size); // each row starts with filter type 0
  for (let y = 0; y < size; y++) rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(path.join(OUT, 'icon.svg'), svg(tile(false)));
const PNGS = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, true],
];
for (const [name, size, full] of PNGS) await fs.writeFile(path.join(OUT, name), png(raster(tile(full), size), size));
console.log(`Drew the app icons in ${path.relative(ROOT, OUT)}.`);
