'use strict';

// Standing app UI pattern: Settings is not a tab and not a separate
// page/window — one main UI (History) with a small circular gear
// button that opens a settings popup over the app.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('settings opens from a circular gear button as a popup, not a nav tab', () => {
  const html = read('src/renderer/app.html');
  assert.match(html, /id="settingsGearBtn" class="gear-btn"/);
  assert.match(html, /id="settingsOverlay" class="settings-overlay" hidden/);
  assert.match(html, /id="viewSettings" class="settings-popup" role="dialog" aria-modal="true"/);
  assert.match(html, /id="settingsCloseBtn"/);
  assert.doesNotMatch(html, /id="navSettings"/);
});

test('popup closes via X, Esc and click-outside', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /settingsCloseBtn\.addEventListener\('click'/);
  assert.match(app, /event\.key === 'Escape' && settingsOpen/);
  assert.match(app, /event\.target === settingsOverlay/);
  assert.match(app, /gearBtn\.addEventListener\('click', toggleSettings\)/);
});

test('tray/CLI settings entry focuses the one window and opens the popup', () => {
  const main = read('src/main/main.js');
  assert.match(main, /settingsPopupOpen = view === 'settings'/);
  assert.match(main, /--settings\s+Open Pinloom with the Settings popup open/);
  assert.doesNotMatch(main, /Settings view/);
});
