'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { normalizeSettings, normalizeTheme, normalizeCaptureDelay } = require('../src/main/settings');
const { HistoryStore } = require('../src/main/history');

test('theme defaults to device and only accepts device/light/dark', () => {
  assert.equal(normalizeSettings({}).theme, 'device');
  assert.equal(normalizeTheme('light'), 'light');
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(normalizeTheme('device'), 'device');
  assert.equal(normalizeTheme('system'), 'device');
  assert.equal(normalizeTheme('blue'), 'device');
  assert.equal(normalizeSettings({ theme: 'light' }).theme, 'light');
});

test('capture delay only accepts 0, 3 or 5 seconds', () => {
  assert.equal(normalizeSettings({}).captureDelay, 0);
  assert.equal(normalizeCaptureDelay(3), 3);
  assert.equal(normalizeCaptureDelay(5), 5);
  assert.equal(normalizeCaptureDelay(4), 0);
  assert.equal(normalizeCaptureDelay('3'), 3);
  assert.equal(normalizeCaptureDelay(-1), 0);
});

test('history favorites persist and survive reload', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinloom-fav-'));
  const opts = {
    indexPath: path.join(dir, 'index.json'),
    imagesDir: path.join(dir, 'images'),
    thumbsDir: path.join(dir, 'thumbs')
  };
  const store = new HistoryStore(opts);
  store.init();
  store.add({ id: 'a1', png: Buffer.from('png'), thumbJpeg: Buffer.from('jpg'), width: 10, height: 10 });
  assert.equal(store.list()[0].favorite, false);
  assert.equal(store.setFavorite('a1', true), true);
  assert.equal(store.setFavorite('missing', true), false);
  const reloaded = new HistoryStore(opts);
  reloaded.init();
  assert.equal(reloaded.list()[0].favorite, true);
  reloaded.setFavorite('a1', false);
  assert.equal(reloaded.list()[0].favorite, false);
});
