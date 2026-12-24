'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_HOTKEY = 'F1';
const DEFAULT_EXTRA_HOTKEYS = Object.freeze({
  paste: 'F2',
  togglePins: 'F3',
  repeatRegion: 'F4'
});
const EXTRA_HOTKEY_FIELDS = Object.freeze({
  paste: 'pasteHotkey',
  togglePins: 'togglePinsHotkey',
  repeatRegion: 'repeatRegionHotkey'
});
const DEFAULT_SETTINGS = Object.freeze({
  hotkey: DEFAULT_HOTKEY,
  pasteHotkey: DEFAULT_EXTRA_HOTKEYS.paste,
  togglePinsHotkey: DEFAULT_EXTRA_HOTKEYS.togglePins,
  repeatRegionHotkey: DEFAULT_EXTRA_HOTKEYS.repeatRegion,
  saveFolder: '',
  startOnLogin: false,
  restorePins: true,
  theme: 'device',
  captureDelay: 0,
  lastRegion: null
});

function isValidHotkey(value) {
  if (typeof value !== 'string') return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  const hotkey = value.trim();
  return Boolean(hotkey) && hotkey.length <= 80;
}

function normalizeOptionalHotkey(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (value === '' || value === false) return '';
  return isValidHotkey(value) ? value.trim() : fallback;
}

function normalizeRegion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  const width = Number(raw.width);
  const height = Number(raw.height);
  if (![x, y, width, height].every(Number.isFinite)) return null;
  if (width < 1 || height < 1 || width > 100000 || height > 100000) return null;
  if (Math.abs(x) > 1000000 || Math.abs(y) > 1000000) return null;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

const THEMES = Object.freeze(['device', 'light', 'dark']);
const CAPTURE_DELAYS = Object.freeze([0, 3, 5]);

function normalizeTheme(value) {
  return THEMES.includes(value) ? value : 'device';
}

function normalizeCaptureDelay(value) {
  const numeric = Number(value);
  return CAPTURE_DELAYS.includes(numeric) ? numeric : 0;
}

function normalizeSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  return {
    hotkey: isValidHotkey(input.hotkey) ? input.hotkey.trim() : DEFAULT_HOTKEY,
    pasteHotkey: normalizeOptionalHotkey(input.pasteHotkey, DEFAULT_EXTRA_HOTKEYS.paste),
    togglePinsHotkey: normalizeOptionalHotkey(input.togglePinsHotkey, DEFAULT_EXTRA_HOTKEYS.togglePins),
    repeatRegionHotkey: normalizeOptionalHotkey(input.repeatRegionHotkey, DEFAULT_EXTRA_HOTKEYS.repeatRegion),
    saveFolder: typeof input.saveFolder === 'string' && !/[\u0000-\u001f\u007f]/.test(input.saveFolder)
      ? input.saveFolder.trim()
      : '',
    startOnLogin: input.startOnLogin === true,
    restorePins: input.restorePins !== false,
    theme: normalizeTheme(input.theme),
    captureDelay: normalizeCaptureDelay(input.captureDelay),
    lastRegion: normalizeRegion(input.lastRegion)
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
        // Keep the unreadable file instead of overwriting it on next save.
        try { this.fs.renameSync(this.filePath, `${this.filePath}.bak`); } catch { /* best effort */ }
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
  DEFAULT_EXTRA_HOTKEYS,
  EXTRA_HOTKEY_FIELDS,
  DEFAULT_SETTINGS,
  THEMES,
  CAPTURE_DELAYS,
  normalizeTheme,
  normalizeCaptureDelay,
  isValidHotkey,
  normalizeRegion,
  normalizeSettings,
  SettingsStore
};
