'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PIN_STATE_VERSION = 1;
const PIN_RECORD_LIMIT = 100;
const SAFE_FILE = /^[a-z0-9][a-z0-9._-]{0,80}$/i;
const IMAGE_EXTENSIONS = new Set(['png', 'gif', 'jpg', 'jpeg', 'webp', 'bmp']);

function normalizeBounds(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  const width = Number(raw.width);
  const height = Number(raw.height);
  if (![x, y, width, height].every(Number.isFinite)) return null;
  if (width < 32 || height < 32 || width > 100000 || height > 100000) return null;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

function normalizeTransform(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const numeric = Number(source.rotation);
  const steps = Number.isFinite(numeric) ? Math.round(numeric / 90) : 0;
  return {
    rotation: ((steps * 90) % 360 + 360) % 360,
    flipH: Boolean(source.flipH),
    flipV: Boolean(source.flipV)
  };
}

function normalizeGroupId(value) {
  if (typeof value !== 'string') return null;
  const match = /^g(\d{1,9})$/.exec(value.trim());
  return match ? `g${Number(match[1])}` : null;
}

function safeImageFile(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  if (!SAFE_FILE.test(name) || name.includes('..')) return null;
  const ext = path.extname(name).slice(1).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext) ? name : null;
}

function safeText(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function normalizePinRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind;
  if (!['image', 'gif', 'text', 'html', 'color'].includes(kind)) return null;
  const bounds = normalizeBounds(raw.bounds);
  if (!bounds) return null;
  let opacity = Number(raw.opacity);
  opacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0.3, opacity)) : 1;
  const record = {
    kind,
    bounds,
    opacity,
    transform: normalizeTransform(raw.transform),
    groupId: normalizeGroupId(raw.groupId),
    thumbnail: raw.thumbnail === true,
    file: null,
    text: '',
    html: '',
    color: '',
    label: '',
    textColor: ''
  };
  if (kind === 'image' || kind === 'gif') {
    record.file = safeImageFile(raw.file);
    if (!record.file) return null;
  } else if (kind === 'text') {
    record.text = safeText(raw.text, 200000);
    if (!record.text.trim()) return null;
  } else if (kind === 'html') {
    record.html = safeText(raw.html, 500000);
    if (!record.html.trim()) return null;
  } else if (kind === 'color') {
    const color = safeText(raw.color, 32).trim();
    if (!/^#[0-9a-f]{3,8}$/i.test(color)) return null;
    record.color = color;
    record.label = safeText(raw.label, 64);
    record.textColor = /^#[0-9a-f]{3,8}$/i.test(String(raw.textColor || '')) ? raw.textColor : '#ffffff';
  }
  return record;
}

function maxGroupNumber(records) {
  let max = 0;
  for (const record of Array.isArray(records) ? records : []) {
    const id = record && normalizeGroupId(record.groupId);
    if (id) max = Math.max(max, Number(id.slice(1)));
  }
  return max;
}

function normalizeState(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const pins = [];
  const seenFiles = new Set();
  for (const item of Array.isArray(source.pins) ? source.pins : []) {
    if (pins.length >= PIN_RECORD_LIMIT) break;
    const record = normalizePinRecord(item);
    if (!record) continue;
    if (record.file) {
      if (seenFiles.has(record.file)) continue;
      seenFiles.add(record.file);
    }
    pins.push(record);
  }
  let groupCounter = Number(source.groupCounter);
  groupCounter = Number.isInteger(groupCounter) && groupCounter > 0 ? Math.min(groupCounter, 999999999) : 0;
  return { version: PIN_STATE_VERSION, pins, groupCounter: Math.max(groupCounter, maxGroupNumber(pins)) };
}

/**
 * Keeps pinned windows across restarts: a small JSON index plus one image file
 * per image or GIF pin in the app data folder. Corrupt or missing data is
 * dropped instead of failing the app start.
 */
class PinSessionStore {
  constructor({ dir, fsImpl = fs }) {
    this.dir = dir;
    this.fs = fsImpl;
    this.statePath = path.join(dir, 'state.json');
  }

  load() {
    try {
      const raw = this.fs.readFileSync(this.statePath, 'utf8');
      return normalizeState(JSON.parse(raw));
    } catch (error) {
      if (error && error.code !== 'ENOENT') {
        console.warn(`[Pinloom] Saved pins could not be read: ${error.message}`);
      }
      return { version: PIN_STATE_VERSION, pins: [], groupCounter: 0 };
    }
  }

  save(state, { prune = true } = {}) {
    const normalized = normalizeState(state);
    this.fs.mkdirSync(this.dir, { recursive: true });
    const tempFile = `${this.statePath}.${process.pid}.tmp`;
    try {
      this.fs.writeFileSync(tempFile, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
      this.fs.renameSync(tempFile, this.statePath);
    } catch (error) {
      try { this.fs.unlinkSync(tempFile); } catch { /* ignore */ }
      throw error;
    }
    if (prune) this.pruneFiles(new Set(normalized.pins.map((pin) => pin.file).filter(Boolean)));
    return normalized;
  }

  pruneFiles(keep) {
    let names = [];
    try {
      names = this.fs.readdirSync(this.dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (name === 'state.json' || name.endsWith('.tmp') || keep.has(name)) continue;
      if (!safeImageFile(name)) continue;
      try { this.fs.unlinkSync(path.join(this.dir, name)); } catch { /* ignore */ }
    }
  }

  imagePath(fileName) {
    const safe = safeImageFile(fileName);
    if (!safe) return null;
    return path.join(this.dir, safe);
  }

  writeImage(fileName, buffer) {
    const target = this.imagePath(fileName);
    if (!target || !buffer || !buffer.length) return false;
    this.fs.mkdirSync(this.dir, { recursive: true });
    this.fs.writeFileSync(target, buffer);
    return true;
  }

  readImage(fileName) {
    const target = this.imagePath(fileName);
    if (!target) return null;
    try {
      return this.fs.readFileSync(target);
    } catch {
      return null;
    }
  }

  deleteImage(fileName) {
    const target = this.imagePath(fileName);
    if (!target) return;
    try { this.fs.unlinkSync(target); } catch { /* already gone */ }
  }

  clear() {
    this.pruneFiles(new Set());
    try { this.fs.unlinkSync(this.statePath); } catch { /* already gone */ }
  }
}

module.exports = {
  PIN_STATE_VERSION,
  PIN_RECORD_LIMIT,
  normalizeBounds,
  normalizeTransform,
  normalizeGroupId,
  normalizePinRecord,
  normalizeState,
  maxGroupNumber,
  PinSessionStore
};
