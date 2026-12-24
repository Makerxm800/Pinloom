/* Pinloom colour parsing and formatting. Shared by the capture overlay,
 * the clipboard paste action, and unit tests. */
(function initPinloomColor(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PinloomColor = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPinloomColor() {
  'use strict';

  const FORMATS = Object.freeze(['hex', 'rgb', 'hsl']);

  const NAMED_COLORS = Object.freeze({
    black: [0, 0, 0],
    white: [255, 255, 255],
    red: [255, 0, 0],
    green: [0, 128, 0],
    blue: [0, 0, 255],
    yellow: [255, 255, 0],
    cyan: [0, 255, 255],
    aqua: [0, 255, 255],
    magenta: [255, 0, 255],
    fuchsia: [255, 0, 255],
    orange: [255, 165, 0],
    purple: [128, 0, 128],
    pink: [255, 192, 203],
    gray: [128, 128, 128],
    grey: [128, 128, 128],
    silver: [192, 192, 192],
    maroon: [128, 0, 0],
    olive: [128, 128, 0],
    lime: [0, 255, 0],
    teal: [0, 128, 128],
    navy: [0, 0, 128],
    indigo: [75, 0, 130],
    gold: [255, 215, 0],
    coral: [255, 127, 80],
    tomato: [255, 99, 71],
    crimson: [220, 20, 60],
    violet: [238, 130, 238],
    brown: [165, 42, 42]
  });

  function clamp(value, low, high) {
    return Math.min(high, Math.max(low, value));
  }

  function toByte(value) {
    return clamp(Math.round(Number(value)), 0, 255);
  }

  function toHexByte(value) {
    return toByte(value).toString(16).padStart(2, '0');
  }

  function rgbToHex(rgb) {
    return `#${toHexByte(rgb.r)}${toHexByte(rgb.g)}${toHexByte(rgb.b)}`;
  }

  function rgbToRgbString(rgb) {
    const r = toByte(rgb.r);
    const g = toByte(rgb.g);
    const b = toByte(rgb.b);
    const alpha = rgb.a === undefined ? 1 : clamp(Number(rgb.a), 0, 1);
    if (alpha < 1) return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 100) / 100})`;
    return `rgb(${r}, ${g}, ${b})`;
  }

  function rgbToHsl(rgb) {
    const r = toByte(rgb.r) / 255;
    const g = toByte(rgb.g) / 255;
    const b = toByte(rgb.b) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lightness = (max + min) / 2;
    let hue = 0;
    let saturation = 0;
    if (max !== min) {
      const delta = max - min;
      saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
      if (max === r) hue = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
      else if (max === g) hue = ((b - r) / delta + 2) * 60;
      else hue = ((r - g) / delta + 4) * 60;
    }
    return {
      h: Math.round(hue) % 360,
      s: Math.round(saturation * 100),
      l: Math.round(lightness * 100)
    };
  }

  /** Convert HSL (hue in degrees, saturation and lightness from 0 to 1). */
  function hslToRgb(hue, saturation, lightness) {
    const h = ((Number(hue) % 360) + 360) % 360;
    const s = clamp(Number(saturation), 0, 1);
    const l = clamp(Number(lightness), 0, 1);
    const a = s * Math.min(l, 1 - l);
    const channel = (n) => {
      const k = (n + h / 30) % 12;
      return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
    };
    return {
      r: Math.round(channel(0) * 255),
      g: Math.round(channel(8) * 255),
      b: Math.round(channel(4) * 255)
    };
  }

  function rgbToHslString(rgb) {
    const hsl = rgbToHsl(rgb);
    return `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
  }

  function formatColor(rgb, format) {
    const normalized = String(format || '').toLowerCase();
    if (normalized === 'rgb') return rgbToRgbString(rgb);
    if (normalized === 'hsl') return rgbToHslString(rgb);
    return rgbToHex(rgb);
  }

  function nextColorFormat(format) {
    const index = FORMATS.indexOf(String(format || '').toLowerCase());
    return FORMATS[(index + 1) % FORMATS.length];
  }

  function parseHex(raw) {
    if (!/^#[0-9a-f]+$/.test(raw)) return null;
    const digits = raw.slice(1);
    if (digits.length === 3 || digits.length === 4) {
      return {
        r: parseInt(digits[0] + digits[0], 16),
        g: parseInt(digits[1] + digits[1], 16),
        b: parseInt(digits[2] + digits[2], 16),
        a: digits.length === 4 ? parseInt(digits[3] + digits[3], 16) / 255 : 1
      };
    }
    if (digits.length === 6 || digits.length === 8) {
      return {
        r: parseInt(digits.slice(0, 2), 16),
        g: parseInt(digits.slice(2, 4), 16),
        b: parseInt(digits.slice(4, 6), 16),
        a: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1
      };
    }
    return null;
  }

  function parseChannel(text, max) {
    const value = text.trim();
    if (!value) return null;
    const percent = value.endsWith('%');
    const numericText = percent ? value.slice(0, -1) : value;
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(numericText)) return null;
    const numeric = Number(numericText);
    if (!Number.isFinite(numeric)) return null;
    if (percent) return clamp((numeric / 100) * max, 0, max);
    if (numeric < 0) return 0;
    if (numeric > max) return max;
    return numeric;
  }

  function parsePercentOrUnit(text) {
    const value = text.trim();
    if (!value) return null;
    const percent = value.endsWith('%');
    const numericText = percent ? value.slice(0, -1) : value;
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(numericText)) return null;
    const numeric = Number(numericText);
    if (!Number.isFinite(numeric)) return null;
    if (percent) return clamp(numeric / 100, 0, 1);
    if (numeric < 0) return 0;
    if (numeric > 1) return 1;
    return numeric;
  }

  function parseAngle(text) {
    const value = text.trim().toLowerCase();
    let factor = 1;
    let numberText = value;
    if (value.endsWith('deg')) numberText = value.slice(0, -3);
    else if (value.endsWith('turn')) { numberText = value.slice(0, -4); factor = 360; }
    else if (value.endsWith('rad')) { numberText = value.slice(0, -3); factor = 180 / Math.PI; }
    else if (value.endsWith('grad')) { numberText = value.slice(0, -4); factor = 0.9; }
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(numberText)) return null;
    const numeric = Number(numberText);
    if (!Number.isFinite(numeric)) return null;
    return ((numeric * factor) % 360 + 360) % 360;
  }

  function splitArguments(inner) {
    return inner
      .replace(/\//g, ' ')
      .split(/[\s,]+/)
      .filter(Boolean);
  }

  function parseAlpha(text) {
    if (text === undefined) return 1;
    const percent = text.endsWith('%');
    const numericText = percent ? text.slice(0, -1) : text;
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(numericText)) return null;
    const numeric = Number(numericText);
    if (!Number.isFinite(numeric)) return null;
    return percent ? clamp(numeric / 100, 0, 1) : clamp(numeric, 0, 1);
  }

  /**
   * Parse a CSS-style colour string. Returns {r,g,b,a,hex} or null.
   * Supported forms: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(),
   * hsl()/hsla(), and a small set of common colour names.
   */
  function parseColor(input) {
    if (typeof input !== 'string') return null;
    const text = input.trim().toLowerCase();
    if (!text || text.length > 120) return null;
    let parsed = null;

    if (text[0] === '#') {
      parsed = parseHex(text);
    } else if (Object.prototype.hasOwnProperty.call(NAMED_COLORS, text)) {
      const named = NAMED_COLORS[text];
      parsed = { r: named[0], g: named[1], b: named[2], a: 1 };
    } else {
      const match = /^(rgba?|hsla?)\(([^()]*)\)$/.exec(text);
      if (match) {
        const fn = match[1];
        const parts = splitArguments(match[2]);
        if (fn.startsWith('rgb') && (parts.length === 3 || parts.length === 4)) {
          const r = parseChannel(parts[0], 255);
          const g = parseChannel(parts[1], 255);
          const b = parseChannel(parts[2], 255);
          const a = parts.length === 4 ? parseAlpha(parts[3]) : 1;
          if (r !== null && g !== null && b !== null && a !== null) {
            parsed = { r: Math.round(r), g: Math.round(g), b: Math.round(b), a };
          }
        } else if (fn.startsWith('hsl') && (parts.length === 3 || parts.length === 4)) {
          const hue = parseAngle(parts[0]);
          const saturation = parsePercentOrUnit(parts[1]);
          const lightness = parsePercentOrUnit(parts[2]);
          const a = parts.length === 4 ? parseAlpha(parts[3]) : 1;
          if (hue !== null && saturation !== null && lightness !== null && a !== null) {
            const rgb = hslToRgb(hue, saturation, lightness);
            parsed = { r: rgb.r, g: rgb.g, b: rgb.b, a };
          }
        }
      }
    }

    if (!parsed) return null;
    const r = toByte(parsed.r);
    const g = toByte(parsed.g);
    const b = toByte(parsed.b);
    const a = clamp(Number.isFinite(parsed.a) ? parsed.a : 1, 0, 1);
    return { r, g, b, a, hex: rgbToHex({ r, g, b }) };
  }

  /** Pick dark or light text so a label stays readable on a swatch. */
  function textColorFor(rgb) {
    const linear = (value) => {
      const channel = toByte(value) / 255;
      return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
    };
    const luminance = 0.2126 * linear(rgb.r) + 0.7152 * linear(rgb.g) + 0.0722 * linear(rgb.b);
    const darkLuminance = 0.2126 * linear(11) + 0.7152 * linear(13) + 0.0722 * linear(18);
    const contrastWithDark = (Math.max(luminance, darkLuminance) + 0.05) / (Math.min(luminance, darkLuminance) + 0.05);
    const contrastWithWhite = 1.05 / (luminance + 0.05);
    return contrastWithDark >= contrastWithWhite ? '#0b0d12' : '#ffffff';
  }

  return {
    FORMATS,
    NAMED_COLORS,
    parseColor,
    formatColor,
    nextColorFormat,
    rgbToHex,
    rgbToRgbString,
    rgbToHsl,
    rgbToHslString,
    hslToRgb,
    textColorFor,
    clamp
  };
});
