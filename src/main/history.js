'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HISTORY_VERSION = 1;
const DEFAULT_HISTORY_LIMIT = 100;
const SAFE_ID = /^[a-zA-Z0-9_-]{1,80}$/;

function isSafeId(id) {
  return typeof id === 'string' && SAFE_ID.test(id);
}

function toPositiveInt(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object' || !isSafeId(raw.id)) return null;
  const createdAt = Number(raw.createdAt);
  if (!Number.isFinite(createdAt) || createdAt < 0) return null;
  return {
    id: raw.id,
    createdAt: Math.round(createdAt),
    width: toPositiveInt(raw.width),
    height: toPositiveInt(raw.height),
    bytes: toPositiveInt(raw.bytes),
    favorite: raw.favorite === true
  };
}

class HistoryStore {
  constructor({ indexPath, imagesDir, thumbsDir, limit = DEFAULT_HISTORY_LIMIT, fsImpl = fs }) {
    this.indexPath = indexPath;
    this.imagesDir = imagesDir;
    this.thumbsDir = thumbsDir;
    this.limit = Math.max(1, Number(limit) || DEFAULT_HISTORY_LIMIT);
    this.fs = fsImpl;
    this.entries = [];
  }

  init() {
    this.fs.mkdirSync(this.imagesDir, { recursive: true });
    this.fs.mkdirSync(this.thumbsDir, { recursive: true });
    this.entries = this._readIndex();
    return this.list();
  }

  _readIndex() {
    let parsed;
    try {
      parsed = JSON.parse(this.fs.readFileSync(this.indexPath, 'utf8'));
    } catch (error) {
      if (error && error.code !== 'ENOENT') {
        console.warn(`[Pinloom] Could not read history index: ${error.message}`);
      }
      return [];
    }
    const rawEntries = parsed && Array.isArray(parsed.entries) ? parsed.entries : [];
    const seen = new Set();
    const entries = [];
    for (const raw of rawEntries) {
      const entry = normalizeEntry(raw);
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      entries.push(entry);
    }
    entries.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
    return entries.slice(0, this.limit);
  }

  _writeIndex() {
    this.fs.mkdirSync(path.dirname(this.indexPath), { recursive: true });
    const payload = { version: HISTORY_VERSION, entries: this.entries };
    const tempFile = `${this.indexPath}.${process.pid}.tmp`;
    try {
      this.fs.writeFileSync(tempFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      this.fs.renameSync(tempFile, this.indexPath);
    } catch (error) {
      try { this.fs.unlinkSync(tempFile); } catch { /* ignore */ }
      throw error;
    }
  }

  _removeFiles(id) {
    for (const file of [this.imagePath(id), this.thumbPath(id)]) {
      try { this.fs.unlinkSync(file); } catch { /* already gone */ }
    }
  }

  imagePath(id) {
    if (!isSafeId(id)) throw new Error('Invalid history id');
    return path.join(this.imagesDir, `${id}.png`);
  }

  thumbPath(id) {
    if (!isSafeId(id)) throw new Error('Invalid history id');
    return path.join(this.thumbsDir, `${id}.jpg`);
  }

  list() {
    return this.entries.map((entry) => ({ ...entry }));
  }

  has(id) {
    return this.entries.some((entry) => entry.id === id);
  }

  /**
   * Add a PNG and its JPEG thumbnail. Returns the new entry.
   * The entry id must be unique and URL-safe.
   */
  add({ id, png, thumbJpeg, width, height, createdAt = Date.now() }) {
    if (!isSafeId(id)) throw new Error('Invalid history id');
    if (!png || !png.length) throw new Error('History image is empty');
    if (this.has(id)) throw new Error('History id already exists');

    const entry = normalizeEntry({ id, createdAt, width, height, bytes: png.length });
    if (!entry) throw new Error('Invalid history entry');

    this.fs.mkdirSync(this.imagesDir, { recursive: true });
    this.fs.mkdirSync(this.thumbsDir, { recursive: true });
    const imageFile = this.imagePath(id);
    const thumbFile = this.thumbPath(id);
    try {
      this.fs.writeFileSync(imageFile, png);
      this.fs.writeFileSync(thumbFile, thumbJpeg && thumbJpeg.length ? thumbJpeg : png);
    } catch (error) {
      for (const file of [imageFile, thumbFile]) {
        try { this.fs.unlinkSync(file); } catch { /* ignore */ }
      }
      throw error;
    }

    this.entries.unshift(entry);
    this.entries.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
    const removed = this.entries.splice(this.limit);
    try {
      this._writeIndex();
    } catch (error) {
      this.entries = this.entries.filter((item) => item.id !== id);
      this.entries.push(...removed);
      this.entries.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
      for (const file of [imageFile, thumbFile]) {
        try { this.fs.unlinkSync(file); } catch { /* ignore */ }
      }
      throw error;
    }
    for (const old of removed) this._removeFiles(old.id);
    return { ...entry };
  }

  remove(id) {
    const index = this.entries.findIndex((entry) => entry.id === id);
    if (index === -1) return false;
    const [removed] = this.entries.splice(index, 1);
    try {
      this._writeIndex();
    } catch (error) {
      this.entries.splice(index, 0, removed);
      throw error;
    }
    this._removeFiles(id);
    return true;
  }

  clear() {
    const old = this.entries.slice();
    this.entries = [];
    try {
      this._writeIndex();
    } catch (error) {
      this.entries = old;
      throw error;
    }
    for (const entry of old) this._removeFiles(entry.id);
    return old.length;
  }

  setFavorite(id, favorite) {
    const entry = this.entries.find((item) => item.id === id);
    if (!entry) return false;
    const previous = entry.favorite;
    entry.favorite = Boolean(favorite);
    try {
      this._writeIndex();
    } catch (error) {
      entry.favorite = previous;
      throw error;
    }
    return true;
  }
}

/**
 * Copy entries that exist in source but not in target. Existing target entries
 * win, so this is safe to call when switching portable mode in either direction.
 */
function mergeHistoryStores(source, target, { strict = false } = {}) {
  let copied = 0;
  const sourceEntries = source.list().reverse(); // oldest first
  for (const entry of sourceEntries) {
    if (target.has(entry.id)) continue;
    let png;
    let thumbJpeg;
    try {
      png = source.fs.readFileSync(source.imagePath(entry.id));
      thumbJpeg = source.fs.readFileSync(source.thumbPath(entry.id));
    } catch (error) {
      // In strict mode (portable mode switch) a missing source image
      // stops the switch instead of silently dropping the capture.
      if (strict) throw new Error(`History capture ${entry.id} could not be copied: ${error.message}`);
      continue; // source image is missing; skip it
    }
    try {
      target.add({ ...entry, png, thumbJpeg });
      copied += 1;
    } catch (error) {
      if (strict) throw new Error(`History capture ${entry.id} could not be copied: ${error.message}`);
      console.warn(`[Pinloom] Could not merge history entry ${entry.id}: ${error.message}`);
    }
  }
  return copied;
}

function makeHistoryId(now = new Date(), randomBytes = () => '000000') {
  const pad = (value) => String(value).padStart(2, '0');
  const stamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '-',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds())
  ].join('');
  return `${stamp}-${randomBytes()}`;
}

module.exports = {
  HISTORY_VERSION,
  DEFAULT_HISTORY_LIMIT,
  isSafeId,
  normalizeEntry,
  HistoryStore,
  mergeHistoryStores,
  makeHistoryId
};
