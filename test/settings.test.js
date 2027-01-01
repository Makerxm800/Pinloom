'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  DEFAULT_HOTKEY,
  DEFAULT_EXTRA_HOTKEYS,
  DEFAULT_SETTINGS,
  isValidHotkey,
  normalizeRegion,
  normalizeSettings,
  SettingsStore
} = require('../src/main/settings');

const BASE = {
  hotkey: 'F1',
  pasteHotkey: 'F2',
  togglePinsHotkey: 'F3',
  repeatRegionHotkey: 'F4',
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
  screenshotNameTemplate: 'Pinloom screenshot {date} {time}',
  interfaceSize: 'normal',
  lastRegion: null
};

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinloom-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('default settings include the hotkey map, restore pins, device theme, no capture delay, and no last region', () => {
  assert.equal(DEFAULT_HOTKEY, 'F1');
  assert.deepEqual(DEFAULT_EXTRA_HOTKEYS, { paste: 'F2', togglePins: 'F3', repeatRegion: 'F4' });
  assert.deepEqual(DEFAULT_SETTINGS, BASE);
});

test('isValidHotkey accepts accelerators and rejects empty or control characters', () => {
  assert.equal(isValidHotkey('F1'), true);
  assert.equal(isValidHotkey('CommandOrControl+Shift+S'), true);
  assert.equal(isValidHotkey('Alt+PrintScreen'), true);
  assert.equal(isValidHotkey('  F2  '), true);
  assert.equal(isValidHotkey(''), false);
  assert.equal(isValidHotkey('   '), false);
  assert.equal(isValidHotkey(null), false);
  assert.equal(isValidHotkey(42), false);
  assert.equal(isValidHotkey('F1\n'), false);
  assert.equal(isValidHotkey('F1\u0000'), false);
  assert.equal(isValidHotkey('F'.repeat(81)), false);
});

test('normalizeRegion keeps whole-pixel regions and drops invalid values', () => {
  assert.deepEqual(normalizeRegion({ x: 10.4, y: 20.6, width: 300.2, height: 200.8 }), { x: 10, y: 21, width: 300, height: 201 });
  assert.equal(normalizeRegion(null), null);
  assert.equal(normalizeRegion({ x: 'a', y: 0, width: 10, height: 10 }), null);
  assert.equal(normalizeRegion({ x: 0, y: 0, width: 0, height: 10 }), null);
  assert.equal(normalizeRegion({ x: 0, y: 0, width: 10, height: -5 }), null);
  assert.equal(normalizeRegion({ x: 0, y: 0, width: Infinity, height: 10 }), null);
});

test('normalizeSettings repairs bad values and drops unknown fields', () => {
  const normalized = normalizeSettings({
    hotkey: 'Alt+Shift+4',
    pasteHotkey: 'CommandOrControl+Alt+P',
    togglePinsHotkey: 'CommandOrControl+Shift+H',
    repeatRegionHotkey: '',
    saveFolder: '  /tmp/shots  ',
    startOnLogin: true,
    restorePins: false,
    lastRegion: { x: 5, y: 6, width: 70, height: 80 },
    portableMode: true,
    extra: 'ignored'
  });
  assert.deepEqual(normalized, {
    hotkey: 'Alt+Shift+4',
    pasteHotkey: 'CommandOrControl+Alt+P',
    togglePinsHotkey: 'CommandOrControl+Shift+H',
    repeatRegionHotkey: '',
    saveFolder: '/tmp/shots',
    startOnLogin: true,
    restorePins: false,
    theme: 'device',
    themeStyle: 'pinloom',
    captureDelay: 0,
    showTrayIcon: true,
    historyView: 'grid',
    cornerShape: 'rounded',
    captureFlash: true,
    screenshotNameTemplate: 'Pinloom screenshot {date} {time}',
    interfaceSize: 'normal',
    lastRegion: { x: 5, y: 6, width: 70, height: 80 }
  });

  assert.deepEqual(normalizeSettings(null), BASE);
  assert.deepEqual(
    normalizeSettings({ hotkey: '   ', pasteHotkey: 7, togglePinsHotkey: null, repeatRegionHotkey: 'bad\nkey', saveFolder: 7, startOnLogin: 'yes', restorePins: 'no', lastRegion: 'x' }),
    BASE
  );
  assert.equal(normalizeSettings({ hotkey: 'F1', saveFolder: 'bad\nfolder' }).saveFolder, '');
  assert.equal(normalizeSettings({ hotkey: 'F1\n' }).hotkey, 'F1');
  // An empty string explicitly turns an optional shortcut off.
  assert.equal(normalizeSettings({ pasteHotkey: '' }).pasteHotkey, '');
  // restorePins stays on unless it is explicitly false.
  assert.equal(normalizeSettings({ restorePins: undefined }).restorePins, true);
});

