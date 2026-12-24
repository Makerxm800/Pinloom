/* Pure helpers for rich clipboard pins: HTML sanitising, GIF inspection,
 * text sizing, file path input and paste planning. Works in Node and the
 * sandboxed pin renderer. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PinloomPinContent = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPinloomPinContent() {
  'use strict';

  const MAX_HTML_INPUT = 300000;
  const MAX_HTML_OUTPUT = 120000;
  const MAX_TEXT = 20000;
  const MAX_IMAGE_DATA_URL = 2000000;

  const ALLOWED_TAGS = new Set([
    'a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ins', 'sub', 'sup',
    'code', 'pre', 'blockquote', 'br', 'p', 'div', 'span', 'ul', 'ol', 'li',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tfoot', 'tr',
    'td', 'th', 'hr', 'img', 'kbd', 'mark', 'small'
  ]);
  const VOID_TAGS = new Set(['br', 'hr', 'img']);
  const DROP_CONTENT_TAGS = new Set([
    'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template',
    'head', 'title', 'noscript', 'textarea', 'select', 'option', 'frameset',
    'frame', 'applet', 'audio', 'video', 'canvas'
  ]);
  const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp']);

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function decodeEntities(value) {
    return String(value)
      .replace(/&#x([0-9a-f]+);?/gi, (_match, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      })
      .replace(/&#(\d+);?/g, (_match, dec) => {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      })
      .replace(/&nbsp;/gi, ' ')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&');
  }

  function escapeAttribute(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function parseAttributes(source) {
    const attributes = [];
    const pattern = /([a-zA-Z_:][a-zA-Z0-9_:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let match;
    while ((match = pattern.exec(source))) {
      const value = match[2] !== undefined ? match[2] : match[3] !== undefined ? match[3] : match[4] !== undefined ? match[4] : '';
      attributes.push({ name: match[1].toLowerCase(), value });
    }
    return attributes;
  }

  function safeHref(raw) {
    const decoded = decodeEntities(raw).replace(/[\u0000-\u0020\u007f]+/g, '').trim();
    if (!/^(https?:|mailto:)/i.test(decoded)) return '';
    if (decoded.length > 2048) return '';
    return decoded;
  }

  function safeImageSrc(raw) {
    const value = String(raw || '').trim();
    if (!value || value.length > MAX_IMAGE_DATA_URL) return '';
    if (!/^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i.test(value)) return '';
    return value;
  }

  function safeInteger(raw, min, max) {
    const value = Number.parseInt(String(raw || '').trim(), 10);
    if (!Number.isFinite(value) || value < min || value > max) return null;
    return String(value);
  }

  function buildAttributes(tag, source) {
    let out = '';
    const seen = new Set();
    const add = (name, value) => {
      if (seen.has(name)) return;
      seen.add(name);
      out += ` ${name}="${escapeAttribute(value)}"`;
    };
    const seenRaw = new Set();
    for (const attribute of parseAttributes(source)) {
      const key = attribute.name;
      if (seenRaw.has(key)) continue;
      seenRaw.add(key);
      const value = attribute.value;
      if (key === 'title') add('title', decodeEntities(value).replace(/\s+/g, ' ').trim().slice(0, 240));
      else if (tag === 'a' && key === 'href') {
        const href = safeHref(value);
        if (href) add('href', href);
      } else if (tag === 'img' && key === 'src') {
        const src = safeImageSrc(value);
        if (src) add('src', src);
      } else if (tag === 'img' && key === 'alt') add('alt', decodeEntities(value).slice(0, 300));
      else if (tag === 'img' && (key === 'width' || key === 'height')) {
        const size = safeInteger(value, 1, 4096);
        if (size) add(key, size);
      } else if ((tag === 'td' || tag === 'th') && (key === 'colspan' || key === 'rowspan')) {
        const span = safeInteger(value, 1, 20);
        if (span) add(key, span);
      }
    }
    if (tag === 'a') add('rel', 'noopener noreferrer nofollow');
    return out;
  }

  /**
   * Reduce clipboard HTML to a small safe subset. Unknown tags are removed
   * but their text remains. Script-like elements lose their content. Only
   * safe links, inline data images, table spans, sizes and titles survive.
   */
  function sanitizeRichText(input) {
    if (typeof input !== 'string' || !input) return '';
    const source = input.slice(0, MAX_HTML_INPUT);
    const tokenPattern = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\/?([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g;
    let out = '';
    let lastIndex = 0;
    let dropTag = null;
    let dropDepth = 0;
    let skippedAnchors = 0;

    const appendText = (text) => {
      if (!text || dropDepth > 0) return;
      out += text.replace(/</g, '&lt;');
    };

    let match;
    while ((match = tokenPattern.exec(source))) {
      appendText(source.slice(lastIndex, match.index));
      lastIndex = tokenPattern.lastIndex;
      const raw = match[0];
      if (out.length > MAX_HTML_OUTPUT) { lastIndex = source.length; break; }
      if (raw.startsWith('<!--') || raw.startsWith('<!')) continue;
      const name = String(match[1] || '').toLowerCase();
      if (!name) continue;
      const closing = raw.startsWith('</');
      const attributes = match[2] || '';
      if (dropDepth > 0) {
        if (name === dropTag) {
          if (closing) dropDepth -= 1;
          else if (!/\/\s*$/.test(attributes)) dropDepth += 1;
          if (dropDepth <= 0) { dropDepth = 0; dropTag = null; }
        }
        continue;
      }
      if (DROP_CONTENT_TAGS.has(name)) {
        if (closing) continue;
        if (VOID_TAGS.has(name) || /\/\s*$/.test(attributes)) continue;
        dropTag = name;
        dropDepth = 1;
        continue;
      }
      if (!ALLOWED_TAGS.has(name)) continue;
      if (VOID_TAGS.has(name)) {
        if (closing) continue;
        const built = buildAttributes(name, attributes);
        if (name === 'img' && !/ src="/.test(built)) continue;
        out += `<${name}${built}>`;
      } else if (closing) {
        if (name === 'a' && skippedAnchors > 0) {
          skippedAnchors -= 1;
          continue;
        }
        out += `</${name}>`;
      } else {
        const built = buildAttributes(name, attributes);
        if (name === 'a' && !/ href="/.test(built)) {
          if (!/\/\s*$/.test(attributes)) skippedAnchors += 1;
          continue;
        }
        out += `<${name}${built}>`;
        if (/\/\s*$/.test(attributes)) out += `</${name}>`;
      }
    }
    if (dropDepth === 0 && out.length <= MAX_HTML_OUTPUT) appendText(source.slice(lastIndex));
    return out.slice(0, MAX_HTML_OUTPUT).trim();
  }

  function htmlToText(html) {
    if (typeof html !== 'string' || !html) return '';
    let text = html
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|pre)>/gi, '\n')
      .replace(/<[^>]*>/g, ' ');
    text = decodeEntities(text).replace(/\u0000/g, '');
    return text
      .split(/\r?\n/)
      .map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function hasRichTextContent(html) {
    const sanitized = sanitizeRichText(html);
    if (!sanitized) return false;
    if (/<img\b/i.test(sanitized)) return true;
    return htmlToText(sanitized).length > 0;
  }

  function normalizeTextPin(input) {
    if (typeof input !== 'string') return '';
    let text = input.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').trimEnd();
    if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}…`;
    return text;
  }

  function textPreview(input, limit = 44) {
    const collapsed = String(input || '').replace(/\s+/g, ' ').trim();
    if (!collapsed) return '';
    if (collapsed.length <= limit) return collapsed;
    return `${collapsed.slice(0, Math.max(1, limit - 1))}…`;
  }

  function makePinTitle(kind, text) {
    const preview = textPreview(text);
    if (preview) return `Pinloom — ${preview}`;
    if (kind === 'html') return 'Pinloom — Rich text pin';
    if (kind === 'text') return 'Pinloom — Text pin';
    if (kind === 'gif') return 'Pinloom — GIF pin';
    return 'Pinloom — Pin';
  }

  function estimateTextPinSize(text, kind = 'text') {
    const lines = String(text || '').split(/\r?\n/);
    let maxChars = 1;
    for (const line of lines) maxChars = Math.max(maxChars, line.length);
    const longest = Math.min(maxChars, 44);
    const isHtml = kind === 'html';
    const width = Math.round(clamp(longest * 8.2 + 40, isHtml ? 220 : 180, 460));
    const charsPerLine = Math.max(12, Math.floor((width - 36) / 8.2));
    let wrappedLines = 0;
    for (const line of lines) wrappedLines += Math.max(1, Math.ceil(line.length / charsPerLine));
    const height = Math.round(clamp(wrappedLines * (isHtml ? 25 : 22) + (isHtml ? 62 : 42), isHtml ? 132 : 84, 520));
    return { width, height, aspect: width / height };
  }

  function toBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (input && input.type === 'Buffer' && Array.isArray(input.data)) return Uint8Array.from(input.data);
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    return null;
  }

  function skipSubBlocks(bytes, start) {
    let pos = start;
    while (pos < bytes.length) {
      const size = bytes[pos];
      pos += 1;
      if (size === 0) return pos;
      pos += size;
    }
    return bytes.length;
  }

  /**
   * Read the header and count image frames in a GIF87a/GIF89a byte stream.
   * Returns null when the data is not a valid GIF.
   */
  function parseGifInfo(input) {
    const bytes = toBytes(input);
    if (!bytes || bytes.length < 13) return null;
    const header = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
    if (header !== 'GIF87a' && header !== 'GIF89a') return null;
    const width = bytes[6] | (bytes[7] << 8);
    const height = bytes[8] | (bytes[9] << 8);
    if (!width || !height) return null;
    const packed = bytes[10];
    let pos = 13;
    if (packed & 0x80) pos += 3 * (1 << ((packed & 0x07) + 1));
    let frames = 0;
    while (pos < bytes.length) {
      const marker = bytes[pos];
      pos += 1;
      if (marker === 0x3b) break;
      if (marker === 0x21) {
        if (pos >= bytes.length) break;
        pos += 1;
        pos = skipSubBlocks(bytes, pos);
      } else if (marker === 0x2c) {
        if (pos + 9 > bytes.length) break;
        const localPacked = bytes[pos + 8];
        pos += 9;
        if (localPacked & 0x80) pos += 3 * (1 << ((localPacked & 0x07) + 1));
        if (pos >= bytes.length) break;
        pos += 1;
        pos = skipSubBlocks(bytes, pos);
        frames += 1;
      } else {
        break;
      }
    }
    if (frames < 1) return null;
    return {
      version: header,
      width,
      height,
      frames,
      animated: frames > 1
    };
  }

  /**
   * Return a local path when the pasted text is a single image-file path or
   * file:// URI. Remote URLs and other extensions return null.
   */
  function parseFilePathInput(text) {
    if (typeof text !== 'string') return null;
    let value = text.trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1).trim();
    }
    if (!value || /[\r\n]/.test(value) || value.length > 4096) return null;
    if (/^file:\/\//i.test(value)) {
      try {
        const withoutScheme = value.replace(/^file:\/\//i, '');
      if (/^[^/][^/]*\//.test(withoutScheme) && !/^localhost\//i.test(withoutScheme)) return null;
      value = decodeURIComponent(withoutScheme.replace(/^localhost/i, ''));
      } catch {
        return null;
      }
      if (/^\/[a-zA-Z]:\//.test(value)) value = value.slice(1);
    } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
      return null;
    }
    if (/["<>|?*]/.test(value)) return null;
    const match = /\.([a-z0-9]+)$/i.exec(value);
    if (!match || !IMAGE_EXTENSIONS.has(match[1].toLowerCase())) return null;
    return value;
  }

  /**
   * Decide which pin kind to create from clipboard capabilities and flags.
   * Priority: animated GIF, image, colour, image file path, rich text, text.
   */
  function planPaste({ hasGif = false, hasImage = false, isColor = false, isImagePath = false, hasRichText = false, hasText = false } = {}) {
    if (hasGif) return 'gif';
    if (hasImage) return 'image';
    if (isColor) return 'color';
    if (isImagePath) return 'path';
    if (hasRichText) return 'html';
    if (hasText) return 'text';
    return 'none';
  }

  return {
    MAX_HTML_INPUT,
    MAX_HTML_OUTPUT,
    MAX_TEXT,
    ALLOWED_TAGS,
    sanitizeRichText,
    htmlToText,
    hasRichTextContent,
    normalizeTextPin,
    textPreview,
    makePinTitle,
    estimateTextPinSize,
    parseGifInfo,
    parseFilePathInput,
    planPaste
  };
});
