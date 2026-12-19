'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Gif = require('../src/shared/gif');

function makeGradient(width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = Math.round((x / (width - 1)) * 255);
      data[i + 1] = Math.round((y / (height - 1)) * 255);
      data[i + 2] = (x * 5 + y * 3) % 256;
      data[i + 3] = 255;
    }
  }
  return data;
}

function readAscii(bytes, start, length) {
  let text = '';
  for (let i = 0; i < length; i += 1) text += String.fromCharCode(bytes[start + i]);
  return text;
}

// Small GIF LZW decoder used only by this test to round-trip the encoder.
function decodeLzw(bytes, start, minCodeSize, expectedPixels) {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const subBlocks = [];
  let pos = start;
  while (true) {
    const length = bytes[pos++];
    if (!length) break;
    for (let i = 0; i < length; i += 1) subBlocks.push(bytes[pos++]);
  }
  const data = Uint8Array.from(subBlocks);
  let bitPos = 0;
  let codeSize = minCodeSize + 1;
  let dictionary = [];
  const reset = () => {
    dictionary = [];
    for (let i = 0; i < clearCode; i += 1) dictionary.push([i]);
    dictionary.push(null, null);
    codeSize = minCodeSize + 1;
  };
  reset();
  const readCode = () => {
    let code = 0;
    for (let bit = 0; bit < codeSize; bit += 1) {
      const byte = data[(bitPos + bit) >> 3] || 0;
      code |= ((byte >> ((bitPos + bit) & 7)) & 1) << bit;
    }
    bitPos += codeSize;
    return code;
  };
  const out = [];
  let previous = null;
  while (true) {
    const code = readCode();
    if (code === clearCode) {
      reset();
      previous = null;
      continue;
    }
    if (code === endCode) break;
    let entry;
    if (code < dictionary.length && dictionary[code]) entry = dictionary[code];
    else if (code === dictionary.length && previous) entry = previous.concat(previous[0]);
    else throw new Error(`Bad LZW code ${code} at position ${bitPos - codeSize}`);
    for (const value of entry) out.push(value);
    if (previous) {
      dictionary.push(previous.concat(entry[0]));
      if (dictionary.length === (1 << codeSize) && codeSize < 12) codeSize += 1;
    }
    previous = entry;
    if (out.length > expectedPixels + 10) throw new Error('Decoder produced too many pixels');
  }
  return { pixels: out, endPos: pos };
}

function parseGif(bytes) {
  assert.equal(readAscii(bytes, 0, 6), 'GIF89a');
  const width = bytes[6] | (bytes[7] << 8);
  const height = bytes[8] | (bytes[9] << 8);
  const packed = bytes[10];
  assert.equal(packed & 0x80, 0x80, 'global colour table flag must be set');
  assert.equal(packed & 0x07, 7, 'global colour table must have 256 entries');
  assert.equal(bytes[11], 0);
  assert.equal(bytes[12], 0);
  let pos = 13 + 256 * 3;
  assert.equal(bytes[pos], 0x2c, 'image descriptor expected');
  const left = bytes[pos + 1] | (bytes[pos + 2] << 8);
  const top = bytes[pos + 3] | (bytes[pos + 4] << 8);
  const imageWidth = bytes[pos + 5] | (bytes[pos + 6] << 8);
  const imageHeight = bytes[pos + 7] | (bytes[pos + 8] << 8);
  assert.equal(left, 0);
  assert.equal(top, 0);
  assert.equal(imageWidth, width);
  assert.equal(imageHeight, height);
  assert.equal(bytes[pos + 9], 0, 'no local colour table, not interlaced');
  const minCodeSize = bytes[pos + 10];
  assert.equal(minCodeSize, 8);
  const decoded = decodeLzw(bytes, pos + 11, minCodeSize, width * height);
  assert.equal(bytes[decoded.endPos], 0x3b, 'trailer expected after image data');
  assert.equal(decoded.endPos, bytes.length - 1, 'no trailing bytes after trailer');
  return { width, height, pixels: decoded.pixels };
}

test('GIF palette has 256 entries and the 216 web-safe colours', () => {
  assert.equal(Gif.PALETTE.length, 256 * 3);
  assert.deepEqual(Array.from(Gif.PALETTE.slice(0, 3)), [0, 0, 0]);
  assert.deepEqual(Array.from(Gif.PALETTE.slice((215 * 3), (216 * 3))), [255, 255, 255]);
  assert.deepEqual(Array.from(Gif.PALETTE.slice(216 * 3)), new Array(40 * 3).fill(0));
});

test('encodeGif writes a GIF89a image that decodes to the quantized pixels', () => {
  const width = 80;
  const height = 56;
  const rgba = makeGradient(width, height);
  const bytes = Gif.encodeGif(rgba, width, height, { dither: true });
  const parsed = parseGif(bytes);
  assert.equal(parsed.width, width);
  assert.equal(parsed.height, height);
  assert.equal(parsed.pixels.length, width * height);
  const expected = Gif.quantize(rgba, width, height, true);
  assert.deepEqual(Uint8Array.from(parsed.pixels), expected);
});

test('encodeGif works with dithering disabled and with constant colour', () => {
  const rgba = makeGradient(60, 40);
  const bytes = Gif.encodeGif(rgba, 60, 40, { dither: false });
  const parsed = parseGif(bytes);
  assert.deepEqual(Uint8Array.from(parsed.pixels), Gif.quantize(rgba, 60, 40, false));

  const solid = new Uint8Array(30 * 20 * 4);
  for (let i = 0; i < solid.length; i += 4) {
    solid[i] = 255;
    solid[i + 1] = 0;
    solid[i + 2] = 0;
    solid[i + 3] = 255;
  }
  const solidBytes = Gif.encodeGif(solid, 30, 20);
  const solidParsed = parseGif(solidBytes);
  assert.equal(solidParsed.pixels.length, 600);
  assert.ok(solidParsed.pixels.every((value) => value === 180), 'red maps to the red palette entry');
});

test('encodeGif handles images large enough to need a clear code', () => {
  const width = 220;
  const height = 180;
  const rgba = makeGradient(width, height);
  const bytes = Gif.encodeGif(rgba, width, height);
  const parsed = parseGif(bytes);
  assert.deepEqual(Uint8Array.from(parsed.pixels), Gif.quantize(rgba, width, height, true));
});

test('encodeGif rejects invalid input', () => {
  assert.throws(() => Gif.encodeGif(null, 10, 10));
  assert.throws(() => Gif.encodeGif(new Uint8Array(10), 10, 10));
  assert.throws(() => Gif.encodeGif(new Uint8Array(400), 0, 10));
  assert.throws(() => Gif.encodeGif(new Uint8Array(400), 10, NaN));
  assert.throws(() => Gif.encodeGif(new Uint8Array(4), 70000, 1));
});
