'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTrayController } = require('../src/main/tray-controller');
const {
  normalizeSettings,
  normalizeCornerShape,
  normalizeHistoryView,
  cornerRadiusFor,
  DEFAULT_SETTINGS
} = require('../src/main/settings');

function fakeTrayFactory() {
  const state = { created: 0, destroyed: 0, failNext: false };
  const createTray = () => {
    if (state.failNext) {
      state.failNext = false;
      throw new Error('icon missing');
    }
    state.created += 1;
    let destroyed = false;
    return {
      isDestroyed: () => destroyed,
      destroy() { destroyed = true; state.destroyed += 1; }
    };
  };
  return { state, createTray };
}

test('tray is created once and repeated sync(true) never recreates it', () => {
  const { state, createTray } = fakeTrayFactory();
  const controller = createTrayController({ createTray });
  const first = controller.sync(true);
  assert.equal(first.created, true);
  for (let i = 0; i < 25; i += 1) {
    const again = controller.sync(true);
    assert.equal(again.created, false);
    assert.equal(again.tray, first.tray);
  }
  assert.equal(state.created, 1);
  assert.equal(state.destroyed, 0);
});

test('tray toggle off destroys once and stays off through later syncs', () => {
  const { state, createTray } = fakeTrayFactory();
  const controller = createTrayController({ createTray });
  controller.sync(true);
  controller.sync(false);
  assert.equal(state.destroyed, 1);
  assert.equal(controller.tray, null);
  // Settings/theme/capture changes keep calling sync with the saved
  // preference (false): the icon must never re-add itself.
  for (let i = 0; i < 25; i += 1) controller.sync(false);
  assert.equal(state.created, 1);
  assert.equal(state.destroyed, 1);
  assert.equal(controller.tray, null);
});

test('tray toggle back on creates exactly one new icon', () => {
  const { state, createTray } = fakeTrayFactory();
  const controller = createTrayController({ createTray });
  controller.sync(true);
  controller.sync(false);
  const back = controller.sync(true);
  assert.equal(back.created, true);
  controller.sync(true);
  assert.equal(state.created, 2);
  assert.equal(state.destroyed, 1);
});

test('tray creation failure latches instead of retry-looping', () => {
  const { state, createTray } = fakeTrayFactory();
  state.failNext = true;
  const errors = [];
  const controller = createTrayController({ createTray, onError: (e) => errors.push(e.message) });
  const failed = controller.sync(true);
  assert.equal(failed.failed, true);
  assert.equal(failed.tray, null);
  for (let i = 0; i < 10; i += 1) {
    assert.equal(controller.sync(true).failed, true);
  }
  assert.equal(state.created, 0);
  assert.deepEqual(errors, ['icon missing']);
  // Explicit off -> on is the deliberate retry.
  controller.sync(false);
  const retry = controller.sync(true);
  assert.equal(retry.created, true);
  assert.equal(state.created, 1);
});

test('new settings default correctly and migrate old files to rounded corners', () => {
  assert.equal(DEFAULT_SETTINGS.showTrayIcon, true);
  assert.equal(DEFAULT_SETTINGS.historyView, 'grid');
  assert.equal(DEFAULT_SETTINGS.cornerShape, 'rounded');
  assert.equal(DEFAULT_SETTINGS.captureFlash, true);
  // A pre-2.2 settings file has none of the new keys.
  const migrated = normalizeSettings({ hotkey: 'F9', theme: 'dark' });
  assert.equal(migrated.cornerShape, 'rounded');
  assert.equal(migrated.showTrayIcon, true);
  assert.equal(migrated.historyView, 'grid');
  assert.equal(migrated.captureFlash, true);
});

test('corner shape and history view validation', () => {
  assert.equal(normalizeCornerShape('square'), 'square');
  assert.equal(normalizeCornerShape('soft'), 'soft');
  assert.equal(normalizeCornerShape('circle'), 'rounded');
  assert.equal(normalizeCornerShape(undefined), 'rounded');
  assert.equal(cornerRadiusFor('rounded'), 16);
  assert.equal(cornerRadiusFor('soft'), 8);
  assert.equal(cornerRadiusFor('square'), 0);
  assert.equal(normalizeHistoryView('list'), 'list');
  assert.equal(normalizeHistoryView('masonry'), 'grid');
  const saved = normalizeSettings({ cornerShape: 'square', historyView: 'list', showTrayIcon: false, captureFlash: false });
  assert.equal(saved.cornerShape, 'square');
  assert.equal(saved.historyView, 'list');
  assert.equal(saved.showTrayIcon, false);
  assert.equal(saved.captureFlash, false);
});
