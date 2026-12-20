'use strict';

/**
 * Offline OCR (Tesseract.js) and barcode/QR decoding (zxing-wasm) for the main
 * process. Everything is local: the English OCR model lives in
 * assets/tessdata, the Tesseract core is in node_modules, and the zxing WASM
 * bytes are read from disk. No network request is made at runtime.
 *
 * Public API:
 *   const { createRecognitionService } = require('./recognition');
 *   const svc = createRecognitionService({ dataDir });
 *   await svc.recognizeText(pngBuffer); // -> { ok: true, text } | { ok: false, error }
 *   await svc.decodeCodes(pngBuffer);   // -> { ok: true, codes: [{ text, format }] } | { ok: false, error }
 *   await svc.dispose();
 *
 * The service is safe to share: calls are queued one at a time and errors are
 * returned as values instead of throwing.
 */

const path = require('node:path');
const fs = require('node:fs');

const OCR_LANG = 'eng';
const OCR_TIMEOUT_MS = 60000;
const CODE_TIMEOUT_MS = 15000;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isPngBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) && !(buffer instanceof Uint8Array)) return false;
  if (buffer.length < PNG_SIGNATURE.length) return false;
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (buffer[index] !== PNG_SIGNATURE[index]) return false;
  }
  return true;
}

function normalizeOcrText(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeCodeResults(results) {
  const codes = [];
  const seen = new Set();
  for (const item of Array.isArray(results) ? results : []) {
    const text = item && typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) continue;
    const format = item && item.format ? String(item.format) : 'Unknown';
    const key = `${format}\u0000${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    codes.push({ text, format });
  }
  return codes;
}

function toUnpackedPath(target) {
  const marker = `${path.sep}app.asar${path.sep}`;
  if (typeof target !== 'string') return target;
  if (target.includes(marker)) {
    return target.replace(marker, `${path.sep}app.asar.unpacked${path.sep}`);
  }
  if (target.endsWith(`${path.sep}app.asar`)) return `${target}.unpacked`;
  return target;
}

/**
 * Resolve asset locations for dev and packaged builds.
 * Dev: appRoot = repo root, resourcesPath unused, tessdata in assets/tessdata.
 * Packaged: appRoot = resources/app.asar (or app), tessdata in resources/tessdata
 * via electron-builder extraResources, node modules in app.asar.unpacked.
 */
function resolveRecognitionPaths({ appRoot, resourcesPath = null, isPackaged = false } = {}) {
  if (!appRoot) throw new Error('appRoot is required.');
  const unpackedRoot = isPackaged ? toUnpackedPath(appRoot) : appRoot;
  const tessdataDir = isPackaged && resourcesPath
    ? path.join(resourcesPath, 'tessdata')
    : path.join(appRoot, 'assets', 'tessdata');
  const nodeModulesDir = path.join(unpackedRoot, 'node_modules');
  return {
    tessdataDir,
    traineddataPath: path.join(tessdataDir, `${OCR_LANG}.traineddata`),
    tesseractDir: path.join(nodeModulesDir, 'tesseract.js'),
    workerPath: path.join(nodeModulesDir, 'tesseract.js', 'src', 'worker-script', 'node', 'index.js'),
    zxingWasmPath: path.join(nodeModulesDir, 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm'),
    nodeModulesDir
  };
}

function firstExisting(candidates, fallback) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch { /* keep looking */ }
  }
  return fallback || candidates[0];
}

function resolveModuleFile(request) {
  try {
    return toUnpackedPath(require.resolve(request));
  } catch {
    return null;
  }
}

function friendlyOcrError(error) {
  const message = error && error.message ? String(error.message) : String(error || '');
  if (/timeout|timed out/i.test(message)) return 'Text recognition took too long. Try a smaller image.';
  if (/traineddata|lang/i.test(message)) return 'The offline text-recognition model could not be loaded.';
  return `Text recognition failed: ${message || 'unknown error'}`;
}

function withTimeout(promise, ms, label) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timeout after ${ms} ms`)), ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function createRecognitionService(options = {}) {
  const {
    dataDir = null,
    appRoot = path.join(__dirname, '..', '..'),
    resourcesPath = process.resourcesPath || null,
    isPackaged = false,
    tesseract = null,
    codeReader = null,
    ocrTimeoutMs = OCR_TIMEOUT_MS,
    codeTimeoutMs = CODE_TIMEOUT_MS
  } = options;

  const paths = resolveRecognitionPaths({ appRoot, resourcesPath, isPackaged });
  const cachePath = dataDir ? path.join(dataDir, 'ocr-cache') : null;
  let workerPromise = null;
  let worker = null;
  let disposed = false;
  let queue = Promise.resolve();
  let zxingReady = null;

  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  function resolveOcrFiles() {
    const workerPath = firstExisting([
      paths.workerPath,
      resolveModuleFile('tesseract.js/src/worker-script/node/index.js')
    ]);
    const langPath = firstExisting([paths.tessdataDir]);
    return { workerPath, langPath };
  }

  async function getWorker() {
    if (worker) return worker;
    if (!workerPromise) {
      workerPromise = (async () => {
        const tesseractModule = tesseract || require('tesseract.js');
        const { workerPath, langPath } = resolveOcrFiles();
        if (cachePath) {
          try { fs.mkdirSync(cachePath, { recursive: true }); } catch { /* cache is optional */ }
        }
        const created = await tesseractModule.createWorker(OCR_LANG, 1, {
          workerPath,
          langPath,
          gzip: false,
          cachePath: cachePath || undefined,
          cacheMethod: cachePath ? 'write' : 'none',
          logger: () => {},
          errorHandler: (error) => console.warn('[Pinloom] OCR worker error:', error)
        });
        if (disposed) {
          try { await created.terminate(); } catch { /* already gone */ }
          throw new Error('Recognition is shutting down.');
        }
        worker = created;
        return created;
      })().catch((error) => {
        workerPromise = null;
        worker = null;
        throw error;
      });
    }
    return workerPromise;
  }

  async function resetWorker() {
    const current = worker;
    worker = null;
    workerPromise = null;
    if (current) {
      try { await current.terminate(); } catch { /* ignore */ }
    }
  }

  async function recognizeText(input) {
    if (disposed) return { ok: false, error: 'Recognition is not available.' };
    const buffer = Buffer.isBuffer(input) ? input : (input instanceof Uint8Array ? Buffer.from(input) : null);
    if (!buffer || !buffer.length) return { ok: false, error: 'There is no image to read.' };
    if (!isPngBuffer(buffer)) return { ok: false, error: 'The image is not a PNG image.' };
    return enqueue(async () => {
      try {
        const current = await getWorker();
        const result = await withTimeout(current.recognize(buffer), ocrTimeoutMs, 'Text recognition');
        const text = normalizeOcrText(result && result.data ? result.data.text : '');
        if (!text) return { ok: true, text: '', warning: 'No text was found in the image.' };
        return { ok: true, text };
      } catch (error) {
        if (worker) await resetWorker();
        return { ok: false, error: friendlyOcrError(error) };
      }
    });
  }

  async function getZxingReader() {
    if (!zxingReady) {
      zxingReady = (async () => {
        const reader = codeReader || require('zxing-wasm/reader');
        const wasmPath = firstExisting([
          paths.zxingWasmPath,
          resolveModuleFile('zxing-wasm/reader/zxing_reader.wasm')
        ]);
        if (!fs.existsSync(wasmPath)) throw new Error('The barcode decoder data file is missing.');
        const wasmBinary = new Uint8Array(fs.readFileSync(wasmPath));
        if (typeof reader.prepareZXingModule === 'function') {
          await reader.prepareZXingModule({
            overrides: { wasmBinary },
            equalityFn: (a, b) => a === b,
            fireImmediately: true
          });
        }
        return reader;
      })().catch((error) => {
        zxingReady = null;
        throw error;
      });
    }
    return zxingReady;
  }

  async function decodeCodes(input) {
    if (disposed) return { ok: false, error: 'Recognition is not available.' };
    const buffer = Buffer.isBuffer(input) ? input : (input instanceof Uint8Array ? Buffer.from(input) : null);
    if (!buffer || !buffer.length) return { ok: false, error: 'There is no image to read.' };
    if (!isPngBuffer(buffer)) return { ok: false, error: 'The image is not a PNG image.' };
    return enqueue(async () => {
      try {
        const reader = await getZxingReader();
        const results = await withTimeout(
          reader.readBarcodes(new Uint8Array(buffer), {
            tryHarder: true,
            tryRotate: true,
            tryInvert: true,
            tryDownscale: true,
            maxNumberOfSymbols: 8
          }),
          codeTimeoutMs,
          'Code scanning'
        );
        const codes = normalizeCodeResults(results);
        if (!codes.length) return { ok: true, codes: [], warning: 'No QR code or barcode was found in the image.' };
        return { ok: true, codes };
      } catch (error) {
        const message = error && error.message ? String(error.message) : String(error || '');
        if (/timeout/i.test(message)) return { ok: false, error: 'Code scanning took too long. Try a smaller image.' };
        return { ok: false, error: `Code scanning failed: ${message || 'unknown error'}` };
      }
    });
  }

  async function dispose() {
    disposed = true;
    await queue.catch(() => undefined);
    await resetWorker();
  }

  return {
    recognizeText,
    decodeCodes,
    dispose,
    paths
  };
}

module.exports = {
  createRecognitionService,
  resolveRecognitionPaths,
  normalizeOcrText,
  normalizeCodeResults,
  isPngBuffer,
  OCR_LANG
};
