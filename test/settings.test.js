'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  DEFAULT_HOTKEY,
  DEFAULT_SETTINGS,
  isValidHotkey,
  normalizeSettings,
  SettingsStore
} = require('../src/main/settings');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinloom-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('default settings are F1, the default save folder, and no autostart', () => {
  assert.equal(DEFAULT_HOTKEY, 'F1');
  assert.deepEqual(DEFAULT_SETTINGS, { hotkey: 'F1', saveFolder: '', startOnLogin: false });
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

test('normalizeSettings repairs bad values and drops unknown fields', () => {
  const normalized = normalizeSettings({
    hotkey: 'Alt+Shift+4',
    saveFolder: '  /tmp/shots  ',
    startOnLogin: true,
    portableMode: true,
    extra: 'ignored'
  });
  assert.deepEqual(normalized, { hotkey: 'Alt+Shift+4', saveFolder: '/tmp/shots', startOnLogin: true });

  assert.deepEqual(normalizeSettings(null), { hotkey: 'F1', saveFolder: '', startOnLogin: false });
  assert.deepEqual(
    normalizeSettings({ hotkey: '   ', saveFolder: 7, startOnLogin: 'yes' }),
    { hotkey: 'F1', saveFolder: '', startOnLogin: false }
  );
  assert.equal(normalizeSettings({ hotkey: 'F1', saveFolder: 'bad\nfolder' }).saveFolder, '');
  assert.equal(normalizeSettings({ hotkey: 'F1\n' }).hotkey, 'F1');
});

test('SettingsStore starts with defaults when no file exists', (t) => {
  const root = tempDir(t);
  const store = new SettingsStore({ filePath: path.join(root, 'settings.json') });
  assert.deepEqual(store.load(), { hotkey: 'F1', saveFolder: '', startOnLogin: false });
  assert.equal(fs.existsSync(path.join(root, 'settings.json')), false);
});

test('SettingsStore saves, reloads, and normalizes settings', (t) => {
  const root = tempDir(t);
  const filePath = path.join(root, 'nested', 'data', 'settings.json');
  const store = new SettingsStore({ filePath });
  store.load();
  const saved = store.save({ hotkey: 'CommandOrControl+Shift+5', saveFolder: path.join(root, 'shots') });
  assert.deepEqual(saved, { hotkey: 'CommandOrControl+Shift+5', saveFolder: path.join(root, 'shots'), startOnLogin: false });
  const password = store.save({ startOnLogin: true });
  assert.equal(password.startOnLogin, true);

  const onDisk = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  assert.deepEqual(onDisk, { hotkey: 'CommandOrControl+Shift+5', saveFolder: path.join(root, 'shots'), startOnLogin: true });

  const other = new SettingsStore({ filePath });
  assert.deepEqual(other.load(), onDisk);
  assert.deepEqual(fs.readdirSync(path.dirname(filePath)), ['settings.json']);
});

test('SettingsStore ignores corrupt or non-object files', (t) => {
  const root = tempDir(t);
  const filePath = path.join(root, 'settings.json');
  fs.writeFileSync(filePath, '{ this is not json');
  const store = new SettingsStore({ filePath });
  assert.deepEqual(store.load(), { hotkey: 'F1', saveFolder: '', startOnLogin: false });

  fs.writeFileSync(filePath, JSON.stringify(['F2', 'x', true]));
  assert.deepEqual(store.load(), { hotkey: 'F1', saveFolder: '', startOnLogin: false });

  fs.writeFileSync(filePath, JSON.stringify({ hotkey: 'F9', startOnLogin: true, unknown: 1 }));
  assert.deepEqual(store.load(), { hotkey: 'F9', saveFolder: '', startOnLogin: true });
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
