#!/usr/bin/env node
'use strict';

/**
 * Generate every Pinloom icon from one small vector definition.
 * No native image libraries are needed: pure Node + zlib.
 *
 *   node scripts/generate-icons.js
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');

// ---------------------------------------------------------------------------
// PNG encoder
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------------------------------------------------------------------------
// Vector definition (unit square)
// ---------------------------------------------------------------------------

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function mix(a, b, t) {
  const k = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function insideRoundedSquare(x, y, left, top, right, bottom, radius) {
  const halfW = (right - left) / 2;
  const halfH = (bottom - top) / 2;
  const cx = left + halfW;
  const cy = top + halfH;
  const qx = Math.abs(x - cx) - (halfW - radius);
  const qy = Math.abs(y - cy) - (halfH - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - radius <= 0;
}

function insideCapsule(x, y, ax, ay, bx, by, radius) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = x - ax;
  const wy = y - ay;
  const t = clamp((wx * vx + wy * vy) / (vx * vx + vy * vy), 0, 1);
  return Math.hypot(wx - vx * t, wy - vy * t) <= radius;
}

function insideTriangle(x, y, ax, ay, bx, by, cx, cy) {
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
  const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNegative && hasPositive);
}

function insideCircle(x, y, cx, cy, radius) {
  return (x - cx) * (x - cx) + (y - cy) * (y - cy) <= radius * radius;
}

function insideBrackets(x, y) {
  const radius = 0.033;
  const start = 0.207;
  const end = 0.793;
  const arm = 0.138;
  return (
    insideCapsule(x, y, start, start, start + arm, start, radius)
    || insideCapsule(x, y, start, start, start, start + arm, radius)
    || insideCapsule(x, y, end - arm, start, end, start, radius)
    || insideCapsule(x, y, end, start, end, start + arm, radius)
    || insideCapsule(x, y, start, end, start + arm, end, radius)
    || insideCapsule(x, y, start, end - arm, start, end, radius)
    || insideCapsule(x, y, end - arm, end, end, end, radius)
    || insideCapsule(x, y, end, end - arm, end, end, radius)
  );
}

function insidePin(x, y) {
  return (
    insideCircle(x, y, 0.5, 0.425, 0.113)
    || insideTriangle(x, y, 0.421, 0.486, 0.579, 0.486, 0.5, 0.742)
  );
}

function insidePinHole(x, y) {
  return insideCircle(x, y, 0.5, 0.425, 0.043);
}

function tileColor(x, y) {
  const topLeft = [79, 140, 255];
  const bottomRight = [126, 86, 255];
  const t = clamp((x + y) / 2, 0, 1);
  let color = mix(topLeft, bottomRight, t);
  // Soft highlight in the top-left corner.
  const highlight = clamp(1 - Math.hypot(x - 0.2, y - 0.12) / 0.62, 0, 1);
  color = mix(color, [255, 255, 255], highlight * 0.13);
  // Subtle pink glow toward the bottom-right.
  const glow = clamp(1 - Math.hypot(x - 0.92, y - 0.95) / 0.5, 0, 1);
  color = mix(color, [255, 111, 156], glow * 0.2);
  return color;
}

function sampleFull(x, y) {
  if (!insideRoundedSquare(x, y, 0.035, 0.035, 0.965, 0.965, 0.215)) return [0, 0, 0, 0];
  if (insideBrackets(x, y)) return [255, 255, 255, 1];
  if (insidePinHole(x, y)) {
    const c = tileColor(x, y);
    return [c[0], c[1], c[2], 1];
  }
  if (insidePin(x, y)) return [255, 255, 255, 1];
  const c = tileColor(x, y);
  return [c[0], c[1], c[2], 1];
}

function sampleTemplate(x, y) {
  if (insidePinHole(x, y)) return [0, 0, 0, 0];
  if (insideBrackets(x, y) || insidePin(x, y)) return [0, 0, 0, 1];
  return [0, 0, 0, 0];
}

function renderIcon(size, sampler, samplesPerAxis = size <= 64 ? 8 : 4) {
  const rgba = Buffer.alloc(size * size * 4);
  const totalSamples = samplesPerAxis * samplesPerAxis;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < samplesPerAxis; sy += 1) {
        for (let sx = 0; sx < samplesPerAxis; sx += 1) {
          const u = (px + (sx + 0.5) / samplesPerAxis) / size;
          const v = (py + (sy + 0.5) / samplesPerAxis) / size;
          const sample = sampler(u, v);
          // Premultiplied accumulation so edges keep the right color.
          r += sample[0] * sample[3];
          g += sample[1] * sample[3];
          b += sample[2] * sample[3];
          a += sample[3];
        }
      }
      const alpha = a / totalSamples;
      const index = (py * size + px) * 4;
      if (alpha > 0) {
        rgba[index] = Math.round(r / a);
        rgba[index + 1] = Math.round(g / a);
        rgba[index + 2] = Math.round(b / a);
        rgba[index + 3] = Math.round(alpha * 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

// ---------------------------------------------------------------------------
// ICO and ICNS containers
// ---------------------------------------------------------------------------

function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const directory = Buffer.alloc(16 * entries.length);
  let offset = 6 + directory.length;
  entries.forEach((entry, index) => {
    const base = index * 16;
    directory[base] = entry.size >= 256 ? 0 : entry.size;
    directory[base + 1] = entry.size >= 256 ? 0 : entry.size;
    directory[base + 2] = 0;
    directory[base + 3] = 0;
    directory.writeUInt16LE(1, base + 4);
    directory.writeUInt16LE(32, base + 6);
    directory.writeUInt32LE(entry.png.length, base + 8);
    directory.writeUInt32LE(offset, base + 12);
    offset += entry.png.length;
  });
  return Buffer.concat([header, directory, ...entries.map((entry) => entry.png)]);
}

function buildIcns(entriesBySize) {
  const chunkTypes = [
    ['icp4', 16],
    ['icp5', 32],
    ['icp6', 64],
    ['ic07', 128],
    ['ic08', 256],
    ['ic09', 512],
    ['ic10', 1024],
    ['ic11', 32],
    ['ic12', 64],
    ['ic13', 256],
    ['ic14', 512]
  ];
  const chunks = [];
  for (const [type, size] of chunkTypes) {
    const png = entriesBySize.get(size);
    if (!png) continue;
    const header = Buffer.alloc(8);
    header.write(type, 0, 4, 'ascii');
    header.writeUInt32BE(8 + png.length, 4);
    chunks.push(header, png);
  }
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([header, body]);
}

// ---------------------------------------------------------------------------
// Generate
// ---------------------------------------------------------------------------

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  console.log(`  ${path.relative(ROOT, file)} (${data.length.toLocaleString()} bytes)`);
}

function main() {
  console.log('Generating Pinloom icons...');
  const iconSizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
  const full = new Map();
  for (const size of iconSizes) {
    full.set(size, renderIcon(size, sampleFull, size <= 128 ? 8 : 4));
  }

  write(path.join(ROOT, 'build', 'icon.png'), full.get(1024));
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) {
    write(path.join(ROOT, 'build', 'icons', `${size}x${size}.png`), full.get(size));
  }
  write(path.join(ROOT, 'build', 'icon.ico'), buildIco([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: full.get(size) }))));
  write(path.join(ROOT, 'build', 'icon.icns'), buildIcns(full));

  write(path.join(ROOT, 'assets', 'icons', 'icon.png'), full.get(256));
  write(path.join(ROOT, 'assets', 'icons', 'tray.png'), full.get(32));
  write(path.join(ROOT, 'assets', 'icons', 'tray@2x.png'), full.get(64));

  write(path.join(ROOT, 'assets', 'icons', 'trayTemplate.png'), renderIcon(18, sampleTemplate, 8));
  write(path.join(ROOT, 'assets', 'icons', 'trayTemplate@2x.png'), renderIcon(36, sampleTemplate, 8));

  console.log('Done.');
}

main();
