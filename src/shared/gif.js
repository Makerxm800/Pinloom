/* Pinloom static GIF encoder.
 *
 * Produces a valid GIF89a image with a 216-colour web-safe palette, optional
 * ordered dithering, and standard LZW compression. It is used for the "Save as
 * GIF" output in the capture editor. */
(function initPinloomGif(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PinloomGif = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPinloomGif() {
  'use strict';

  const PALETTE_SIZE = 256;
  const LEVELS = 6;
  const STEP = 51; // 255 / 5 = 51
  const MIN_CODE_SIZE = 8;
  const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  function buildPalette() {
    const palette = new Uint8Array(PALETTE_SIZE * 3);
    for (let index = 0; index < 216; index += 1) {
      const r = Math.floor(index / 36);
      const g = Math.floor((index % 36) / 6);
      const b = index % 6;
      palette[index * 3] = r * STEP;
      palette[index * 3 + 1] = g * STEP;
      palette[index * 3 + 2] = b * STEP;
    }
    // Remaining entries stay black; the table still has 256 entries.
    return palette;
  }

  const PALETTE = buildPalette();

  function quantize(rgba, width, height, dither) {
    const indices = new Uint8Array(width * height);
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const i = (row + x) * 4;
        let offset = 0;
        if (dither) {
          // Offset in palette steps, range about -0.47 to +0.47.
          offset = (BAYER_4X4[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5;
        }
        // Screenshots are opaque; alpha is ignored and the GIF is opaque.
        const r = Math.max(0, Math.min(LEVELS - 1, Math.round(rgba[i] / STEP + offset)));
        const g = Math.max(0, Math.min(LEVELS - 1, Math.round(rgba[i + 1] / STEP + offset)));
        const b = Math.max(0, Math.min(LEVELS - 1, Math.round(rgba[i + 2] / STEP + offset)));
        indices[row + x] = r * 36 + g * 6 + b;
      }
    }
    return indices;
  }

  function ByteWriter() {
    this.chunks = [];
    this.buffer = new Uint8Array(65536);
    this.position = 0;
    this.length = 0;
  }

  ByteWriter.prototype.flush = function flush() {
    if (this.position > 0) {
      this.chunks.push(this.buffer.subarray(0, this.position));
      this.length += this.position;
    }
    this.buffer = new Uint8Array(65536);
    this.position = 0;
  };

  ByteWriter.prototype.writeByte = function writeByte(value) {
    if (this.position === this.buffer.length) this.flush();
    this.buffer[this.position++] = value & 0xff;
  };

  ByteWriter.prototype.writeBytes = function writeBytes(bytes) {
    for (let i = 0; i < bytes.length; i += 1) this.writeByte(bytes[i]);
  };

  ByteWriter.prototype.writeUint16 = function writeUint16(value) {
    this.writeByte(value & 0xff);
    this.writeByte((value >> 8) & 0xff);
  };

  ByteWriter.prototype.writeAscii = function writeAscii(text) {
    for (let i = 0; i < text.length; i += 1) this.writeByte(text.charCodeAt(i));
  };

  ByteWriter.prototype.toUint8Array = function toUint8Array() {
    this.flush();
    const result = new Uint8Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  };

  function writeImageData(writer, indices) {
    const clearCode = 1 << MIN_CODE_SIZE;
    const endCode = clearCode + 1;
    let codeSize = MIN_CODE_SIZE + 1;
    let nextCode = endCode + 1;
    let dictionary = new Map();
    let bitBuffer = 0;
    let bitCount = 0;
    const block = new Uint8Array(255);
    let blockLength = 0;

    const flushBlock = () => {
      if (blockLength === 0) return;
      writer.writeByte(blockLength);
      writer.writeBytes(block.subarray(0, blockLength));
      blockLength = 0;
    };
    const writeDataByte = (value) => {
      block[blockLength++] = value & 0xff;
      if (blockLength === 255) flushBlock();
    };
    const emit = (code) => {
      bitBuffer |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        writeDataByte(bitBuffer & 0xff);
        bitBuffer >>>= 8;
        bitCount -= 8;
      }
    };
    const resetDictionary = () => {
      dictionary = new Map();
      codeSize = MIN_CODE_SIZE + 1;
      nextCode = endCode + 1;
    };

    writer.writeByte(MIN_CODE_SIZE);
    emit(clearCode);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i += 1) {
      const next = indices[i];
      const key = (prefix << 8) | next;
      const existing = dictionary.get(key);
      if (existing !== undefined) {
        prefix = existing;
        continue;
      }
      emit(prefix);
      if (nextCode < 4096) {
        // Grow the code size just before a code that no longer fits is assigned.
        // The decoder adds its matching entry one code later, so this order
        // keeps the bit widths in step with GIF readers.
        if (nextCode === (1 << codeSize) && codeSize < 12) codeSize += 1;
        dictionary.set(key, nextCode);
        nextCode += 1;
      } else {
        emit(clearCode);
        resetDictionary();
      }
      prefix = next;
    }
    emit(prefix);
    emit(endCode);
    if (bitCount > 0) writeDataByte(bitBuffer & 0xff);
    flushBlock();
    writer.writeByte(0); // block terminator
  }

  /**
   * Encode RGBA pixels as a static GIF89a image.
   * @param {Uint8Array|Uint8ClampedArray} rgba
   * @param {number} width
   * @param {number} height
   * @param {{dither?: boolean}} [options]
   * @returns {Uint8Array}
   */
  function encodeGif(rgba, width, height, options) {
    const w = Math.floor(Number(width));
    const h = Math.floor(Number(height));
    if (!rgba || !Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) {
      throw new Error('encodeGif needs a pixel buffer, width, and height.');
    }
    if (w > 65535 || h > 65535) throw new Error('GIF images cannot be wider or taller than 65535 pixels.');
    if (rgba.length < w * h * 4) throw new Error('encodeGif received a pixel buffer that is too small.');
    const dither = !options || options.dither !== false;
    const indices = quantize(rgba, w, h, dither);

    const writer = new ByteWriter();
    writer.writeAscii('GIF89a');
    writer.writeUint16(w);
    writer.writeUint16(h);
    writer.writeByte(0xf7); // global colour table, 8-bit colour resolution, 256 entries
    writer.writeByte(0); // background colour index
    writer.writeByte(0); // pixel aspect ratio
    writer.writeBytes(PALETTE);
    writer.writeByte(0x2c); // image descriptor
    writer.writeUint16(0);
    writer.writeUint16(0);
    writer.writeUint16(w);
    writer.writeUint16(h);
    writer.writeByte(0); // no local colour table, not interlaced
    writeImageData(writer, indices);
    writer.writeByte(0x3b); // trailer
    return writer.toUint8Array();
  }

  return {
    encodeGif,
    quantize,
    PALETTE,
    MIN_CODE_SIZE
  };
});
