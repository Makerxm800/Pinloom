'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_HOTKEY = 'F1';
const DEFAULT_SETTINGS = Object.freeze({
  hotkey: DEFAULT_HOTKEY,
  saveFolder: '',
  startOnLogin: false
});

function isValidHotkey(value) {
  if (typeof value !== 'string') return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  const hotkey = value.trim();
  return Boolean(hotkey) && hotkey.length <= 80;
}

function normalizeSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  return {
    hotkey: isValidHotkey(input.hotkey) ? input.hotkey.trim() : DEFAULT_HOTKEY,
    saveFolder: typeof input.saveFolder === 'string' && !/[\u0000-\u001f\u007f]/.test(input.saveFolder)
      ? input.saveFolder.trim()
      : '',
    startOnLogin: input.startOnLogin === true
  };
}

class SettingsStore {
  constructor({ filePath, fsImpl = fs }) {
    this.filePath = filePath;
    this.fs = fsImpl;
    this.settings = { ...DEFAULT_SETTINGS };
  }

  load() {
    try {
      const raw = this.fs.readFileSync(this.filePath, 'utf8');
      this.settings = normalizeSettings(JSON.parse(raw));
    } catch (error) {
      if (error && error.code !== 'ENOENT') {
        console.warn(`[Pinloom] Could not read settings, using defaults: ${error.message}`);
      }
      this.settings = { ...DEFAULT_SETTINGS };
    }
    return this.get();
  }

  get() {
    return { ...this.settings };
  }

  save(patch) {
    const next = normalizeSettings({ ...this.settings, ...(patch || {}) });
    this.fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tempFile = `${this.filePath}.${process.pid}.tmp`;
    try {
      this.fs.writeFileSync(tempFile, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
      this.fs.renameSync(tempFile, this.filePath);
    } catch (error) {
      try { this.fs.unlinkSync(tempFile); } catch { /* ignore */ }
      throw error;
    }
    this.settings = next;
    return this.get();
  }
}

module.exports = {
  DEFAULT_HOTKEY,
  DEFAULT_SETTINGS,
  isValidHotkey,
  normalizeSettings,
  SettingsStore
};
