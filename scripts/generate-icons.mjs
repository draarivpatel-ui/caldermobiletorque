import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(root, 'assets');
mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const byte of buf) c = table[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const name = Buffer.from(type, 'ascii');
  const body = Buffer.concat([name, data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function icon(size) {
  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(1 + size * 4);
    row[0] = 0;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const dx = u - 0.5;
      const dy = v - 0.5;
      const radius = Math.hypot(dx, dy);
      let r = 24 + Math.floor(18 * u);
      let g = 32 + Math.floor(18 * v);
      let b = 43 + Math.floor(20 * (1 - u));
      let a = 255;
      if (radius < 0.45) {
        r = 244; g = 241; b = 234;
      }
      const rodY = 0.33 + 0.08 * (u - 0.5);
      if (Math.abs(v - rodY) < 0.018 && u > 0.18 && u < 0.82) {
        r = 24; g = 28; b = 34;
      }
      if (Math.abs(u - 0.5) < 0.008 && v > 0.1 && v < rodY + 0.02) {
        r = 24; g = 28; b = 34;
      }
      const leftFin = Math.hypot(u - 0.27, v - 0.61) < 0.105;
      const rightFin = Math.hypot(u - 0.71, v - 0.53) < 0.09;
      const smallFin = Math.hypot(u - 0.55, v - 0.76) < 0.055;
      if (leftFin) { r = 208; g = 48; b = 39; }
      if (rightFin) { r = 36; g = 89; b = 184; }
      if (smallFin) { r = 240; g = 197; b = 56; }
      if (radius > 0.48) a = 0;
      const i = 1 + x * 4;
      row[i] = r;
      row[i + 1] = g;
      row[i + 2] = b;
      row[i + 3] = a;
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

for (const size of [192, 512]) {
  writeFileSync(join(outDir, `icon-${size}.png`), icon(size));
}
console.log('generated assets/icon-192.png and assets/icon-512.png');
