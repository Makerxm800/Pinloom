'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  isForcedPortable,
  portableAuxPaths,
  defaultInstanceLockPath,
  acquireInstanceLock
} = require('../src/main/paths');
const { pickAsset } = require('../src/main/updater');
const {
  isPathInside,
  mergeSettingsForSwitch,
  mergePinSessions,
  snapshotFiles,
  restoreSnapshots
} = require('../src/main/portable-switch');
const { PinSessionStore } = require('../src/main/pin-session');
const { HistoryStore, mergeHistoryStores } = require('../src/main/history');

const ASSET_BASE = 'https://github.com/Makerxm800/Pinloom/releases/download/v9.9.9/';

function tempDir(t, prefix = 'pinloom-portable-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function asset(name) {
  return { name, url: `${ASSET_BASE}${name}`, size: 100, digest: null };
}

// --- Updater: portable never becomes installed (and vice versa) ---

test('pickAsset never gives a portable copy the Setup installer', () => {
  const onlySetup = [asset('Pinloom-Setup-9.9.9-x64.exe')];
  const result = pickAsset(onlySetup, { platform: 'win32', arch: 'x64', portable: true });
  assert.equal(result.asset, null);
  assert.equal(result.installKind, 'unsupported');
  assert.match(result.reason, /portable copy/);
  assert.match(result.reason, /will not install the Setup/);
});

test('pickAsset never gives an installed copy the portable exe', () => {
  const onlyPortable = [asset('Pinloom-Portable-9.9.9-x64.exe')];
  const result = pickAsset(onlyPortable, { platform: 'win32', arch: 'x64', portable: false });
  assert.equal(result.asset, null);
  assert.match(result.reason, /no Windows x64 installer/);
});

test('isForcedPortable recognizes PORTABLE_EXECUTABLE_FILE too', () => {
  assert.equal(isForcedPortable({ PORTABLE_EXECUTABLE_FILE: 'D:\\USB\\Pinloom.exe' }, []), true);
  assert.equal(isForcedPortable({}, []), false);
});

// --- Auxiliary paths stay inside Pinloom-data ---

test('portableAuxPaths keeps session, logs and crash dumps in Pinloom-data', () => {
  const dataDir = path.join(os.tmpdir(), 'usb', 'Pinloom-data');
  const aux = portableAuxPaths(dataDir);
  assert.equal(aux.userData, dataDir);
  for (const key of ['sessionData', 'logs', 'crashDumps']) {
    assert.ok(isPathInside(aux[key], dataDir), `${key} inside Pinloom-data`);
  }
});

// --- Cross-mode instance lock ---

test('acquireInstanceLock blocks a second live copy and allows takeover after release', (t) => {
  const dir = tempDir(t);
  const lockPath = path.join(dir, 'pinloom.instance.lock');
  const first = acquireInstanceLock({ lockPath, mode: 'portable', pid: process.pid });
  assert.equal(first.acquired, true);

  const second = acquireInstanceLock({ lockPath, mode: 'profile', pid: process.pid + 100000 });
  assert.equal(second.acquired, false);
  assert.equal(second.owner.mode, 'portable');

  first.release();
  assert.equal(fs.existsSync(lockPath), false);
  const third = acquireInstanceLock({ lockPath, mode: 'profile', pid: process.pid });
  assert.equal(third.acquired, true);
  third.release();
});

test('acquireInstanceLock takes over a stale lock from a dead pid', (t) => {
  const dir = tempDir(t);
  const lockPath = path.join(dir, 'pinloom.instance.lock');
  fs.writeFileSync(lockPath, JSON.stringify({ pid: 99999999, mode: 'portable' }));
  const lock = acquireInstanceLock({
    lockPath,
    mode: 'profile',
    pid: process.pid,
    killImpl: () => { const error = new Error('no such process'); error.code = 'ESRCH'; throw error; }
  });
  assert.equal(lock.acquired, true);
  lock.release();
});

