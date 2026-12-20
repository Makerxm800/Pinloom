'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {
  createRecognitionService,
  resolveRecognitionPaths,
  normalizeOcrText,
  normalizeCodeResults,
  isPngBuffer,
  OCR_LANG
} = require('../src/main/recognition');

const REPO_ROOT = path.join(__dirname, '..');
// 1x1 transparent PNG.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);

function fakeTesseract({ text = 'hello', fail = false, delayMs = 0, onRecognize = null } = {}) {
  const state = { created: 0, terminated: 0, recognizeCalls: 0, active: 0, maxActive: 0 };
  const tesseract = {
    async createWorker(lang, oem, options) {
      state.created += 1;
      state.lastCreate = { lang, oem, options };
      return {
        async recognize() {
          state.recognizeCalls += 1;
          state.active += 1;
          state.maxActive = Math.max(state.maxActive, state.active);
          if (onRecognize) onRecognize();
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          state.active -= 1;
          if (fail) throw new Error('boom');
          return { data: { text } };
        },
        async terminate() { state.terminated += 1; }
      };
    }
  };
  return { tesseract, state };
}

function fakeReader({ results = [{ text: ' https://example.com ', format: 'QRCode' }], fail = false } = {}) {
  const state = { prepared: 0, readCalls: 0, lastOptions: null, wasmBinary: null };
  return {
    state,
    reader: {
      async prepareZXingModule(options) {
        state.prepared += 1;
        state.wasmBinary = options.overrides.wasmBinary;
      },
      async readBarcodes(bytes, options) {
        state.readCalls += 1;
        state.lastOptions = options;
        if (fail) throw new Error('decoder crashed');
        return results;
      }
    }
  };
}

test('isPngBuffer accepts PNG data only', () => {
  assert.equal(isPngBuffer(TINY_PNG), true);
  assert.equal(isPngBuffer(Buffer.from('not a png at all')), false);
  assert.equal(isPngBuffer(Buffer.alloc(0)), false);
  assert.equal(isPngBuffer(null), false);
  assert.equal(isPngBuffer('string'), false);
});

test('normalizeOcrText trims lines and keeps paragraphs', () => {
  assert.equal(normalizeOcrText('  Hello   world  \r\nline two \t\n\n\n\nlast\n'), 'Hello   world\nline two\n\nlast');
  assert.equal(normalizeOcrText(''), '');
  assert.equal(normalizeOcrText(null), '');
  assert.equal(normalizeOcrText(42), '');
});

test('normalizeCodeResults trims, dedupes and keeps the format', () => {
  const codes = normalizeCodeResults([
    { text: ' https://example.com ', format: 'QRCode' },
    { text: 'https://example.com', format: 'QRCode' },
    { text: '12345', format: 'EAN13' },
    { text: '   ', format: 'QRCode' },
    { text: 'same', format: 'QRCode' },
    { text: 'same', format: 'Code128' },
    null
  ]);
  assert.deepEqual(codes, [
    { text: 'https://example.com', format: 'QRCode' },
    { text: '12345', format: 'EAN13' },
    { text: 'same', format: 'QRCode' },
    { text: 'same', format: 'Code128' }
  ]);
  assert.deepEqual(normalizeCodeResults(null), []);
  assert.deepEqual(normalizeCodeResults([{ text: '', format: 'QRCode' }]), []);
  assert.deepEqual(normalizeCodeResults([{ text: 'x' }]), [{ text: 'x', format: 'Unknown' }]);
});

