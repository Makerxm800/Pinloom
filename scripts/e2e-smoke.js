'use strict';

/*
 * Pinloom end-to-end smoke test (Linux, X11 display required).
 *
 * What it does:
 *   1. Starts Pinloom, opens a test window with known colours and buttons.
 *   2. Presses the global capture hotkey (xdotool sends F1).
 *   3. Checks UI detection, magnifier, colour picker, copy colour, snapping.
 *   4. Checks pixel fine-tuning with the keyboard.
 *   5. Saves PNG, GIF, WebP and JPEG files and checks their signatures.
 *   6. Checks history playback inside the capture overlay.
 *   7. Checks copy, pin, and clipboard colour paste with F2.
 *
 * Environment variables for custom setups (for example a sandbox wrapper):
 *   PINLOOM_ELECTRON_BIN       Electron binary or wrapper (default: electron)
 *   PINLOOM_E2E_APP_PATH       App path passed to Electron (default: project root)
 *   PINLOOM_E2E_EXTRA_ARGS     Extra Electron flags, space separated
 *   PINLOOM_E2E_USER_DATA_DIR  Isolated profile directory (default: temp dir)
 *   PINLOOM_E2E_SAVE_DIR       Folder for saved test images (default: temp dir)
 *   PINLOOM_E2E_HOST_SAVE_DIR  Same folder seen from this process
 *   PINLOOM_E2E_XDOTOOL_WRAPPER  Optional wrapper for xdotool
 *   PINLOOM_E2E_HOME / PINLOOM_E2E_XDG_RUNTIME_DIR  Values for Electron
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { _electron: electron } = require('playwright-core');
const Gif = require('../src/shared/gif');

const ROOT = path.resolve(__dirname, '..');
const DISPLAY = process.env.DISPLAY || ':99';
const APP_PATH = process.env.PINLOOM_E2E_APP_PATH || ROOT;
const ELECTRON_BIN = process.env.PINLOOM_ELECTRON_BIN || require('electron');
const USER_DATA_DIR = process.env.PINLOOM_E2E_USER_DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'pinloom-e2e-'));
const SAVE_DIR = process.env.PINLOOM_E2E_SAVE_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'pinloom-e2e-out-'));
const HOST_SAVE_DIR = process.env.PINLOOM_E2E_HOST_SAVE_DIR || SAVE_DIR;
const EXTRA_ARGS = (process.env.PINLOOM_E2E_EXTRA_ARGS || '').split(/\s+/).filter(Boolean);
const logs = [];
let app = null;

function log(...parts) {
  const line = parts.map((part) => (typeof part === 'string' ? part : JSON.stringify(part))).join(' ');
  logs.push(line);
  console.log(line);
}

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function assertNear(actual, expected, tolerance, message) {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`Assertion failed: ${message} (actual ${actual}, expected ${expected} ± ${tolerance})`);
  }
}

async function waitFor(check, timeout = 5000, interval = 100) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw lastError || new Error('Timed out while waiting for a condition.');
}

function sendKey(key) {
  const env = { ...process.env, DISPLAY };
  if (process.env.PINLOOM_E2E_XDOTOOL_WRAPPER) {
    execFileSync(
      process.env.PINLOOM_E2E_XDOTOOL_WRAPPER,
      ['/bin/bash', '-c', `DISPLAY=${DISPLAY} xdotool key ${key}`],
      { env, timeout: 10000, stdio: 'pipe' }
    );
  } else {
    execFileSync('xdotool', ['key', key], { env, timeout: 10000, stdio: 'pipe' });
  }
}

function moveCursor(x, y) {
  const env = { ...process.env, DISPLAY };
  const px = String(Math.round(x));
  const py = String(Math.round(y));
  if (process.env.PINLOOM_E2E_XDOTOOL_WRAPPER) {
    execFileSync(
      process.env.PINLOOM_E2E_XDOTOOL_WRAPPER,
      ['/bin/bash', '-c', `DISPLAY=${DISPLAY} xdotool mousemove --sync ${px} ${py}`],
      { env, timeout: 10000, stdio: 'pipe' }
    );
  } else {
    execFileSync('xdotool', ['mousemove', '--sync', px, py], { env, timeout: 10000, stdio: 'pipe' });
  }
}

function makeAnimatedGif(width = 64, height = 48) {
  const solid = (r, g, b) => {
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      rgba[i * 4] = r;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = b;
      rgba[i * 4 + 3] = 255;
    }
    return Buffer.from(Gif.encodeGif(rgba, width, height, { dither: false }));
  };
  const first = solid(255, 70, 60);
  const second = solid(60, 130, 255);
  const descriptor = first[10] & 0x80 ? 13 + 3 * (1 << ((first[10] & 7) + 1)) : 13;
  const loop = Buffer.from('21FF0B4E45545343415045322E300301000000', 'hex');
  const gce = Buffer.from([0x21, 0xf9, 0x04, 0x00, 0x0c, 0x00, 0x00, 0x00]);
  return Buffer.concat([
    first.subarray(0, descriptor),
    loop,
    first.subarray(descriptor, first.length - 1),
    gce,
    second.subarray(descriptor, second.length - 1),
    Buffer.from([0x3b])
  ]);
}

function fixtureHtml() {
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #101828; font-family: sans-serif; }
  .panel { position: absolute; left: 24px; top: 24px; width: 512px; height: 352px; background: #1a2338; border-radius: 14px; }
  .title { position: absolute; left: 24px; top: 24px; width: 180px; height: 12px; background: #e8efff; border-radius: 4px; }
  .primary { position: absolute; left: 40px; top: 74px; width: 160px; height: 48px; border: 0; border-radius: 10px; background: #2b5cff; cursor: default; }
  .primary .bar { position: absolute; left: 16px; top: 19px; width: 76px; height: 10px; background: #ffffff; border-radius: 3px; }
  .secondary { position: absolute; left: 220px; top: 74px; width: 124px; height: 48px; border: 0; border-radius: 10px; background: #33405e; cursor: default; }
  .secondary .bar { position: absolute; left: 18px; top: 19px; width: 60px; height: 10px; background: #f0f4ff; border-radius: 3px; }
  .card { position: absolute; left: 40px; top: 154px; width: 304px; height: 150px; background: #202b45; border-radius: 10px; }
  .row { position: absolute; left: 18px; top: 20px; width: 210px; height: 10px; background: #d9e3ff; border-radius: 3px; }
  .row.short { top: 44px; width: 150px; background: #aab8db; }
  .chip { position: absolute; left: 18px; top: 84px; width: 96px; height: 36px; background: #3f7bff; border-radius: 8px; }
  .chip.alt { left: 130px; width: 72px; background: #34425f; }
  .photo { position: absolute; left: 368px; top: 154px; width: 112px; height: 150px; border-radius: 10px; background: linear-gradient(135deg, #ff8a5c, #b34dff 55%, #2bd6ff); }
</style></head><body>
  <div class="panel">
    <div class="title"></div>
    <button id="primary" class="primary"><span class="bar"></span></button>
    <button id="secondary" class="secondary"><span class="bar"></span></button>
    <div class="card"><div class="row"></div><div class="row short"></div><div class="chip"></div><div class="chip alt"></div></div>
  </div>
  <div class="photo"></div>
</body></html>`;
}

async function main() {
  if (!process.env.PINLOOM_E2E_PREPARED) {
    fs.mkdirSync(USER_DATA_DIR, { recursive: true });
    fs.mkdirSync(SAVE_DIR, { recursive: true });
  }
  for (const name of ['shot.png', 'shot.gif', 'shot.webp', 'shot.jpg']) {
    try { fs.rmSync(path.join(HOST_SAVE_DIR, name), { force: true }); } catch { /* ignore */ }
  }

  const args = [APP_PATH];
  if (process.platform === 'linux') args.push('--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage');
  args.push(...EXTRA_ARGS);

  app = await electron.launch({
    executablePath: ELECTRON_BIN,
    args,
    cwd: ROOT,
    env: {
      ...process.env,
      DISPLAY,
      HOME: process.env.PINLOOM_E2E_HOME || process.env.HOME || '/root',
      XDG_RUNTIME_DIR: process.env.PINLOOM_E2E_XDG_RUNTIME_DIR || process.env.XDG_RUNTIME_DIR || '/tmp/pinloom-runtime',
      PINLOOM_USER_DATA_DIR: USER_DATA_DIR,
      PINLOOM_DEBUG: '0'
    },
    timeout: 45000
  });

  const mainProcess = app.process();
  if (mainProcess && mainProcess.stderr) {
    mainProcess.stderr.on('data', (chunk) => logs.push(`[main stderr] ${String(chunk).trimEnd()}`));
  }
  app.on('window', (page) => {
    page.on('pageerror', (error) => logs.push(`[pageerror] ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') logs.push(`[console.error] ${message.text()}`);
    });
  });

  log('launched app');

  // Open a fixture window so the captured screen has real UI rectangles.
  const fixturePromise = app.waitForEvent('window', { timeout: 15000 });
  await app.evaluate(({ BrowserWindow }, html) => {
    const win = new BrowserWindow({
      x: 80,
      y: 70,
      width: 560,
      height: 400,
      frame: false,
      show: true,
      resizable: false,
      minimizable: false,
      backgroundColor: '#101828',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    globalThis.__pinloomFixture = win;
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  }, fixtureHtml());
  const fixture = await fixturePromise;
  await fixture.waitForLoadState('domcontentloaded');
  await fixture.waitForSelector('#primary');
  await fixture.waitForTimeout(500);

  const fixtureBounds = await app.evaluate(() => globalThis.__pinloomFixture.getBounds());
  const fixtureMetrics = await fixture.evaluate(() => {
    const pick = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    return { primary: pick('#primary'), secondary: pick('#secondary'), card: pick('.card') };
  });
  // A point inside the primary button, away from its white text bar.
  const hoverX = fixtureBounds.x + fixtureMetrics.primary.x + fixtureMetrics.primary.width - 14;
  const hoverY = fixtureBounds.y + fixtureMetrics.primary.y + fixtureMetrics.primary.height / 2;
  log('fixture bounds', fixtureBounds, 'hover', { x: hoverX, y: hoverY });

  async function openCapture() {
    const windowPromise = app.waitForEvent('window', { timeout: 15000 });
    sendKey('F1');
    const overlay = await windowPromise;
    await overlay.waitForLoadState('domcontentloaded');
    await overlay.waitForSelector('#overlay[data-state="selecting"], #overlay[data-state="error"]', { timeout: 15000 });
    const state = await overlay.getAttribute('#overlay', 'data-state');
    if (state !== 'selecting') {
      const hint = await overlay.locator('#hintText').innerText().catch(() => '');
      throw new Error(`Capture overlay failed to open on the live screen: state=${state} hint=${hint}`);
    }
    return overlay;
  }

  async function overlayOrigin() {
    return app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((candidate) => candidate.getTitle().includes('capture'));
      return win ? win.getBounds() : { x: 0, y: 0 };
    });
  }

  async function dragSelect(overlay, from, to) {
    await overlay.keyboard.down('Alt'); // bypass snapping for the plain region test
    await overlay.mouse.move(from.x, from.y);
    await overlay.mouse.down();
    await overlay.mouse.move(to.x, to.y, { steps: 6 });
    await overlay.mouse.up();
    await overlay.keyboard.up('Alt');
    await overlay.waitForSelector('#overlay[data-state="editing"]', { timeout: 5000 });
  }

  async function mockSaveDialog(targetFilePath) {
    await app.evaluate(({ dialog }, target) => {
      if (!globalThis.__pinloomOriginalSaveDialog) {
        globalThis.__pinloomOriginalSaveDialog = dialog.showSaveDialog;
      }
      globalThis.__pinloomSaveOptions = [];
      dialog.showSaveDialog = async (...args) => {
        const options = args.length > 1 ? args[args.length - 1] : args[0];
        globalThis.__pinloomSaveOptions.push(options);
        return { canceled: false, filePath: target };
      };
    }, targetFilePath);
  }

  async function saveFromOverlay(overlay, format, fileName) {
    const insidePath = path.posix.join(SAVE_DIR, fileName);
    const hostPath = path.join(HOST_SAVE_DIR, fileName);
    await mockSaveDialog(insidePath);
    await overlay.selectOption('#formatSelect', format);
    const closed = overlay.waitForEvent('close', { timeout: 10000 });
    await overlay.click('#saveBtn');
    try {
      await closed;
    } catch (error) {
      const toast = await overlay.locator('#toast').innerText().catch(() => '');
      const state = await overlay.getAttribute('#overlay', 'data-state').catch(() => '');
      throw new Error(`Overlay did not close after saving ${format}: state=${state} toast=${toast}`);
    }
    const buffer = fs.readFileSync(hostPath);
    assert(buffer.length > 200, `${format} file should not be empty (${buffer.length} bytes)`);
    const options = await app.evaluate(() => globalThis.__pinloomSaveOptions[globalThis.__pinloomSaveOptions.length - 1]);
    log(`saved ${format}: ${fileName}, ${buffer.length} bytes, dialog title "${options.title}"`);
    return { buffer, options };
  }

  // -------------------------------------------------------------------------
  // 1. Live capture: detection, magnifier, colour picker, snap click, refine
  // -------------------------------------------------------------------------
  const overlay1 = await openCapture();
  const origin = await overlayOrigin();

  await overlay1.mouse.move(hoverX - origin.x, hoverY - origin.y);
  await overlay1.waitForSelector('#snapBox:not([hidden])', { timeout: 7000 });
  const snapRect = await overlay1.evaluate(() => {
    const rect = document.getElementById('snapBox').getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, tag: document.getElementById('snapTag').textContent };
  });
  log('snap box', snapRect);
  const expectedPrimary = {
    x: fixtureBounds.x + fixtureMetrics.primary.x - origin.x,
    y: fixtureBounds.y + fixtureMetrics.primary.y - origin.y,
    width: fixtureMetrics.primary.width,
    height: fixtureMetrics.primary.height
  };
  assertNear(snapRect.x, expectedPrimary.x, 6, 'snap box left edge matches the button');
  assertNear(snapRect.y, expectedPrimary.y, 6, 'snap box top edge matches the button');
  assertNear(snapRect.width, expectedPrimary.width, 8, 'snap box width matches the button');
  assertNear(snapRect.height, expectedPrimary.height, 8, 'snap box height matches the button');
  assert(/UI element/.test(snapRect.tag), 'snap tag names the detected UI element');

  assert(await overlay1.locator('#loupe').isVisible(), 'magnifier is visible while hovering the image');
  const pickHex = (await overlay1.locator('#pickValue').innerText()).trim();
  assert(pickHex === '#2b5cff', `picked pixel colour should be #2b5cff, got ${pickHex}`);
  assert(/^\d+, \d+$/.test((await overlay1.locator('#loupeCoords').innerText()).trim()), 'magnifier shows pixel coordinates');
  assert((await overlay1.locator('#loupeValue').innerText()).trim() === '#2b5cff', 'magnifier shows the pixel colour');

  await overlay1.keyboard.press('c');
  await waitFor(async () => {
    const text = await app.evaluate(async ({ clipboard }) => clipboard.readText());
    return text === '#2b5cff' ? text : null;
  }, 4000);
  log('copied colour value via C');

  await overlay1.click('#colorFormatBtn');
  const rgbText = (await overlay1.locator('#pickValue').innerText()).trim();
  assert(rgbText === 'rgb(43, 92, 255)', `RGB format should show rgb(43, 92, 255), got ${rgbText}`);
  await overlay1.keyboard.press('Shift+C');
  const hslText = (await overlay1.locator('#pickValue').innerText()).trim();
  assert(/^hsl\(/.test(hslText), `HSL format should start with hsl(, got ${hslText}`);
  assert((await overlay1.locator('#colorFormatBtn').innerText()).trim() === 'HSL', 'format button says HSL');
  log('colour formats:', rgbText, '->', hslText);

  // Move back over the button and click without dragging to capture the UI box.
  await overlay1.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  await overlay1.mouse.move(hoverX - origin.x, hoverY - origin.y);
  await overlay1.waitForSelector('#snapBox:not([hidden])', { timeout: 4000 });
  await overlay1.mouse.down();
  await overlay1.mouse.up();
  await overlay1.waitForSelector('#overlay[data-state="editing"]', { timeout: 5000 });
  const canvasSize = await overlay1.evaluate(() => ({ w: document.getElementById('canvas').width, h: document.getElementById('canvas').height }));
  log('canvas after smart click', canvasSize);
  assertNear(canvasSize.w, expectedPrimary.width, 8, 'cropped width matches the UI button');
  assertNear(canvasSize.h, expectedPrimary.height, 8, 'cropped height matches the UI button');

  await overlay1.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  const cutBefore = await overlay1.evaluate(() => {
    const r = document.getElementById('cutout').getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  await overlay1.keyboard.press('g');
  await overlay1.waitForSelector('#overlay[data-state="refining"]', { timeout: 3000 });
  assert(await overlay1.locator('#refineHud').isVisible(), 'adjust HUD is visible');
  await overlay1.keyboard.press('ArrowRight');
  await overlay1.waitForTimeout(80);
  const cutArrow = await overlay1.evaluate(() => {
    const r = document.getElementById('cutout').getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  assertNear(cutArrow.x - cutBefore.x, 1, 0.2, 'ArrowRight moves the area by one pixel');
  await overlay1.keyboard.press('Shift+ArrowRight');
  await overlay1.waitForTimeout(80);
  const cutShift = await overlay1.evaluate(() => document.getElementById('cutout').getBoundingClientRect().x);
  assertNear(cutShift - cutArrow.x, 10, 0.2, 'Shift+ArrowRight moves the area by ten pixels');
  await overlay1.keyboard.press('d');
  await overlay1.keyboard.down('Alt');
  await overlay1.keyboard.press('a');
  await overlay1.keyboard.up('Alt');
  await overlay1.waitForTimeout(80);
  const cutEdges = await overlay1.evaluate(() => {
    const r = document.getElementById('cutout').getBoundingClientRect();
    return { x: r.x, width: r.width, badge: document.getElementById('sizeBadge').textContent };
  });
  assertNear(cutEdges.x - cutShift, 1, 0.2, 'Alt+A shrinks the left edge by one pixel');
  assertNear(cutEdges.width - cutArrow.width, 0, 0.2, 'D grows the right edge and Alt+A shrinks the left edge');
  assert(/^\d+ × \d+$/.test(cutEdges.badge.trim()), `size badge shows pixels after fine-tuning: ${cutEdges.badge}`);
  log('refine keys ok, badge', cutEdges.badge.trim());
  await overlay1.keyboard.press('Enter');
  await overlay1.waitForSelector('#overlay[data-state="editing"]', { timeout: 3000 });
  assert(await overlay1.locator('#toolbar').isVisible(), 'toolbar returns after refining');

  const savedPng = await saveFromOverlay(overlay1, 'png', 'shot.png');
  assert(savedPng.buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'PNG signature is correct');
  assert(savedPng.options.filters[0].extensions.includes('png'), 'PNG save dialog uses a PNG filter');
  assert(/PNG/.test(savedPng.options.title), 'PNG save dialog title mentions PNG');

  // -------------------------------------------------------------------------
  // 2. History playback, then save GIF
  // -------------------------------------------------------------------------
  const overlay2 = await openCapture();
  await overlay2.keyboard.press(']');
  await waitFor(async () => {
    const label = (await overlay2.locator('#frameLabel').innerText()).trim();
    return label === 'Earlier 1 / 1' ? label : null;
  }, 6000);
  const earlierLabel = (await overlay2.locator('#hintText').innerText()).trim();
  assert(/Earlier snip 1 of 1/.test(earlierLabel), `history frame hint is shown, got: ${earlierLabel}`);
  await overlay2.keyboard.press('[');
  await waitFor(async () => (await overlay2.locator('#frameLabel').innerText()).trim() === 'Live screen', 4000);
  log('history playback: live -> earlier -> live ok');

  await overlay2.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  await dragSelect(overlay2, { x: 720, y: 560 }, { x: 900, y: 690 });
  const savedGif = await saveFromOverlay(overlay2, 'gif', 'shot.gif');
  assert(savedGif.buffer.subarray(0, 6).toString('ascii') === 'GIF89a', 'GIF signature is correct');
  const gifWidth = savedGif.buffer.readUInt16LE(6);
  const gifHeight = savedGif.buffer.readUInt16LE(8);
  assert(gifWidth > 40 && gifHeight > 40, `GIF dimensions are reasonable (${gifWidth}x${gifHeight})`);
  assert(savedGif.options.filters[0].extensions.includes('gif'), 'GIF save dialog uses a GIF filter');
  log(`gif dimensions ${gifWidth}x${gifHeight}`);

  // -------------------------------------------------------------------------
  // 3. Save WebP and JPEG
  // -------------------------------------------------------------------------
  for (const [format, fileName, check] of [
    ['webp', 'shot.webp', (buffer) => buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP'],
    ['jpg', 'shot.jpg', (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff]
  ]) {
    const overlay = await openCapture();
    await overlay.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    await dragSelect(overlay, { x: 700, y: 540 }, { x: 880, y: 680 });
    const saved = await saveFromOverlay(overlay, format, fileName);
    assert(check(saved.buffer), `${format.toUpperCase()} signature is correct`);
    assert(saved.options.filters[0].extensions.includes(format === 'jpg' ? 'jpg' : format), `${format} save dialog uses the right filter`);
  }

  // -------------------------------------------------------------------------
  // 4. Copy action
  // -------------------------------------------------------------------------
  const overlayCopy = await openCapture();
  await overlayCopy.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  await overlayCopy.keyboard.down('Alt');
  await overlayCopy.mouse.move(700, 520);
  await overlayCopy.mouse.down();
  await overlayCopy.mouse.move(860, 650, { steps: 6 });
  await overlayCopy.mouse.up();
  await overlayCopy.keyboard.up('Alt');
  await overlayCopy.waitForSelector('#overlay[data-state="editing"]', { timeout: 5000 });
  await overlayCopy.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  const copyClosed = overlayCopy.waitForEvent('close', { timeout: 10000 });
  await overlayCopy.keyboard.press('Enter');
  await copyClosed;
  const copiedImage = await app.evaluate(async ({ clipboard }) => {
    const items = await clipboard.read();
    for (const item of items || []) {
      for (const type of item.types || []) {
        if (typeof type === 'string' && type.startsWith('image/')) {
          const payload = await item.getType(type);
          if (payload && payload.size > 0) return true;
        }
      }
    }
    return false;
  });
  assert(copiedImage, 'Enter copies the capture to the clipboard as an image');
  log('copy action ok');

  // -------------------------------------------------------------------------
  // 4b. Phase 2 annotations: styles, ellipse, line, callouts, eraser, redo
  // -------------------------------------------------------------------------
  const overlayAnnot = await openCapture();
  await overlayAnnot.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  await dragSelect(overlayAnnot, { x: 700, y: 520 }, { x: 900, y: 680 });
  await overlayAnnot.waitForSelector('#toolbar', { state: 'visible', timeout: 4000 });
  const canvasBox = await overlayAnnot.evaluate(() => {
    const r = document.getElementById('canvas').getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });
  const at = (fx, fy) => ({ x: canvasBox.x + canvasBox.width * fx, y: canvasBox.y + canvasBox.height * fy });
  const pixelAt = (fx, fy) => overlayAnnot.evaluate(([x, y]) => {
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');
    const px = Math.min(canvas.width - 1, Math.max(0, Math.floor(x * canvas.width)));
    const py = Math.min(canvas.height - 1, Math.max(0, Math.floor(y * canvas.height)));
    const data = ctx.getImageData(px, py, 1, 1).data;
    return [data[0], data[1], data[2], data[3]];
  }, [fx, fy]);
  const samePixel = (a, b, tolerance = 12) => Math.abs(a[0] - b[0]) <= tolerance
    && Math.abs(a[1] - b[1]) <= tolerance && Math.abs(a[2] - b[2]) <= tolerance;
  const isRed = (pixel) => pixel[0] > 200 && pixel[1] < 130 && pixel[2] < 130;
  const dragOnCanvas = async (from, to) => {
    await overlayAnnot.mouse.move(from.x, from.y);
    await overlayAnnot.mouse.down();
    await overlayAnnot.mouse.move(to.x, to.y, { steps: 8 });
    await overlayAnnot.mouse.up();
  };
  const baseCentre = await pixelAt(0.35, 0.42);

  await overlayAnnot.click('#styleBtn');
  await overlayAnnot.waitForSelector('#stylePanel:not([hidden])', { timeout: 3000 });
  await overlayAnnot.click('[data-line-style="dashed"]');
  await overlayAnnot.click('[data-fill-style="soft"]');
  await overlayAnnot.click('[data-shadow="on"]');
  const styleState = await overlayAnnot.evaluate(() => ({
    line: document.querySelector('[data-line-style][aria-pressed="true"]').dataset.lineStyle,
    fill: document.querySelector('[data-fill-style][aria-pressed="true"]').dataset.fillStyle,
    shadow: document.querySelector('[data-shadow][aria-pressed="true"]').dataset.shadow,
    expanded: document.getElementById('styleBtn').getAttribute('aria-expanded')
  }));
  assert(JSON.stringify(styleState) === JSON.stringify({ line: 'dashed', fill: 'soft', shadow: 'on', expanded: 'true' }), `style panel controls update: ${JSON.stringify(styleState)}`);
  await overlayAnnot.keyboard.press('Escape');
  assert(await overlayAnnot.locator('#stylePanel').isHidden(), 'Escape closes the style panel');
  assert(await overlayAnnot.getAttribute('#overlay', 'data-state') === 'editing', 'closing the style panel does not cancel the capture');
  log('style panel ok', styleState);

  await overlayAnnot.keyboard.press('o');
  assert(await overlayAnnot.getAttribute('[data-tool="ellipse"]', 'aria-pressed') === 'true', 'O selects the ellipse tool');
  await dragOnCanvas(at(0.12, 0.18), at(0.58, 0.66));
  await waitFor(async () => !(await overlayAnnot.locator('#undoBtn').isDisabled()), 3000);
  const ellipseCentre = await pixelAt(0.35, 0.42);
  assert(!samePixel(ellipseCentre, baseCentre), 'soft-filled ellipse changes the centre pixel');
  assert(await overlayAnnot.locator('#redoBtn').isDisabled(), 'redo is disabled after a new drawing');
  log('ellipse drawn with dashed outline, soft fill and shadow');

  await overlayAnnot.keyboard.press('l');
  const lineBefore = await pixelAt(0.78, 0.78);
  await dragOnCanvas(at(0.60, 0.78), at(0.95, 0.78));
  const linePixel = await pixelAt(0.78, 0.78);
  assert(!samePixel(linePixel, lineBefore), 'line changes pixels along its path');
  log('line drawn');

  await overlayAnnot.keyboard.press('n');
  const calloutOne = at(0.80, 0.25);
  const calloutTwo = at(0.80, 0.50);
  await overlayAnnot.mouse.click(calloutOne.x, calloutOne.y);
  await overlayAnnot.mouse.click(calloutTwo.x, calloutTwo.y);
  const calloutSampleX = 0.80 + 10 / canvasBox.width;
  assert(isRed(await pixelAt(calloutSampleX, 0.25)), 'first callout has a solid colour fill');
  assert(isRed(await pixelAt(calloutSampleX, 0.50)), 'second callout has a solid colour fill');
  log('numbered callouts placed');

  await overlayAnnot.keyboard.press('e');
  assert(await overlayAnnot.getAttribute('[data-tool="eraser"]', 'aria-pressed') === 'true', 'E selects the eraser tool');
  await overlayAnnot.mouse.move(calloutOne.x, calloutOne.y);
  assert(await overlayAnnot.locator('#eraserRing').isVisible(), 'eraser ring follows the cursor');
  await overlayAnnot.mouse.down();
  await overlayAnnot.mouse.up();
  assert(!isRed(await pixelAt(calloutSampleX, 0.25)), 'eraser removes the first callout');
  assert(isRed(await pixelAt(calloutSampleX, 0.50)), 'eraser leaves the second callout');

  await overlayAnnot.keyboard.press('Control+z');
  await waitFor(async () => isRed(await pixelAt(calloutSampleX, 0.25)), 2500);
  assert(!(await overlayAnnot.locator('#redoBtn').isDisabled()), 'redo becomes available after undo');
  await overlayAnnot.click('#redoBtn');
  await waitFor(async () => !isRed(await pixelAt(calloutSampleX, 0.25)), 2500);
  await overlayAnnot.keyboard.press('Control+z');
  await waitFor(async () => isRed(await pixelAt(calloutSampleX, 0.25)), 2500);
  log('eraser with undo and redo ok');

  await overlayAnnot.keyboard.press('r');
  const rectBefore = await pixelAt(0.24, 0.83);
  await dragOnCanvas(at(0.08, 0.72), at(0.40, 0.94));
  assert(!samePixel(await pixelAt(0.24, 0.83), rectBefore), 'soft-filled rectangle changes its centre pixel');
  await overlayAnnot.keyboard.press('Control+z');
  await waitFor(async () => samePixel(await pixelAt(0.24, 0.83), rectBefore), 2500);
  await overlayAnnot.keyboard.press('Control+Shift+z');
  await waitFor(async () => !samePixel(await pixelAt(0.24, 0.83), rectBefore), 2500);
  log('keyboard undo and redo ok');

  const savedAnnot = await saveFromOverlay(overlayAnnot, 'png', 'phase2.png');
  assert(savedAnnot.buffer.length > 500, 'annotated PNG is saved');
  log(`phase 2 annotations saved: phase2.png, ${savedAnnot.buffer.length} bytes`);

  // -------------------------------------------------------------------------
  // 5. Pin image, then paste a colour value with F2
  // -------------------------------------------------------------------------
  const overlayPin = await openCapture();
  await overlayPin.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  await dragSelect(overlayPin, { x: 700, y: 520 }, { x: 860, y: 650 });
  const pinWindowPromise = app.waitForEvent('window', { timeout: 10000 });
  const pinOverlayClosed = overlayPin.waitForEvent('close', { timeout: 10000 });
  await overlayPin.click('#pinBtn');
  const pinPage = await pinWindowPromise;
  await pinPage.waitForLoadState('domcontentloaded');
  await pinPage.waitForFunction(() => {
    const image = document.getElementById('pinImage');
    return Boolean(image && !image.hidden && image.complete && image.naturalWidth > 0);
  }, null, { timeout: 8000 });
  await pinOverlayClosed;
  const pinInfo = await pinPage.evaluate(() => {
    const image = document.getElementById('pinImage');
    return { width: image.naturalWidth, height: image.naturalHeight, title: document.title };
  });
  assert(pinInfo.width > 0 && pinInfo.height > 0, 'pinned image has pixels');
  log('pinned image', pinInfo);

  await app.evaluate(async ({ clipboard }) => { await clipboard.writeText('#ff5c8a'); });
  const colorPinPromise = app.waitForEvent('window', { timeout: 10000 });
  sendKey('F2');
  const colorPage = await colorPinPromise;
  await colorPage.waitForLoadState('domcontentloaded');
  await colorPage.waitForSelector('#pinColor:not([hidden])', { timeout: 8000 });
  const colorInfo = await colorPage.evaluate(() => {
    const swatch = document.getElementById('pinColor');
    return {
      background: getComputedStyle(swatch).backgroundColor,
      label: document.getElementById('pinColorLabel').textContent,
      title: document.title
    };
  });
  assert(colorInfo.background === 'rgb(255, 92, 138)', `colour swatch background is #ff5c8a (${colorInfo.background})`);
  assert(colorInfo.label === '#ff5c8a', 'colour swatch shows the pasted value');
  assert(/#ff5c8a/.test(colorInfo.title), 'colour swatch window title shows the colour');
  log('clipboard colour paste ok', colorInfo);

  // -------------------------------------------------------------------------
  // 6. Phase 3 pins: text, HTML, animated GIF, rotate/flip and pin groups
  // -------------------------------------------------------------------------
  const pinBoundsByTitle = (part) => app.evaluate(({ BrowserWindow }, titlePart) => {
    const win = BrowserWindow.getAllWindows().find((candidate) => candidate && candidate.getTitle().includes(titlePart));
    return win ? win.getBounds() : null;
  }, part);
  const pinState = (page) => page.evaluate(() => window.pinloomPin.getState());
  const revealToolbar = async (page) => {
    await page.hover('#pin');
    await page.waitForTimeout(240);
  };

  // Plain text pin.
  await app.evaluate(async ({ clipboard }) => {
    await clipboard.writeText('Pinloom text pin\nSecond line with <b>tags</b> shown as text');
  });
  const textPinPromise = app.waitForEvent('window', { timeout: 10000 });
  sendKey('F2');
  const textPage = await textPinPromise;
  await textPage.waitForLoadState('domcontentloaded');
  await textPage.waitForSelector('#pinText:not([hidden])', { timeout: 8000 });
  const textInfo = await textPage.evaluate(async () => {
    const state = await window.pinloomPin.getState();
    const textEl = document.getElementById('pinText');
    return {
      kind: state.kind,
      text: textEl.textContent,
      whiteSpace: getComputedStyle(textEl).whiteSpace,
      background: getComputedStyle(document.getElementById('pin')).backgroundColor,
      title: document.title,
      transformHidden: document.getElementById('rotateBtn').hidden
    };
  });
  assert(textInfo.kind === 'text', 'plain text becomes a text pin');
  assert(textInfo.text.includes('Second line with <b>tags</b> shown as text'), 'text pin shows markup as literal text');
  assert(textInfo.whiteSpace === 'pre-wrap', 'text pin keeps line breaks');
  assert(textInfo.background === 'rgb(255, 255, 255)', 'text pin has a light readable background');
  assert(textInfo.transformHidden, 'text pins hide rotate and flip buttons');
  log('text pin ok', { kind: textInfo.kind, title: textInfo.title });

  // HTML / rich-text pin with script, unsafe link and remote image removed.
  const richHtml = '<h2>Release notes</h2><p>Hello <b>bold</b> <a href="https://example.com/docs" onclick="window.__xss=1">docs</a> <a href="javascript:alert(1)">bad</a></p><script>window.__xss=2;<\/script><img src="https://example.com/track.png" onerror="window.__xss=3">';
  await app.evaluate(async ({ clipboard, ClipboardItem }, html) => {
    await clipboard.write([new ClipboardItem({ 'text/html': html, 'text/plain': 'Release notes Hello bold docs bad' })]);
  }, richHtml);
  const htmlPinPromise = app.waitForEvent('window', { timeout: 10000 });
  sendKey('F2');
  const htmlPage = await htmlPinPromise;
  await htmlPage.waitForLoadState('domcontentloaded');
  await htmlPage.waitForSelector('#pinRich:not([hidden])', { timeout: 8000 });
  const htmlInfo = await htmlPage.evaluate(async () => {
    const state = await window.pinloomPin.getState();
    const rich = document.getElementById('pinRich');
    return {
      kind: state.kind,
      leakedScript: typeof window.__xss,
      heading: rich.querySelector('h2') ? rich.querySelector('h2').textContent : null,
      bold: rich.querySelector('b') ? rich.querySelector('b').textContent : null,
      links: Array.from(rich.querySelectorAll('a')).map((link) => ({
        text: link.textContent,
        href: link.getAttribute('href'),
        rel: link.getAttribute('rel') || '',
        onclick: link.getAttribute('onclick')
      })),
      scripts: rich.querySelectorAll('script').length,
      images: rich.querySelectorAll('img').length,
      title: document.title
    };
  });
  assert(htmlInfo.kind === 'html', 'HTML clipboard becomes a rich-text pin');
  assert(htmlInfo.leakedScript === 'undefined', 'sanitized HTML pin does not run scripts');
  assert(htmlInfo.heading === 'Release notes' && htmlInfo.bold === 'bold', 'safe rich formatting is kept');
  assert(htmlInfo.scripts === 0 && htmlInfo.images === 0, 'scripts and remote images are removed');
  assert(htmlInfo.links.length === 1 && htmlInfo.links[0].href === 'https://example.com/docs' && htmlInfo.links[0].rel.includes('noopener') && htmlInfo.links[0].onclick === null, 'only safe links with rel attributes survive');
  log('HTML pin ok', { kind: htmlInfo.kind, links: htmlInfo.links.length });

  // Animated GIF pin from a copied local file path.
  const gifHostPath = path.join(HOST_SAVE_DIR, 'anim.gif');
  const gifMainPath = path.join(SAVE_DIR, 'anim.gif');
  fs.writeFileSync(gifHostPath, makeAnimatedGif(64, 48));
  await app.evaluate(async ({ clipboard }, filePath) => { await clipboard.writeText(filePath); }, gifMainPath);
  const gifPinPromise = app.waitForEvent('window', { timeout: 10000 });
  sendKey('F2');
  const gifPage = await gifPinPromise;
  await gifPage.waitForLoadState('domcontentloaded');
  await gifPage.waitForFunction(() => {
    const image = document.getElementById('pinImage');
    return Boolean(image && !image.hidden && image.complete && image.naturalWidth > 0);
  }, null, { timeout: 8000 });
  const gifInfo = await gifPage.evaluate(async () => {
    const state = await window.pinloomPin.getState();
    const image = document.getElementById('pinImage');
    return {
      kind: state.kind,
      width: state.width,
      height: state.height,
      frames: state.frames,
      animated: state.animated,
      srcPrefix: image.src.slice(0, 22),
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      title: document.title,
      rotateHidden: document.getElementById('rotateBtn').hidden
    };
  });
  assert(gifInfo.kind === 'gif' && gifInfo.animated === true && gifInfo.frames === 2, 'animated GIF paste reads both frames');
  assert(gifInfo.srcPrefix === 'data:image/gif;base64,', 'GIF pin keeps the original GIF bytes for animation');
  assert(gifInfo.naturalWidth === 64 && gifInfo.naturalHeight === 48, 'GIF pin has the expected pixel size');
  assert(/Animated GIF/.test(gifInfo.title), 'GIF pin title names the animation');
  assert(!gifInfo.rotateHidden, 'GIF pins show rotate and flip buttons');
  log('animated GIF pin ok', { frames: gifInfo.frames, size: [gifInfo.width, gifInfo.height] });

  // Rotate and flip on the GIF pin.
  const gifBoundsBefore = await pinBoundsByTitle('Animated GIF');
  await revealToolbar(gifPage);
  await gifPage.click('#rotateBtn');
  await waitFor(async () => (await pinState(gifPage)).transform.rotation === 90, 3000);
  const gifBoundsRotated = await pinBoundsByTitle('Animated GIF');
  assert(Math.abs(gifBoundsRotated.width - gifBoundsBefore.height) <= 1 && Math.abs(gifBoundsRotated.height - gifBoundsBefore.width) <= 1, 'rotating swaps the pin window width and height');
  const workArea = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
  const rotatedWidth = gifBoundsBefore.height;
  const rotatedHeight = gifBoundsBefore.width;
  const clampInto = (value, min, max) => Math.max(min, Math.min(Math.max(min, max), value));
  const expectedRotateX = clampInto(Math.round(gifBoundsBefore.x + gifBoundsBefore.width / 2 - rotatedWidth / 2), workArea.x + 8, Math.max(workArea.x + 8, workArea.x + workArea.width - rotatedWidth - 8));
  const expectedRotateY = clampInto(Math.round(gifBoundsBefore.y + gifBoundsBefore.height / 2 - rotatedHeight / 2), workArea.y + 8, Math.max(workArea.y + 8, workArea.y + workArea.height - rotatedHeight - 8));
  assert(Math.abs(gifBoundsRotated.x - expectedRotateX) <= 2 && Math.abs(gifBoundsRotated.y - expectedRotateY) <= 2, `rotating keeps the centre and stays inside the work area (${JSON.stringify(gifBoundsRotated)})`);
  await waitFor(async () => gifPage.evaluate(() => {
    const media = document.getElementById('pinMedia');
    return parseInt(media.style.width, 10) === window.innerHeight && parseInt(media.style.height, 10) === window.innerWidth;
  }), 3000);
  await gifPage.keyboard.press('h');
  await waitFor(async () => (await pinState(gifPage)).transform.flipH === true, 3000);
  await gifPage.keyboard.press('v');
  await waitFor(async () => (await pinState(gifPage)).transform.flipV === true, 3000);
  const gifTransform = await gifPage.evaluate(() => document.getElementById('pinMedia').style.transform);
  assert(gifTransform.includes('rotate(90deg)') && gifTransform.includes('scaleX(-1)') && gifTransform.includes('scaleY(-1)'), `GIF pin media uses the rotate and flip transform (${gifTransform})`);
  log('rotate and flip ok', gifTransform);

  // -------------------------------------------------------------------------
  // Phase 4: thumbnail, click-through, hide/show (F3), repeat region (F4)
  // -------------------------------------------------------------------------
  const gifBoundsBeforeThumb = await pinBoundsByTitle('Animated GIF');
  await revealToolbar(gifPage);
  await gifPage.click('#thumbBtn');
  await waitFor(async () => (await pinState(gifPage)).view.thumbnail === true, 3000);
  const gifBoundsThumb = await pinBoundsByTitle('Animated GIF');
  assert(Math.max(gifBoundsThumb.width, gifBoundsThumb.height) <= 144 && gifBoundsThumb.width < gifBoundsBeforeThumb.width, `thumbnail mode shrinks the pin (${JSON.stringify(gifBoundsThumb)})`);
  await gifPage.keyboard.press('t');
  await waitFor(async () => (await pinState(gifPage)).view.thumbnail === false, 3000);
  const gifBoundsRestored = await pinBoundsByTitle('Animated GIF');
  assert(Math.abs(gifBoundsRestored.width - gifBoundsBeforeThumb.width) <= 2 && Math.abs(gifBoundsRestored.height - gifBoundsBeforeThumb.height) <= 2, 'leaving thumbnail mode restores the pin size');
  log('thumbnail mode ok', { thumb: [gifBoundsThumb.width, gifBoundsThumb.height] });

  await revealToolbar(gifPage);
  await gifPage.click('#throughBtn');
  await waitFor(async () => (await pinState(gifPage)).view.clickThrough === true, 3000);
  assert(((await gifPage.locator('#pin').getAttribute('class')) || '').includes('click-through'), 'click-through mode is shown on the pin');
  await gifPage.evaluate(() => document.getElementById('throughBtn').click());
  await waitFor(async () => (await pinState(gifPage)).view.clickThrough === false, 3000);
  log('click-through mode ok');

  sendKey('F3');
  await waitFor(async () => app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows().filter((win) => win.getTitle().startsWith('Pinloom —') && !win.getTitle().includes('capture'));
    return windows.length >= 3 && windows.every((win) => !win.isVisible());
  }), 4000);
  sendKey('F3');
  await waitFor(async () => app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows().filter((win) => win.getTitle().startsWith('Pinloom —') && !win.getTitle().includes('capture'));
    return windows.length >= 3 && windows.every((win) => win.isVisible());
  }), 4000);
  log('F3 hide and show all pins ok');

  await app.evaluate(async ({ clipboard }) => { await clipboard.writeText('pinloom-repeat-marker'); });
  sendKey('F4');
  await waitFor(async () => app.evaluate(async ({ clipboard }) => {
    const items = await clipboard.read();
    return items.some((item) => Array.isArray(item.types) && item.types.includes('image/png'));
  }), 6000);
  log('F4 repeat last region ok');

  // Pin groups: group the GIF pin with the earlier image pin.
  await revealToolbar(gifPage);
  await gifPage.click('#groupBtn');
  await gifPage.waitForSelector('#groupPanel:not([hidden])', { timeout: 3000 });
  await gifPage.click('[data-group-action="new"]');
  const gifGrouped = await waitFor(async () => {
    const current = await pinState(gifPage);
    return current.groupId ? current : null;
  }, 3000);
  const groupId = gifGrouped.groupId;
  assert(/^g\d+$/.test(groupId) && gifGrouped.groupCount === 1, 'new group created for the GIF pin');
  await waitFor(async () => gifPage.evaluate(() => !document.getElementById('groupBadge').hidden), 2500);

  await revealToolbar(pinPage);
  await pinPage.click('#groupBtn');
  await pinPage.waitForSelector('#groupPanel:not([hidden])', { timeout: 3000 });
  await pinPage.waitForSelector(`[data-group-action="join"][data-group-id="${groupId}"]`, { timeout: 3000 });
  await pinPage.click(`[data-group-action="join"][data-group-id="${groupId}"]`);
  await waitFor(async () => (await pinState(pinPage)).groupId === groupId, 3000);
  await waitFor(async () => (await pinState(gifPage)).groupCount === 2, 3000);
  assert((await pinState(textPage)).groupId === null, 'ungrouped text pin stays out of the group');
  log('pin group join ok', groupId);

  // Drag the grouped image pin: both group members move, the text pin does not.
  const imageBoundsBeforeDrag = await pinBoundsByTitle('Image pin');
  const gifBoundsBeforeDrag = await pinBoundsByTitle('Animated GIF');
  const textBoundsBeforeDrag = await pinBoundsByTitle('text pin');
  const cursorStart = await app.evaluate(({ screen }) => screen.getCursorScreenPoint());
  const dragViewport = await pinPage.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  await pinPage.mouse.move(Math.round(dragViewport.width / 2), Math.round(dragViewport.height - 22));
  await pinPage.mouse.down();
  await pinPage.waitForSelector('#pin.dragging', { timeout: 2500 });
  moveCursor(cursorStart.x + 64, cursorStart.y + 36);
  await waitFor(async () => {
    const imageNow = await pinBoundsByTitle('Image pin');
    const gifNow = await pinBoundsByTitle('Animated GIF');
    return imageNow.x === imageBoundsBeforeDrag.x + 64
      && imageNow.y === imageBoundsBeforeDrag.y + 36
      && gifNow.x === gifBoundsBeforeDrag.x + 64
      && gifNow.y === gifBoundsBeforeDrag.y + 36;
  }, 3000);
  await pinPage.mouse.up();
  await waitFor(async () => !(await pinPage.locator('#pin').getAttribute('class')).includes('dragging'), 2000);
  const textBoundsAfterDrag = await pinBoundsByTitle('text pin');
  assert(textBoundsAfterDrag.x === textBoundsBeforeDrag.x && textBoundsAfterDrag.y === textBoundsBeforeDrag.y, 'ungrouped text pin does not move with the group');
  log('pin group drag ok', { dx: 64, dy: 36 });

  // Rotate and flip one grouped pin: both image pins follow, the text pin does not.
  const imageTransformBeforeGroup = (await pinState(pinPage)).transform;
  const gifTransformBeforeGroup = (await pinState(gifPage)).transform;
  await revealToolbar(pinPage);
  await pinPage.click('#rotateBtn');
  await waitFor(async () => (await pinState(pinPage)).transform.rotation === (imageTransformBeforeGroup.rotation + 90) % 360, 3000);
  await waitFor(async () => (await pinState(gifPage)).transform.rotation === (gifTransformBeforeGroup.rotation + 90) % 360, 3000);
  await pinPage.keyboard.press('h');
  await waitFor(async () => (await pinState(pinPage)).transform.flipH === !imageTransformBeforeGroup.flipH, 3000);
  await waitFor(async () => (await pinState(gifPage)).transform.flipH === !gifTransformBeforeGroup.flipH, 3000);
  const textTransformAfterGroup = (await pinState(textPage)).transform;
  assert(textTransformAfterGroup.rotation === 0 && textTransformAfterGroup.flipH === false && textTransformAfterGroup.flipV === false, 'group transforms leave ungrouped pins unchanged');
  log('pin group rotate and flip ok');

  // Close all pins in the group.
  await revealToolbar(gifPage);
  await gifPage.click('#groupBtn');
  await gifPage.waitForSelector('#groupPanel:not([hidden])', { timeout: 3000 });
  const groupImageClosed = pinPage.waitForEvent('close', { timeout: 5000 });
  const groupGifClosed = gifPage.waitForEvent('close', { timeout: 5000 });
  try {
    await gifPage.click('[data-group-action="close"]', { timeout: 2000 });
  } catch { /* the window may close before the click resolves */ }
  await Promise.all([groupImageClosed, groupGifClosed]);
  const textStillOpen = await textPage.evaluate(() => document.getElementById('pinText').textContent.includes('Pinloom text pin'));
  assert(textStillOpen, 'closing a pin group leaves ungrouped pins open');
  log('pin group close ok');

  // -------------------------------------------------------------------------
  // Restore pins after a restart (only the text pin is still open)
  // -------------------------------------------------------------------------
  await revealToolbar(textPage);
  await textPage.click('#thumbBtn');
  await waitFor(async () => (await pinState(textPage)).view.thumbnail === true, 3000);
  const textThumbBounds = await pinBoundsByTitle('text pin');
  await textPage.evaluate(() => {
    const range = document.getElementById('opacityRange');
    range.value = '50';
    range.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await waitFor(async () => Math.abs((await pinState(textPage)).opacity - 0.5) < 0.01, 3000);
  await revealToolbar(textPage);
  await textPage.click('#groupBtn');
  await textPage.waitForSelector('#groupPanel:not([hidden])', { timeout: 3000 });
  await textPage.click('[data-group-action="new"]');
  const textGrouped = await waitFor(async () => {
    const current = await pinState(textPage);
    return current.groupId ? current : null;
  }, 3000);
  await new Promise((resolve) => setTimeout(resolve, 900));

  await app.close();
  app = null;

  const relaunchArgs = [APP_PATH];
  if (process.platform === 'linux') relaunchArgs.push('--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage');
  app = await electron.launch({
    executablePath: ELECTRON_BIN,
    args: relaunchArgs,
    cwd: ROOT,
    env: {
      ...process.env,
      DISPLAY,
      HOME: process.env.PINLOOM_E2E_HOME || process.env.HOME || '/root',
      XDG_RUNTIME_DIR: process.env.PINLOOM_E2E_XDG_RUNTIME_DIR || process.env.XDG_RUNTIME_DIR || '/tmp/pinloom-runtime',
      PINLOOM_USER_DATA_DIR: USER_DATA_DIR,
      PINLOOM_DEBUG: '0'
    },
    timeout: 45000
  });
  const restoredPage = await waitFor(async () => {
    const pages = app.windows();
    for (const page of pages) {
      if (!page.url().includes('pin.html')) continue;
      try {
        const state = await page.evaluate(() => window.pinloomPin && window.pinloomPin.getState());
        if (state && state.kind) return page;
      } catch { /* page still loading */ }
    }
    return null;
  }, 12000);
  const restored = await restoredPage.evaluate(() => window.pinloomPin.getState());
  assert(restored.kind === 'text' && restored.text.includes('Pinloom text pin'), 'the text pin is restored after a restart');
  assert(Math.abs(restored.opacity - 0.5) < 0.01, `restored pin keeps its opacity (${restored.opacity})`);
  assert(restored.view && restored.view.thumbnail === true, 'restored pin keeps thumbnail mode');
  assert(restored.groupId === textGrouped.groupId && restored.groupBadge === textGrouped.groupBadge, `restored pin keeps its group (${restored.groupId})`);
  const restoredBounds = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((candidate) => candidate && candidate.getTitle().toLowerCase().includes('text pin'));
    return win ? win.getBounds() : null;
  });
  assert(restoredBounds && Math.abs(restoredBounds.width - textThumbBounds.width) <= 2 && Math.abs(restoredBounds.height - textThumbBounds.height) <= 2, `restored pin keeps its thumbnail bounds (${JSON.stringify(restoredBounds)})`);
  log('restore pins after restart ok', { group: restored.groupId, opacity: restored.opacity });

  await app.close();
  app = null;
  console.log('\nE2E SMOKE PASSED');
}

main().catch(async (error) => {
  console.error('\nE2E SMOKE FAILED:', error && error.stack ? error.stack : error);
  if (logs.length) console.error('--- recent log lines ---\n' + logs.slice(-25).join('\n'));
  if (app) {
    try { await app.close(); } catch { /* ignore */ }
  }
  process.exitCode = 1;
});
