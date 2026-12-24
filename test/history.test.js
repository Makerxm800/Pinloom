'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  DEFAULT_HISTORY_LIMIT,
  isSafeId,
  HistoryStore,
  mergeHistoryStores,
  makeHistoryId
} = require('../src/main/history');

const PNG_A = Buffer.from('fake-png-a');
const PNG_B = Buffer.from('fake-png-b');
const PNG_C = Buffer.from('fake-png-c');
const THUMB = Buffer.from('fake-jpeg-thumb');

function makeStore(t, prefix, { limit = DEFAULT_HISTORY_LIMIT, root = null } = {}) {
  const base = root || fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  if (!root) t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const store = new HistoryStore({
    indexPath: path.join(base, 'history', 'index.json'),
    imagesDir: path.join(base, 'history', 'images'),
    thumbsDir: path.join(base, 'history', 'thumbs'),
    limit
  });
  store.init();
  return { store, base };
}

function add(store, id, createdAt, { png = PNG_A, width = 800, height = 600, thumbJpeg = THUMB } = {}) {
  return store.add({ id, png, thumbJpeg, width, height, createdAt });
}

test('isSafeId accepts generated ids and rejects path tricks', () => {
  assert.equal(isSafeId('20261219-224305-ab12cd'), true);
  assert.equal(isSafeId('shot_1'), true);
  assert.equal(isSafeId('../evil'), false);
  assert.equal(isSafeId('a/b'), false);
  assert.equal(isSafeId('a\\b'), false);
  assert.equal(isSafeId(''), false);
  assert.equal(isSafeId('a'.repeat(81)), false);
  assert.equal(isSafeId(null), false);
});

test('a new history store is empty and creates its folders', (t) => {
  const { store } = makeStore(t, 'pinloom-history-empty-');
  assert.deepEqual(store.list(), []);
  assert.equal(fs.existsSync(store.imagesDir), true);
  assert.equal(fs.existsSync(store.thumbsDir), true);
  assert.equal(fs.existsSync(store.indexPath), false);
});

test('adding captures stores the image, thumbnail and index', (t) => {
  const { store } = makeStore(t, 'pinloom-history-add-');
  const entry = add(store, 'one', 1000, { width: 1280, height: 720 });
  assert.deepEqual(entry, { id: 'one', createdAt: 1000, width: 1280, height: 720, bytes: PNG_A.length, favorite: false });
  assert.equal(fs.readFileSync(store.imagePath('one')).toString(), PNG_A.toString());
  assert.equal(fs.readFileSync(store.thumbPath('one')).toString(), THUMB.toString());

  const index = JSON.parse(fs.readFileSync(store.indexPath, 'utf8'));
  assert.equal(index.version, 1);
  assert.deepEqual(index.entries, [entry]);
  assert.deepEqual(store.list(), [entry]);

  // Returned entries are copies, so callers cannot mutate the store.
  store.list()[0].createdAt = 5;
  assert.equal(store.list()[0].createdAt, 1000);
});

test('history is sorted newest first and respects the limit', (t) => {
  const { store } = makeStore(t, 'pinloom-history-limit-', { limit: 2 });
  add(store, 'old', 1000);
  add(store, 'middle', 2000);
  add(store, 'new', 3000);
  assert.deepEqual(store.list().map((entry) => entry.id), ['new', 'middle']);
  assert.equal(store.has('old'), false);
  assert.equal(fs.existsSync(store.imagePath('old')), false);
  assert.equal(fs.existsSync(store.thumbPath('old')), false);
  assert.equal(fs.existsSync(store.imagePath('new')), true);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(store.indexPath, 'utf8')).entries.map((entry) => entry.id),
    ['new', 'middle']
  );
});

test('entries with the same timestamp sort by id and invalid values are rejected', (t) => {
  const { store } = makeStore(t, 'pinloom-history-sort-');
  add(store, 'aaa', 5000);
  add(store, 'zzz', 5000);
  assert.deepEqual(store.list().map((entry) => entry.id), ['zzz', 'aaa']);

  assert.throws(() => add(store, '../evil', 6000), /Invalid history id/);
  assert.throws(() => add(store, 'empty', 6000, { png: Buffer.alloc(0) }), /empty/);
  add(store, 'valid', 1000);
  assert.throws(() => add(store, 'valid', 7000), /already exists/);
  assert.equal(fs.existsSync(store.imagePath('valid')), true);
  assert.deepEqual(store.list().map((entry) => entry.id), ['zzz', 'aaa', 'valid']);
});

