// Generates icon.ico: a 256x256 dark-navy rounded square with a green
// recovery checkmark. Pure Node (zlib + hand-built PNG/ICO containers).
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const W = 256, H = 256;
const px = Buffer.alloc(W * H * 4);

// rounded-rect SDF
function insideRoundedRect(x, y) {
  const qx = Math.max(Math.abs(x - 128) - 52, 0);
  const qy = Math.max(Math.abs(y - 128) - 52, 0);
  return Math.hypot(qx, qy); // 0 inside, grows toward edge; boundary at 48
}

// point-to-segment distance for the checkmark strokes
function segDist(px0, py0, ax, ay, bx, by) {
  const abx = bx - ax, aby = by - ay;
  const t = Math.max(0, Math.min(1, ((px0 - ax) * abx + (py0 - ay) * aby) / (abx * abx + aby * aby)));
  return Math.hypot(px0 - (ax + t * abx), py0 - (ay + t * aby));
}

const BG = [11, 21, 38];      // #0b1526 navy
const GREEN = [52, 211, 153]; // #34d399
const EDGE = 48;

for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const d = insideRoundedRect(x + 0.5, y + 0.5);
    if (d > EDGE + 1) continue; // transparent
    let [r, g, b] = BG;
    const check = Math.min(
      segDist(x + 0.5, y + 0.5, 84, 130, 118, 166),
      segDist(x + 0.5, y + 0.5, 118, 166, 176, 92)
    );
    if (check <= 11) [r, g, b] = GREEN;
    const alpha = d < EDGE - 1 ? 255 : Math.round(Math.max(0, Math.min(1, (EDGE + 1 - d) / 2)) * 255);
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = alpha;
  }
}

// ---- build PNG ----
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crcVal = zlib.crc32(Buffer.concat([t, data]));
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crcVal >>> 0);
  return Buffer.concat([len, t, data, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8;  // bit depth
ihdr[9] = 6;  // RGBA
// scanlines with filter byte 0
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 4 + 1)] = 0;
  px.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
]);

// ---- wrap in ICO (PNG-embedded) ----
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);   // icon type
header.writeUInt16LE(1, 4);   // 1 image
const dir = Buffer.alloc(16);
dir[0] = 0; dir[1] = 0;       // 256x256
dir[2] = 0;                   // palette
dir[3] = 0;
dir.writeUInt16LE(1, 4);      // planes
dir.writeUInt16LE(32, 6);     // bpp
dir.writeUInt32LE(png.length, 8);
dir.writeUInt32LE(22, 12);    // offset after header+dir

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'icon.ico');
fs.writeFileSync(out, Buffer.concat([header, dir, png]));
console.log('icon.ico written:', out, `(${png.length + 22} bytes)`);
