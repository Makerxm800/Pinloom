'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { HOTKEY_SUGGESTIONS, pickHotkeySuggestion } = require('../src/main/hotkey-suggestions');

test('every action has fallback candidates that avoid the F1-F4 defaults', () => {
  for (const action of ['capture', 'paste', 'togglePins', 'repeatRegion']) {
    assert.ok(HOTKEY_SUGGESTIONS[action].length >= 3, action);
    for (const candidate of HOTKEY_SUGGESTIONS[action]) {
      assert.ok(!['F1', 'F2', 'F3', 'F4'].includes(candidate), candidate);
    }
  }
});

test('pickHotkeySuggestion returns the first free candidate', () => {
  assert.equal(pickHotkeySuggestion('capture'), 'CommandOrControl+Shift+S');
  assert.equal(
    pickHotkeySuggestion('capture', { isFree: (accel) => accel !== 'CommandOrControl+Shift+S' }),
    'CommandOrControl+Alt+S'
  );
});

test('pickHotkeySuggestion skips excluded accelerators', () => {
  assert.equal(
    pickHotkeySuggestion('togglePins', { exclude: ['CommandOrControl+Shift+H', 'F3'] }),
    'CommandOrControl+Alt+H'
  );
});

test('pickHotkeySuggestion returns null when nothing is free or action is unknown', () => {
  assert.equal(pickHotkeySuggestion('paste', { isFree: () => false }), null);
  assert.equal(pickHotkeySuggestion('nope'), null);
  assert.equal(pickHotkeySuggestion('paste', { isFree: () => { throw new Error('x'); } }), null);
});