test('defaultInstanceLockPath lives in temp, never in the profile', () => {
  const lockPath = defaultInstanceLockPath({ env: {}, tmpDir: '/tmp', userName: 'haidar' });
  assert.equal(path.dirname(lockPath), '/tmp');
  assert.match(path.basename(lockPath), /pinloom-haidar\.instance\.lock/);
  const override = defaultInstanceLockPath({ env: { PINLOOM_INSTANCE_LOCK_PATH: '/tmp/custom.lock' }, tmpDir: '/tmp' });
  assert.equal(override, '/tmp/custom.lock');
});

// --- Settings merge on switch ---

test('mergeSettingsForSwitch keeps destination settings and fills missing keys', (t) => {
  const dir = tempDir(t);
  const dataDir = path.join(dir, 'Pinloom-data');
  const { settings } = mergeSettingsForSwitch({
    current: { theme: 'dark', hotkey: 'F9', interfaceSize: 'large' },
    destinationRaw: { theme: 'light' },
    destinationDataDir: dataDir,
    destinationMode: 'portable'
  });
  assert.equal(settings.theme, 'light', 'destination choice wins');
  assert.equal(settings.hotkey, 'F9', 'missing key filled from current');
  assert.equal(settings.interfaceSize, 'large');
});

test('mergeSettingsForSwitch resets a save folder outside Pinloom-data', (t) => {
  const dir = tempDir(t);
  const dataDir = path.join(dir, 'Pinloom-data');
  const { settings, notes } = mergeSettingsForSwitch({
    current: { saveFolder: path.join(dir, 'Pictures', 'Shots') },
    destinationRaw: null,
    destinationDataDir: dataDir,
    destinationMode: 'portable'
  });
  assert.equal(settings.saveFolder, '');
  assert.match(notes.join(' '), /outside Pinloom-data/);
});

test('mergeSettingsForSwitch keeps a save folder inside the destination', (t) => {
  const dir = tempDir(t);
  const dataDir = path.join(dir, 'Pinloom-data');
  const inside = path.join(dataDir, 'saves');
  const { settings } = mergeSettingsForSwitch({
    current: { saveFolder: inside },
    destinationRaw: null,
    destinationDataDir: dataDir,
    destinationMode: 'portable'
  });
  assert.equal(settings.saveFolder, inside);
});

test('mergeSettingsForSwitch resets a Pinloom-data save folder when switching off', (t) => {
  const dir = tempDir(t);
  const profileDir = path.join(dir, 'profile');
  const { settings, notes } = mergeSettingsForSwitch({
    current: { saveFolder: path.join(dir, 'Pinloom-data', 'saves') },
    destinationRaw: null,
    destinationDataDir: profileDir,
    destinationMode: 'profile'
  });
  assert.equal(settings.saveFolder, '');
  assert.match(notes.join(' '), /inside Pinloom-data/);
});

// --- Pin merge on switch ---

function pinRecord(file, overrides = {}) {
  return {
    kind: 'image',
    file,
    bounds: { x: 10, y: 10, width: 200, height: 150 },
    opacity: 1,
    transform: { rotation: 0, flipH: false, flipV: false },
    groupId: null,
    thumbnail: false,
    ...overrides
  };
}

function writePinDir(dataDir, records, files) {
  const store = new PinSessionStore({ dir: path.join(dataDir, 'pins') });
  fs.mkdirSync(path.join(dataDir, 'pins'), { recursive: true });
  for (const [name, bytes] of Object.entries(files)) {
    fs.writeFileSync(path.join(dataDir, 'pins', name), bytes);
  }
  store.save({ version: 1, pins: records, groupCounter: 0 }, { prune: false });
  return store;
}

