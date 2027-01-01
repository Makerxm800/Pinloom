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

test('info button opens an info popup; private-by-design lives there, not the sidebar', () => {
  const html = read('src/renderer/app.html');
  assert.match(html, /id="infoBtn" class="info-btn"/);
  assert.match(html, /id="infoOverlay" class="settings-overlay info-overlay" hidden/);
  assert.match(html, /id="viewInfo" class="settings-popup info-popup" role="dialog"/);
  assert.match(html, /Latest update/);
  assert.match(html, /Private by design/);
  assert.doesNotMatch(html, /sidebar-card/);
  const app = read('src/renderer/app.js');
  assert.match(app, /infoCloseBtn\.addEventListener\('click'/);
  assert.match(app, /event\.key === 'Escape' && infoOpen/);
  assert.match(app, /event\.target === infoOverlay/);
});

test('interface size and screenshot name settings are wired', () => {
  const html = read('src/renderer/app.html');
  assert.match(html, /data-ui-size-choice="compact"/);
  assert.match(html, /data-ui-size-choice="large"/);
  assert.match(html, /id="screenshotNameInput"/);
  const main = read('src/main/main.js');
  assert.match(main, /settings:set-interface-size/);
  assert.match(main, /settings:set-screenshot-name/);
  assert.match(main, /screenshotFileName\(current\.screenshotNameTemplate, spec\.ext\)/);
});

test('No telemetry badge stays in Settings and Info; privacy specifics are honest', () => {
  const html = read('src/renderer/app.html');
  const badges = html.match(/No telemetry/g) || [];
  assert.ok(badges.length >= 2, 'badge in Settings header and Info header');
  assert.match(html, /No telemetry, no data collection/);
  assert.match(html, /No account, no tracking, no ads/);
  assert.match(html, /OCR and QR\/barcode reading run fully offline/);
  assert.match(html, /The only network use is yours to start/);
  assert.match(html, /Portable mode/);
});

test('every toggle/setting row has an icon', () => {
  const html = read('src/renderer/app.html');
  // Each switch toggle's row carries a panel-icon before it.
  for (const id of ['trayToggle', 'flashToggle', 'loginToggle', 'restorePinsToggle', 'portableToggle']) {
    const at = html.indexOf(`id="${id}"`);
    assert.ok(at > 0, id);
    assert.ok(html.lastIndexOf('panel-icon', at) > html.lastIndexOf('setting-row', at) - 2000, `${id} row icon`);
  }
  // Segmented / field rows that lacked icons now have them.
  assert.match(html, /icon-size[\s\S]{0,200}id="uiSizeHeading"/);
  assert.match(html, /icon-text[\s\S]{0,200}id="screenshotNameHeading"/);
  assert.match(html, /icon-camera[\s\S]{0,200}Take a screenshot/);
  const settings = read('src/renderer/settings.js');
  for (const icon of ['icon-clipboard', 'icon-eye', 'icon-repeat']) {
    assert.match(settings, new RegExp(icon));
  }
  assert.match(settings, /hotkey-row-icon/);
});