test('resolveRecognitionPaths points to local assets in dev', () => {
  const paths = resolveRecognitionPaths({ appRoot: REPO_ROOT, isPackaged: false });
  assert.equal(OCR_LANG, 'eng');
  assert.equal(paths.tessdataDir, path.join(REPO_ROOT, 'assets', 'tessdata'));
  assert.equal(paths.traineddataPath, path.join(REPO_ROOT, 'assets', 'tessdata', 'eng.traineddata'));
  assert.equal(paths.workerPath, path.join(REPO_ROOT, 'node_modules', 'tesseract.js', 'src', 'worker-script', 'node', 'index.js'));
  assert.equal(paths.zxingWasmPath, path.join(REPO_ROOT, 'node_modules', 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm'));
});

test('resolveRecognitionPaths moves modules out of app.asar for packaged builds', () => {
  const appRoot = path.join('/opt', 'Pinloom', 'resources', 'app.asar');
  const resourcesPath = path.join('/opt', 'Pinloom', 'resources');
  const paths = resolveRecognitionPaths({ appRoot, resourcesPath, isPackaged: true });
  assert.equal(paths.tessdataDir, path.join(resourcesPath, 'tessdata'));
  assert.equal(paths.traineddataPath, path.join(resourcesPath, 'tessdata', 'eng.traineddata'));
  assert.ok(paths.workerPath.includes(`${path.sep}app.asar.unpacked${path.sep}`));
  assert.ok(paths.zxingWasmPath.includes(`${path.sep}app.asar.unpacked${path.sep}`));
  assert.ok(!paths.workerPath.includes(`${path.sep}app.asar${path.sep}`));
});

test('resolveRecognitionPaths rejects a missing app root', () => {
  assert.throws(() => resolveRecognitionPaths({}), /appRoot/);
});

test('recognizeText returns trimmed text from the OCR worker', async () => {
  const { tesseract, state } = fakeTesseract({ text: '  Pinloom OCR test 42 \n' });
  const svc = createRecognitionService({ dataDir: null, appRoot: REPO_ROOT, tesseract });
  const result = await svc.recognizeText(TINY_PNG);
  assert.deepEqual(result, { ok: true, text: 'Pinloom OCR test 42' });
  assert.equal(state.created, 1);
  assert.equal(state.lastCreate.lang, 'eng');
  assert.equal(state.lastCreate.options.gzip, false);
  assert.equal(path.basename(state.lastCreate.options.workerPath), 'index.js');
  assert.equal(state.lastCreate.options.langPath, path.join(REPO_ROOT, 'assets', 'tessdata'));
  // The worker is reused for the next call.
  await svc.recognizeText(TINY_PNG);
  assert.equal(state.created, 1);
  await svc.dispose();
  assert.equal(state.terminated, 1);
});

test('recognizeText reuses one worker for concurrent calls in order', async () => {
  const { tesseract, state } = fakeTesseract({ text: 'ok', delayMs: 10 });
  const svc = createRecognitionService({ dataDir: null, appRoot: REPO_ROOT, tesseract });
  const results = await Promise.all([svc.recognizeText(TINY_PNG), svc.recognizeText(TINY_PNG)]);
  assert.equal(results.every((r) => r.ok), true);
  assert.equal(state.created, 1);
  assert.equal(state.maxActive, 1);
  await svc.dispose();
});

test('recognizeText rejects bad input without starting the worker', async () => {
  const { tesseract, state } = fakeTesseract();
  const svc = createRecognitionService({ dataDir: null, appRoot: REPO_ROOT, tesseract });
  assert.deepEqual(await svc.recognizeText(Buffer.alloc(0)), { ok: false, error: 'There is no image to read.' });
  assert.deepEqual(await svc.recognizeText(Buffer.from('not an image')), { ok: false, error: 'The image is not a PNG image.' });
  assert.equal(state.created, 0);
  await svc.dispose();
});

test('recognizeText returns a warning for a blank image and reports errors as values', async () => {
  const { tesseract } = fakeTesseract({ text: '   \n' });
  const svc = createRecognitionService({ dataDir: null, appRoot: REPO_ROOT, tesseract });
  const blank = await svc.recognizeText(TINY_PNG);
  assert.equal(blank.ok, true);
  assert.equal(blank.text, '');
  assert.match(blank.warning, /No text/);

  const failing = fakeTesseract({ fail: true });
  const svc2 = createRecognitionService({ dataDir: null, appRoot: REPO_ROOT, tesseract: failing.tesseract });
  const failed = await svc2.recognizeText(TINY_PNG);
  assert.equal(failed.ok, false);
  assert.match(failed.error, /Text recognition failed/);
  assert.equal(failing.state.terminated, 1, 'a failed worker is terminated so the next call starts fresh');
  await svc.dispose();
  await svc2.dispose();
});

test('recognizeText maps timeouts to a friendly error', async () => {
  const { tesseract } = fakeTesseract({ delayMs: 80 });
  const svc = createRecognitionService({ dataDir: null, appRoot: REPO_ROOT, tesseract, ocrTimeoutMs: 10 });
  const result = await svc.recognizeText(TINY_PNG);
  assert.equal(result.ok, false);
  assert.match(result.error, /took too long/);
  await svc.dispose();
});

test('decodeCodes loads the local WASM and normalises barcode results', async () => {
  const { reader, state } = fakeReader();
  const svc = createRecognitionService({ dataDir: null, appRoot: REPO_ROOT, tesseract: fakeTesseract().tesseract, codeReader: reader });
  const result = await svc.decodeCodes(TINY_PNG);
  assert.deepEqual(result, { ok: true, codes: [{ text: 'https://example.com', format: 'QRCode' }] });
  assert.equal(state.prepared, 1);
  assert.ok(state.wasmBinary instanceof Uint8Array && state.wasmBinary.length > 1000);
  assert.equal(state.lastOptions.tryHarder, true);
  await svc.decodeCodes(TINY_PNG);
  assert.equal(state.prepared, 1, 'the WASM is prepared once');
  assert.equal(state.readCalls, 2);
  await svc.dispose();
});

test('decodeCodes handles no codes, bad input and decoder errors', async () => {
  const empty = fakeReader({ results: [] });
  const svc = createRecognitionService({ dataDir: null, appRoot: REPO_ROOT, tesseract: fakeTesseract().tesseract, codeReader: empty.reader });
  const none = await svc.decodeCodes(TINY_PNG);
  assert.deepEqual(none, { ok: true, codes: [], warning: 'No QR code or barcode was found in the image.' });
  assert.deepEqual(await svc.decodeCodes(Buffer.from('junk')), { ok: false, error: 'The image is not a PNG image.' });

  const failing = fakeReader({ fail: true });
  const svc2 = createRecognitionService({ dataDir: null, appRoot: REPO_ROOT, tesseract: fakeTesseract().tesseract, codeReader: failing.reader });
  const failed = await svc2.decodeCodes(TINY_PNG);
  assert.equal(failed.ok, false);
  assert.match(failed.error, /Code scanning failed/);
  await svc.dispose();
  await svc2.dispose();
});

test('the service queues OCR and code scanning safely and stops after dispose', async () => {
  const { tesseract } = fakeTesseract({ text: 'queued', delayMs: 5 });
  const { reader } = fakeReader();
  const svc = createRecognitionService({ dataDir: null, appRoot: REPO_ROOT, tesseract, codeReader: reader });
  const [ocr, codes] = await Promise.all([svc.recognizeText(TINY_PNG), svc.decodeCodes(TINY_PNG)]);
  assert.equal(ocr.ok, true);
  assert.equal(codes.ok, true);
  await svc.dispose();
  assert.deepEqual(await svc.recognizeText(TINY_PNG), { ok: false, error: 'Recognition is not available.' });
  assert.deepEqual(await svc.decodeCodes(TINY_PNG), { ok: false, error: 'Recognition is not available.' });
});