test('mergePinSessions adds source pins and never overwrites destination files', (t) => {
  const dir = tempDir(t);
  const from = path.join(dir, 'from');
  const to = path.join(dir, 'to');
  writePinDir(from, [pinRecord('a.png'), pinRecord('b.png')], { 'a.png': 'source-a', 'b.png': 'source-b' });
  writePinDir(to, [pinRecord('a.png')], { 'a.png': 'destination-a' });

  const result = mergePinSessions(from, to);
  assert.equal(result.copied, 1, 'only the new pin is added');
  assert.equal(fs.readFileSync(path.join(to, 'pins', 'a.png'), 'utf8'), 'destination-a');
  assert.equal(fs.readFileSync(path.join(to, 'pins', 'b.png'), 'utf8'), 'source-b');
  const state = new PinSessionStore({ dir: path.join(to, 'pins') }).load();
  assert.deepEqual(state.pins.map((pin) => pin.file).sort(), ['a.png', 'b.png']);
});

test('mergePinSessions renames on a name clash with different bytes', (t) => {
  const dir = tempDir(t);
  const from = path.join(dir, 'from');
  const to = path.join(dir, 'to');
  // Destination has the file on disk but no pin record for it.
  writePinDir(from, [pinRecord('a.png')], { 'a.png': 'source-bytes' });
  fs.mkdirSync(path.join(to, 'pins'), { recursive: true });
  fs.writeFileSync(path.join(to, 'pins', 'a.png'), 'other-bytes');

  const result = mergePinSessions(from, to);
  assert.equal(result.renamed, 1);
  assert.equal(fs.readFileSync(path.join(to, 'pins', 'a.png'), 'utf8'), 'other-bytes');
  const state = new PinSessionStore({ dir: path.join(to, 'pins') }).load();
  assert.equal(state.pins.length, 1);
  assert.notEqual(state.pins[0].file, 'a.png');
  assert.equal(fs.readFileSync(path.join(to, 'pins', state.pins[0].file), 'utf8'), 'source-bytes');
});

test('mergePinSessions throws when a source pin image is missing', (t) => {
  const dir = tempDir(t);
  const from = path.join(dir, 'from');
  const to = path.join(dir, 'to');
  writePinDir(from, [pinRecord('gone.png')], {});
  assert.throws(() => mergePinSessions(from, to), /ENOENT|no such file/);
});

// --- Snapshot / rollback ---

test('snapshotFiles and restoreSnapshots undo a partial switch', (t) => {
  const dir = tempDir(t);
  const settings = path.join(dir, 'settings.json');
  const marker = path.join(dir, 'portable.txt');
  fs.writeFileSync(settings, '{"theme":"light"}');
  const snapshots = snapshotFiles([settings, marker]);

  fs.writeFileSync(settings, '{"theme":"dark"}');
  fs.writeFileSync(marker, 'Pinloom portable mode\n');
  const errors = restoreSnapshots(snapshots);
  assert.deepEqual(errors, []);
  assert.equal(fs.readFileSync(settings, 'utf8'), '{"theme":"light"}');
  assert.equal(fs.existsSync(marker), false);
});

// --- Strict history merge stops the switch ---

test('mergeHistoryStores strict mode throws on a missing source image', (t) => {
  const dir = tempDir(t);
  const make = (name) => {
    const store = new HistoryStore({
      indexPath: path.join(dir, name, 'index.json'),
      imagesDir: path.join(dir, name, 'images'),
      thumbsDir: path.join(dir, name, 'thumbs'),
      limit: 10
    });
    store.init();
    return store;
  };
  const source = make('source');
  const target = make('target');
  source.add({
    id: 'lost-1',
    createdAt: 1000,
    width: 10,
    height: 10,
    png: Buffer.from('png-bytes'),
    thumbJpeg: Buffer.from('thumb-bytes')
  });
  fs.unlinkSync(source.imagePath('lost-1'));
  assert.throws(
    () => mergeHistoryStores(source, target, { strict: true }),
    /could not be copied/
  );
  assert.equal(target.has('lost-1'), false);
});
