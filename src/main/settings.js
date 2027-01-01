'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_SCREENSHOT_NAME, normalizeScreenshotNameTemplate } = require('./filename');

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
  themeStyle: 'pinloom',
  captureDelay: 0,
  showTrayIcon: true,
  historyView: 'grid',
  cornerShape: 'rounded',
  captureFlash: true,
  screenshotNameTemplate: DEFAULT_SCREENSHOT_NAME,
  interfaceSize: 'normal',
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

const THEMES = Object.freeze(['dark', 'light', 'device']);
const THEME_STYLES = Object.freeze(['pinloom', 'ocean', 'meadow', 'sunset', 'crimson', 'rose', 'graphite']);
const CAPTURE_DELAYS = Object.freeze([0, 3, 5]);
const HISTORY_VIEWS = Object.freeze(['grid', 'list']);
const CORNER_SHAPES = Object.freeze(['rounded', 'soft', 'square']);
const INTERFACE_SIZES = Object.freeze(['compact', 'normal', 'large']);
// Corner radius in CSS pixels for each shape, shared by pins, the
// selection frame and rectangle annotations. Rounded is the default.
const CORNER_RADII = Object.freeze({ rounded: 16, soft: 8, square: 0 });

function normalizeTheme(value) {
  return THEMES.includes(value) ? value : 'device';
}

function normalizeThemeStyle(value) {
  return THEME_STYLES.includes(value) ? value : 'pinloom';
}

function normalizeHistoryView(value) {
  return HISTORY_VIEWS.includes(value) ? value : 'grid';
}

function normalizeCornerShape(value) {
  // Missing/unknown values (including every pre-2.2 settings file)
  // migrate to rounded, the default Haidar asked for.
  return CORNER_SHAPES.includes(value) ? value : 'rounded';
}

function cornerRadiusFor(shape) {
  return CORNER_RADII[normalizeCornerShape(shape)];
}

function normalizeInterfaceSize(value) {
  return INTERFACE_SIZES.includes(value) ? value : 'normal';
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
    themeStyle: normalizeThemeStyle(input.themeStyle),
    captureDelay: normalizeCaptureDelay(input.captureDelay),
    showTrayIcon: input.showTrayIcon !== false,
    historyView: normalizeHistoryView(input.historyView),
    cornerShape: normalizeCornerShape(input.cornerShape),
    captureFlash: input.captureFlash !== false,
    screenshotNameTemplate: normalizeScreenshotNameTemplate(input.screenshotNameTemplate),
    interfaceSize: normalizeInterfaceSize(input.interfaceSize),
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
  THEME_STYLES,
  CAPTURE_DELAYS,
  HISTORY_VIEWS,
  CORNER_SHAPES,
  CORNER_RADII,
  INTERFACE_SIZES,
  normalizeTheme,
  normalizeThemeStyle,
  normalizeCaptureDelay,
  normalizeHistoryView,
  normalizeCornerShape,
  cornerRadiusFor,
  normalizeInterfaceSize,
  isValidHotkey,
  normalizeRegion,
  normalizeSettings,
  SettingsStore
};