test('removing and clearing delete files and update the index', (t) => {
  const { store } = makeStore(t, 'pinloom-history-remove-');
  add(store, 'a', 1000);
  add(store, 'b', 2000);
  add(store, 'c', 3000);

  assert.equal(store.remove('b'), true);
  assert.equal(store.remove('b'), false);
  assert.deepEqual(store.list().map((entry) => entry.id), ['c', 'a']);
  assert.equal(fs.existsSync(store.imagePath('b')), false);
  assert.equal(fs.existsSync(store.thumbPath('b')), false);

  assert.equal(store.clear(), 2);
  assert.deepEqual(store.list(), []);
  assert.equal(fs.existsSync(store.imagePath('c')), false);
  assert.equal(fs.existsSync(store.imagePath('a')), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(store.indexPath, 'utf8')).entries, []);
  assert.equal(store.clear(), 0);
});

test('a corrupt or hostile index loads safely', (t) => {
  const { store } = makeStore(t, 'pinloom-history-corrupt-');
  fs.writeFileSync(store.indexPath, 'not json at all');
  store.init();
  assert.deepEqual(store.list(), []);

  fs.writeFileSync(store.indexPath, JSON.stringify({
    version: 99,
    entries: [
      { id: '../evil', createdAt: 5000, width: 10, height: 10 },
      { id: 'good', createdAt: 4000, width: 20, height: 30, bytes: 4, favorite: false },
      { id: 'good', createdAt: 3000, width: 20, height: 30, bytes: 4, favorite: false },
      { id: 'bad-time', createdAt: 'later' },
      null,
      'nope',
      { id: 'no-size', createdAt: 1000 }
    ]
  }));
  store.init();
  assert.deepEqual(store.list(), [
    { id: 'good', createdAt: 4000, width: 20, height: 30, bytes: 4, favorite: false },
    { id: 'no-size', createdAt: 1000, width: 0, height: 0, bytes: 0, favorite: false }
  ]);
});

test('mergeHistoryStores copies missing entries and keeps existing ones', (t) => {
  const source = makeStore(t, 'pinloom-history-source-', { limit: 10 }).store;
  const target = makeStore(t, 'pinloom-history-target-', { limit: 10 }).store;
  add(source, 'a', 1000, { png: PNG_A });
  add(source, 'b', 2000, { png: PNG_B });
  add(target, 'b', 9999, { png: PNG_C });
  add(target, 'c', 3000, { png: PNG_C });

  const copied = mergeHistoryStores(source, target);
  assert.equal(copied, 1);
  assert.deepEqual(target.list().map((entry) => entry.id), ['b', 'c', 'a']);
  const mergedB = target.list().find((entry) => entry.id === 'b');
  assert.equal(mergedB.createdAt, 9999, 'existing target entry wins');
  assert.equal(fs.readFileSync(target.imagePath('a')).toString(), PNG_A.toString());
  assert.equal(fs.readFileSync(target.thumbPath('a')).toString(), THUMB.toString());

  // Merging again is a no-op.
  assert.equal(mergeHistoryStores(source, target), 0);
});

test('mergeHistoryStores skips source entries whose image file is missing', (t) => {
  const source = makeStore(t, 'pinloom-history-source-missing-').store;
  const target = makeStore(t, 'pinloom-history-target-missing-').store;
  add(source, 'lost', 1000);
  add(source, 'kept', 2000);
  fs.unlinkSync(source.imagePath('lost'));

  assert.equal(mergeHistoryStores(source, target), 1);
  assert.deepEqual(target.list().map((entry) => entry.id), ['kept']);
  assert.equal(target.has('lost'), false);
});

test('a reopened store reads the saved index', (t) => {
  const first = makeStore(t, 'pinloom-history-reopen-');
  add(first.store, 'persisted', 4242, { width: 640, height: 480 });
  const reopened = new HistoryStore({
    indexPath: first.store.indexPath,
    imagesDir: first.store.imagesDir,
    thumbsDir: first.store.thumbsDir,
    limit: DEFAULT_HISTORY_LIMIT
  });
  reopened.init();
  assert.deepEqual(reopened.list(), [
    { id: 'persisted', createdAt: 4242, width: 640, height: 480, bytes: PNG_A.length, favorite: false }
  ]);
});

test('makeHistoryId builds a sortable id with random suffix', () => {
  const date = new Date(2026, 11, 19, 22, 43, 5);
  assert.equal(makeHistoryId(date, () => 'ab12cd'), '20261219-224305-ab12cd');
  assert.match(makeHistoryId(new Date(2026, 0, 2, 3, 4, 5), () => '000000'), /^20260102-030405-000000$/);
  assert.equal(makeHistoryId(new Date(2026, 0, 2, 3, 4, 5)).length, '20260102-030405-'.length + 6);
});
