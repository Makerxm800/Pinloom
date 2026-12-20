'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  PIN_STATE_VERSION,
  normalizeBounds,
  normalizeTransform,
  normalizeGroupId,
  normalizePinRecord,
  normalizeState,
  maxGroupNumber,
  PinSessionStore
} = require('../src/main/pin-session');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinloom-pins-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const BOUNDS = { x: 100, y: 120, width: 400, height: 300 };

test('normalizeBounds keeps whole-pixel bounds and rejects bad sizes', () => {
  assert.deepEqual(normalizeBounds({ x: 1.4, y: 2.6, width: 300.2, height: 200.9 }), { x: 1, y: 3, width: 300, height: 201 });
  assert.equal(normalizeBounds(null), null);
  assert.equal(normalizeBounds({ x: 0, y: 0, width: 5, height: 50 }), null);
  assert.equal(normalizeBounds({ x: 0, y: 0, width: 50, height: NaN }), null);
});

test('normalizeTransform snaps rotation to quarter turns', () => {
  assert.deepEqual(normalizeTransform({ rotation: 270, flipH: 1, flipV: 0 }), { rotation: 270, flipH: true, flipV: false });
  assert.deepEqual(normalizeTransform({ rotation: -90 }), { rotation: 270, flipH: false, flipV: false });
  assert.deepEqual(normalizeTransform({ rotation: 400 }), { rotation: 0, flipH: false, flipV: false });
  assert.deepEqual(normalizeTransform(null), { rotation: 0, flipH: false, flipV: false });
});

test('normalizeGroupId accepts only g<number> identifiers', () => {
  assert.equal(normalizeGroupId('g3'), 'g3');
  assert.equal(normalizeGroupId(' g12 '), 'g12');
  assert.equal(normalizeGroupId('g0'), 'g0');
  assert.equal(normalizeGroupId('group'), null);
  assert.equal(normalizeGroupId('g-1'), null);
  assert.equal(normalizeGroupId(5), null);
});

test('normalizePinRecord keeps valid records and rejects unsafe file names', () => {
  const image = normalizePinRecord({ kind: 'image', file: 'pin-1.png', bounds: BOUNDS, opacity: 2, transform: { rotation: 90 }, groupId: 'g2', thumbnail: true });
  assert.equal(image.kind, 'image');
  assert.equal(image.file, 'pin-1.png');
  assert.equal(image.opacity, 1);
  assert.equal(image.transform.rotation, 90);
  assert.equal(image.groupId, 'g2');
  assert.equal(image.thumbnail, true);

  assert.equal(normalizePinRecord({ kind: 'image', file: '../secret.png', bounds: BOUNDS }), null);
  assert.equal(normalizePinRecord({ kind: 'image', file: 'state.json', bounds: BOUNDS }), null);
  assert.equal(normalizePinRecord({ kind: 'image', bounds: BOUNDS }), null);
  assert.equal(normalizePinRecord({ kind: 'gif', file: 'pin-2.gif', bounds: BOUNDS }).file, 'pin-2.gif');
  assert.equal(normalizePinRecord({ kind: 'text', text: '   ', bounds: BOUNDS }), null);
  assert.equal(normalizePinRecord({ kind: 'text', text: 'hello', bounds: BOUNDS }).text, 'hello');
  assert.equal(normalizePinRecord({ kind: 'html', html: '<b>hi</b>', bounds: BOUNDS }).html, '<b>hi</b>');
  assert.equal(normalizePinRecord({ kind: 'color', color: 'not-a-colour', bounds: BOUNDS }), null);
  const color = normalizePinRecord({ kind: 'color', color: '#ff5c8a', label: 'Pink', textColor: 'bad', bounds: BOUNDS });
  assert.equal(color.color, '#ff5c8a');
  assert.equal(color.textColor, '#ffffff');
  assert.equal(normalizePinRecord({ kind: 'video', bounds: BOUNDS }), null);
  assert.equal(normalizePinRecord(null), null);
});

test('normalizeState drops bad records, duplicate files, and fixes the group counter', () => {
  const state = normalizeState({
    pins: [
      { kind: 'image', file: 'pin-1.png', bounds: BOUNDS, groupId: 'g4' },
      { kind: 'image', file: 'pin-1.png', bounds: BOUNDS },
      { kind: 'text', text: 'note', bounds: BOUNDS },
      { kind: 'nope', bounds: BOUNDS }
    ],
    groupCounter: 2
  });
  assert.equal(state.version, PIN_STATE_VERSION);
  assert.equal(state.pins.length, 2);
  assert.equal(state.groupCounter, 4);
  assert.equal(maxGroupNumber(state.pins), 4);
  assert.deepEqual(normalizeState(null), { version: PIN_STATE_VERSION, pins: [], groupCounter: 0 });
});

test('PinSessionStore saves, loads, prunes orphan images, and tolerates corrupt state', (t) => {
  const dir = path.join(tempDir(t), 'pins');
  const store = new PinSessionStore({ dir });
  assert.deepEqual(store.load(), { version: PIN_STATE_VERSION, pins: [], groupCounter: 0 });

  assert.equal(store.writeImage('pin-1.png', Buffer.from('png-bytes')), true);
  assert.equal(store.writeImage('pin-2.gif', Buffer.from('gif-bytes')), true);
  assert.equal(store.writeImage('../escape.png', Buffer.from('x')), false);
  assert.equal(store.writeImage('pin-3.txt', Buffer.from('x')), false);
  assert.equal(store.readImage('../escape.png'), null);
  assert.deepEqual(store.readImage('pin-1.png'), Buffer.from('png-bytes'));
  assert.equal(store.readImage('missing.png'), null);

  const saved = store.save({
    pins: [
      { kind: 'image', file: 'pin-1.png', bounds: BOUNDS, groupId: 'g1', thumbnail: true },
      { kind: 'text', text: 'remember me', bounds: BOUNDS }
    ],
    groupCounter: 1
  });
  assert.equal(saved.pins.length, 2);
  // The unreferenced GIF is removed when the state is saved.
  assert.equal(fs.existsSync(path.join(dir, 'pin-2.gif')), false);
  assert.equal(fs.existsSync(path.join(dir, 'pin-1.png')), true);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['pin-1.png', 'state.json']);

  const reloaded = new PinSessionStore({ dir }).load();
  assert.equal(reloaded.pins.length, 2);
  assert.equal(reloaded.pins[0].file, 'pin-1.png');
  assert.equal(reloaded.pins[0].thumbnail, true);
  assert.equal(reloaded.pins[1].text, 'remember me');
  assert.equal(reloaded.groupCounter, 1);

  store.deleteImage('pin-1.png');
  assert.equal(fs.existsSync(path.join(dir, 'pin-1.png')), false);

  fs.writeFileSync(path.join(dir, 'state.json'), '{ broken json');
  assert.deepEqual(store.load(), { version: PIN_STATE_VERSION, pins: [], groupCounter: 0 });

  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ pins: [{ kind: 'image', file: 'evil..png', bounds: BOUNDS }] }));
  assert.deepEqual(store.load().pins, []);

  store.clear();
  assert.equal(fs.existsSync(path.join(dir, 'state.json')), false);
});