test('SettingsStore starts with defaults when no file exists', (t) => {
  const root = tempDir(t);
  const store = new SettingsStore({ filePath: path.join(root, 'settings.json') });
  assert.deepEqual(store.load(), BASE);
  assert.equal(fs.existsSync(path.join(root, 'settings.json')), false);
});

test('SettingsStore saves, reloads, and normalizes settings', (t) => {
  const root = tempDir(t);
  const filePath = path.join(root, 'nested', 'data', 'settings.json');
  const store = new SettingsStore({ filePath });
  store.load();
  const saved = store.save({
    hotkey: 'CommandOrControl+Shift+5',
    saveFolder: path.join(root, 'shots'),
    lastRegion: { x: 1, y: 2, width: 30, height: 40 }
  });
  assert.deepEqual(saved, {
    ...BASE,
    hotkey: 'CommandOrControl+Shift+5',
    saveFolder: path.join(root, 'shots'),
    lastRegion: { x: 1, y: 2, width: 30, height: 40 }
  });
  const second = store.save({ startOnLogin: true, restorePins: false, pasteHotkey: '' });
  assert.equal(second.startOnLogin, true);
  assert.equal(second.restorePins, false);
  assert.equal(second.pasteHotkey, '');

  const onDisk = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  assert.deepEqual(onDisk, second);

  const other = new SettingsStore({ filePath });
  assert.deepEqual(other.load(), onDisk);
  assert.deepEqual(fs.readdirSync(path.dirname(filePath)), ['settings.json']);
});

test('SettingsStore ignores corrupt or non-object files', (t) => {
  const root = tempDir(t);
  const filePath = path.join(root, 'settings.json');
  fs.writeFileSync(filePath, '{ this is not json');
  const store = new SettingsStore({ filePath });
  assert.deepEqual(store.load(), BASE);

  fs.writeFileSync(filePath, JSON.stringify(['F2', 'x', true]));
  assert.deepEqual(store.load(), BASE);

  fs.writeFileSync(filePath, JSON.stringify({ hotkey: 'F9', startOnLogin: true, unknown: 1 }));
  assert.deepEqual(store.load(), { ...BASE, hotkey: 'F9', startOnLogin: true });
});

test('SettingsStore leaves the old settings untouched when a write fails', (t) => {
  const root = tempDir(t);
  const filePath = path.join(root, 'settings.json');
  const store = new SettingsStore({ filePath });
  store.load();
  store.save({ hotkey: 'F3' });

  // Inherit all fs methods, but fail when the atomic temp file is written.
  const brokenFs = Object.create(fs);
  brokenFs.writeFileSync = (target, data, options) => {
    if (String(target).endsWith('.tmp')) throw new Error('disk full');
    return fs.writeFileSync(target, data, options);
  };
  const failingStore = new SettingsStore({ filePath, fsImpl: brokenFs });
  failingStore.load();
  assert.throws(() => failingStore.save({ hotkey: 'F4' }), /disk full/);
  assert.equal(failingStore.get().hotkey, 'F3');
  assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).hotkey, 'F3');
  assert.deepEqual(fs.readdirSync(root), ['settings.json']);
});
