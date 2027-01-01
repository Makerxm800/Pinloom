'use strict';

const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
  clipboard,
  ClipboardItem,
  dialog,
  globalShortcut,
  ipcMain,
  screen,
  desktopCapturer,
  session,
  shell,
  systemPreferences,
  nativeTheme
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');

const {
  APP_NAME,
  DATA_FOLDER_NAME,
  MARKER_FILE,
  getPortableBaseDir,
  isForcedPortable,
  portableAuxPaths,
  defaultInstanceLockPath,
  acquireInstanceLock,
  resolveLayout,
  ensureWritableDir,
  getLinuxAutostartPath,
  buildLinuxAutostartEntry
} = require('./paths');
const {
  SettingsStore,
  isValidHotkey,
  DEFAULT_HOTKEY,
  DEFAULT_EXTRA_HOTKEYS,
  EXTRA_HOTKEY_FIELDS,
  normalizeRegion,
  normalizeTheme,
  normalizeCaptureDelay,
  normalizeHistoryView,
  normalizeCornerShape,
  normalizeThemeStyle,
  normalizeInterfaceSize
} = require('./settings');
const { normalizeScreenshotNameTemplate, screenshotFileName } = require('./filename');
const { createTrayController } = require('./tray-controller');
const {
  readJsonIfExists,
  mergeSettingsForSwitch,
  mergePinSessions,
  snapshotFiles,
  restoreSnapshots
} = require('./portable-switch');
const { HistoryStore, mergeHistoryStores, makeHistoryId } = require('./history');
const { describeCaptureError, describeHotkeyError } = require('./capture-errors');
const { pickHotkeySuggestion } = require('./hotkey-suggestions');
const { UpdateService, RELEASES_PAGE_URL } = require('./updater');
const Color = require('../shared/color');
const Geo = require('../shared/geometry');
const PinContent = require('../shared/pin-content');
const PinGroups = require('../shared/pin-groups');
const { PinSessionStore } = require('./pin-session');
const { createRecognitionService } = require('./recognition');

const APP_ID = 'com.makerxm800.pinloom';
const ROOT_DIR = path.join(__dirname, '..', '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets', 'icons');
const RENDERER_DIR = path.join(__dirname, '..', 'renderer');
const PRELOAD_DIR = path.join(__dirname, '..', 'preload');
const IS_DEV_TOOLS = !app.isPackaged || process.env.PINLOOM_DEBUG === '1';
const HISTORY_LIMIT = 100;
const HISTORY_PLAYBACK_LIMIT = 8;
const STARTUP_FLAGS = new Set(process.argv.slice(1));
const SAVE_FORMATS = Object.freeze({
  png: { ext: 'png', label: 'PNG image', extensions: ['png'] },
  jpg: { ext: 'jpg', label: 'JPEG image', extensions: ['jpg', 'jpeg'] },
  webp: { ext: 'webp', label: 'WebP image', extensions: ['webp'] },
  gif: { ext: 'gif', label: 'GIF image', extensions: ['gif'] }
});

function normalizeSaveFormat(format) {
  const key = String(format || 'png').toLowerCase();
  if (key === 'jpeg') return 'jpg';
  return SAVE_FORMATS[key] ? key : 'png';
}

const EXTRA_HOTKEY_SPECS = {
  paste: { label: 'Paste clipboard as pin' },
  togglePins: { label: 'Hide or show all pins' },
  repeatRegion: { label: 'Repeat last region' }
};

const THUMBNAIL_MAX_SIDE = 140;
const PASTE_IMAGE_MAX_BYTES = 64 * 1024 * 1024;

const HELP_TEXT = `Pinloom — screenshot and screen-pin tool

Usage: pinloom [options]

Options:
  --screenshot               Open the capture overlay now
  --paste                    Pin the clipboard contents now
  --region x,y,w,h           Capture a screen region directly, save it as PNG
                             and copy it. Optional: --out <file> writes to that
                             file, --no-copy skips the clipboard copy
  --out <file>               Output file for --region capture
  --no-copy                  Do not copy a --region capture to the clipboard
  --history                  Open Pinloom (History is the main window)
  --settings                 Open Pinloom with the Settings popup open
  --portable                 Force portable mode for this launch
  --help                     Show this help and exit

Default hotkeys: F1 screenshot, F2 paste as pin, F3 hide/show all pins,
F4 repeat last region. Change them in Settings.
`;

function flagValue(argv, flag) {
  const list = Array.isArray(argv) ? argv : [];
  for (let index = 0; index < list.length; index += 1) {
    const item = String(list[index] || '');
    if (item === flag) {
      const next = list[index + 1];
      return typeof next === 'string' && !next.startsWith('--') ? next : null;
    }
    if (item.startsWith(`${flag}=`)) return item.slice(flag.length + 1);
  }
  return null;
}

function parseRegionArg(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split(',').map((part) => Number(part.trim()));
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return null;
  const region = normalizeRegion({ x: parts[0], y: parts[1], width: parts[2], height: parts[3] });
  if (!region || region.width < 1 || region.height < 1) return null;
  return region;
}

function writeStdout(text) {
  try {
    fs.writeSync(1, text);
  } catch {
    try { process.stdout.write(text); } catch { /* no console attached */ }
  }
}

function writeStderr(text) {
  try {
    fs.writeSync(2, text);
  } catch {
    try { process.stderr.write(text); } catch { /* no console attached */ }
  }
}

if (process.platform === 'linux') {
  // Wayland: portal-based global shortcuts and PipeWire screen capture.
  app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal,WebRTCPipeWireCapturer');
}

app.setName(APP_NAME);
app.setAppUserModelId(APP_ID);

// Keep the profile folder deterministic and let tests isolate it.
if (process.env.PINLOOM_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.PINLOOM_USER_DATA_DIR));
} else {
  app.setPath('userData', path.join(app.getPath('appData'), APP_NAME));
}

function defaultPicturesSaveDir() {
  try {
    return path.join(app.getPath('pictures'), APP_NAME);
  } catch {
    return path.join(app.getPath('home'), 'Pictures', APP_NAME);
  }
}

function fileExists(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function buildStorageContext() {
  const profileDataDir = app.getPath('userData');
  const baseDir = getPortableBaseDir({
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    appPath: app.getAppPath(),
    env: process.env,
    platform: process.platform
  });
  const markerPath = path.join(baseDir, MARKER_FILE);
  const defaultSaveDir = defaultPicturesSaveDir();
  const portableForced = isForcedPortable(process.env, process.argv);
  const markerExists = fileExists(markerPath);

  const profileLayout = resolveLayout({
    userDataDir: profileDataDir,
    baseDir,
    defaultSaveDir,
    portableForced: false,
    markerExists: false
  });
  const requestedLayout = resolveLayout({
    userDataDir: profileDataDir,
    baseDir,
    defaultSaveDir,
    portableForced,
    markerExists
  });

  let layout = requestedLayout;
  let portableFallback = null;
  if (requestedLayout.mode === 'portable') {
    try {
      ensureWritableDir(requestedLayout.dataDir);
      // In portable mode all app data stays in Pinloom-data beside
      // the app. Redirect every Chromium auxiliary folder too, not
      // only userData, so session data, logs and crash dumps cannot
      // drift into the user profile. This runs before the
      // single-instance lock, so the lock also lives in Pinloom-data.
      const auxPaths = portableAuxPaths(requestedLayout.dataDir);
      for (const [name, dir] of Object.entries(auxPaths)) {
        fs.mkdirSync(dir, { recursive: true });
        app.setPath(name, dir);
      }
    } catch (error) {
      portableFallback = error;
      layout = profileLayout;
      app.setPath('userData', profileDataDir);
    }
  }

  return {
    layout,
    profileLayout,
    requestedLayout,
    baseDir,
    markerPath,
    markerExists,
    defaultSaveDir,
    portableForced,
    fallback: portableFallback
  };
}

function layoutForHistory(layout) {
  return {
    indexPath: layout.historyIndex,
    imagesDir: layout.historyImagesDir,
    thumbsDir: layout.historyThumbsDir,
    limit: HISTORY_LIMIT
  };
}

function centeredOnCursor(width, height) {
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  return {
    x: Math.round(area.x + Math.max(0, (area.width - width) / 2)),
    y: Math.round(area.y + Math.max(0, (area.height - height) / 2)),
    width,
    height
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runSafely(fn) {
  Promise.resolve()
    .then(fn)
    .catch((error) => console.error('[Pinloom] Unexpected error:', error));
}

function toBuffer(pngBase64) {
  if (typeof pngBase64 !== 'string' || !pngBase64) return Buffer.alloc(0);
  return Buffer.from(pngBase64, 'base64');
}

// Electron 45 uses the async clipboard API: clipboard.read()/write() with
// ClipboardItem payloads. These helpers keep image and text handling simple.
async function writeClipboardPng(png) {
  const blob = new Blob([png], { type: 'image/png' });
  await clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

async function clipboardItemBuffer(item, type) {
  try {
    const payload = await item.getType(type);
    let buffer = null;
    if (payload && typeof payload.arrayBuffer === 'function') {
      buffer = Buffer.from(await payload.arrayBuffer());
    } else if (payload instanceof Uint8Array) {
      buffer = Buffer.from(payload);
    } else if (payload && payload.type === 'Buffer' && Array.isArray(payload.data)) {
      buffer = Buffer.from(payload.data);
    } else if (typeof payload === 'string') {
      buffer = Buffer.from(payload.replace(/^data:[^,]+,/, ''), 'base64');
    }
    return buffer && buffer.length ? buffer : null;
  } catch {
    return null;
  }
}

async function clipboardItemText(item, type) {
  try {
    const payload = await item.getType(type);
    if (payload && typeof payload.text === 'function') return await payload.text();
    if (typeof payload === 'string') return payload;
  } catch { /* type not readable */ }
  return '';
}

/**
 * Read all supported clipboard payloads in one pass: raw GIF bytes, a static
 * image, HTML rich text and plain text. OS clipboards differ in which image
 * types they expose, so any image payload with GIF bytes counts as a GIF.
 */
async function readClipboardPayload() {
  const payload = { gif: null, image: null, html: '', text: '' };
  let items = [];
  try {
    items = await clipboard.read();
  } catch (error) {
    console.warn('[Pinloom] Could not read the clipboard:', error.message);
  }
  for (const item of items || []) {
    const types = item && Array.isArray(item.types) ? item.types : [];
    if (!types.length) continue;
    const gifType = types.find((entry) => entry === 'image/gif');
    if (gifType && !payload.gif) {
      const buffer = await clipboardItemBuffer(item, gifType);
      if (buffer && PinContent.parseGifInfo(buffer)) payload.gif = buffer;
    }
    if (!payload.gif) {
      const imageType = types.find((entry) => entry === 'image/png')
        || types.find((entry) => typeof entry === 'string' && entry.startsWith('image/'));
      if (imageType) {
        const buffer = await clipboardItemBuffer(item, imageType);
        if (buffer && PinContent.parseGifInfo(buffer)) {
          payload.gif = buffer;
        } else if (buffer && !payload.image) {
          const image = nativeImage.createFromBuffer(buffer);
          if (image && !image.isEmpty()) payload.image = image;
        }
      }
    }
    if (!payload.html && types.includes('text/html')) payload.html = await clipboardItemText(item, 'text/html');
    if (!payload.text && types.includes('text/plain')) payload.text = await clipboardItemText(item, 'text/plain');
  }
  if (!payload.text) {
    try {
      const value = await clipboard.readText();
      if (typeof value === 'string') payload.text = value;
    } catch { /* no plain text */ }
  }
  return payload;
}

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  writeStdout(HELP_TEXT);
  app.exit(0);
} else {
  // Resolve storage BEFORE the single-instance lock: in portable
  // mode userData (and therefore Electron's lock) must already point
  // at Pinloom-data, or the lock would touch the user profile.
  const storage = buildStorageContext();
  const gotSingleInstanceLock = app.requestSingleInstanceLock();
  if (!gotSingleInstanceLock) {
    // Same storage mode already running: Electron forwards our argv
    // to it via 'second-instance' and we exit.
    app.quit();
  } else {
    // Electron's lock is per userData folder, so a portable copy and
    // an installed copy could still run together and fight over the
    // global hotkeys. Guard that with a temp-folder lock (never in
    // the profile). Same-mode relaunches never reach here.
    let instanceLock = null;
    try {
      let userName = '';
      try { userName = os.userInfo().username; } catch { /* temp lock still works */ }
      instanceLock = acquireInstanceLock({
        lockPath: defaultInstanceLockPath({ env: process.env, tmpDir: os.tmpdir(), userName }),
        mode: storage.layout.mode
      });
    } catch (error) {
      console.warn('[Pinloom] Could not create the single-instance guard:', error.message);
    }
    if (instanceLock && !instanceLock.acquired) {
      const otherMode = instanceLock.owner && instanceLock.owner.mode === 'portable'
        ? 'portable mode (Pinloom-data beside the app)'
        : 'profile storage';
      const message = `Pinloom is already running with ${otherMode}. Close that copy first, then start this one. Two copies cannot share the screenshot hotkeys.`;
      writeStderr(`${message}\n`);
      if (!process.argv.includes('--region')) {
        try {
          dialog.showErrorBox('Pinloom is already running', message);
        } catch { /* no display yet */ }
      }
      app.exit(0);
    } else {
      if (instanceLock) {
        app.on('will-quit', () => instanceLock.release());
        process.on('exit', () => instanceLock.release());
      }
      main(storage);
    }
  }
}

function main(storage) {
  // Stable Windows identity: without an AppUserModelID the tray icon in
  // the ^ overflow area can lose its identity and glitch/disappear.
  if (process.platform === 'win32') {
    try { app.setAppUserModelId(APP_ID); } catch { /* older Windows */ }
  }

  // Tray lifecycle is owned by the controller: created once, updated in
  // place, off stays off, failures latch instead of retry-looping.
  const trayController = createTrayController({
    createTray: createTrayIcon,
    onError: (error) => console.error('[Pinloom] Tray icon could not be created:', error.message)
  });
  // ONE main window: History is the main UI and Settings is a popup
  // over it (gear button) — never a tab or a separate app window.
  // Capture overlays and pins stay separate.
  let mainWindow = null;
  let settingsPopupOpen = false;
  let mainWindowReady = false;
  let settingsStore = null;
  let historyStore = null;
  let historyReady = false;
  let updateService = null;
  let isQuitting = false;

  let hotkeyAccel = null;
  let hotkeyError = null;
  let lastRegisterError = null;
  const extraHotkeys = {
    paste: { accelerator: null, error: null },
    togglePins: { accelerator: null, error: null },
    repeatRegion: { accelerator: null, error: null }
  };
  const runningCli = process.argv.includes('--region') || STARTUP_FLAGS.has('--region');

  let captureSession = null;
  let captureStarting = false;
  let captureCounter = 0;
  let sessionCounter = 0;

  const pins = new Map();
  const pinByWebContentsId = new Map();
  let pinCounter = 0;
  let pinCascade = 0;
  let pinGroupCounter = 0;
  let pinsHidden = false;
  let pinSession = null;
  let pinPersistTimer = null;
  let recognition = null;

  // ---------------------------------------------------------------------------
  // Settings and UI info
  // ---------------------------------------------------------------------------

  const hotkeySuggestionCache = new Map();

  function probeAcceleratorFree(accelerator) {
    if (anyAcceleratorOwner(accelerator)) return false;
    if (globalShortcut.isRegistered(accelerator)) return false;
    try {
      // Register-then-release is the only reliable way to know another
      // app does not already own the shortcut.
      const ok = globalShortcut.register(accelerator, () => {});
      if (ok) globalShortcut.unregister(accelerator);
      return ok;
    } catch {
      return false;
    }
  }

  function hotkeySuggestion(action, wanted) {
    const cacheKey = `${action}:${wanted || ''}`;
    if (hotkeySuggestionCache.has(cacheKey)) return hotkeySuggestionCache.get(cacheKey);
    const owned = [hotkeyAccel, ...Object.values(extraHotkeys).map((state) => state.accelerator)];
    const suggestion = pickHotkeySuggestion(action, {
      exclude: [wanted, ...owned],
      isFree: probeAcceleratorFree
    });
    hotkeySuggestionCache.set(cacheKey, suggestion);
    return suggestion;
  }

  function resolvedTheme() {
    const preference = settingsStore ? normalizeTheme(settingsStore.get().theme) : 'device';
    if (preference === 'light' || preference === 'dark') return preference;
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  }

  // Outside frame/titlebar color per resolved mode + style. Mirrors the
  // --frame-color values in app.css so frame and surface match.
  const FRAME_COLORS = {
    pinloom: { dark: '#0d1120', light: '#eef1f8' },
    ocean: { dark: '#081820', light: '#e8f4f8' },
    meadow: { dark: '#0c1a12', light: '#edf6ee' },
    sunset: { dark: '#1d1210', light: '#fbf0e8' },
    crimson: { dark: '#1c0d12', light: '#fbeef0' },
    rose: { dark: '#1d1019', light: '#fbeef5' },
    graphite: { dark: '#141518', light: '#f0f0f2' }
  };

  function themeStyle() {
    return settingsStore ? normalizeThemeStyle(settingsStore.get().themeStyle) : 'pinloom';
  }

  function interfaceSize() {
    return settingsStore ? normalizeInterfaceSize(settingsStore.get().interfaceSize) : 'normal';
  }

  function cornerShape() {
    return settingsStore ? normalizeCornerShape(settingsStore.get().cornerShape) : 'rounded';
  }

  function frameColor() {
    const resolved = resolvedTheme();
    return FRAME_COLORS[themeStyle()][resolved];
  }

  function applyThemePreference() {
    const preference = settingsStore ? normalizeTheme(settingsStore.get().theme) : 'device';
    // nativeTheme drives the native caption/frame dark-light on
    // Windows (DWM immersive dark) and macOS appearance; Device maps
    // to system so it follows the OS live.
    nativeTheme.themeSource = preference === 'device' ? 'system' : preference;
    const resolved = resolvedTheme();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(frameColor());
      if (process.platform === 'win32' && typeof mainWindow.setTitleBarOverlay === 'function') {
        try {
          mainWindow.setTitleBarOverlay({
            color: frameColor(),
            symbolColor: resolved === 'light' ? '#17203a' : '#f2f5fb',
            height: 40
          });
        } catch { /* overlay unsupported on this build */ }
      }
    }
    return resolved;
  }

  function getUiInfo() {
    const settings = settingsStore ? settingsStore.get() : { hotkey: DEFAULT_HOTKEY, saveFolder: '', startOnLogin: false };
    const portableEnabled = storage.layout.mode === 'portable';
    const effectiveSaveFolder = settings.saveFolder || storage.layout.defaultSaveDir;
    const hotkeyMap = {
      capture: {
        label: 'Take a screenshot',
        accelerator: hotkeyAccel,
        wanted: settings.hotkey,
        registered: Boolean(hotkeyAccel),
        removable: false,
        error: hotkeyError,
        suggestion: hotkeyError ? hotkeySuggestion('capture', settings.hotkey) : null
      }
    };
    for (const action of Object.keys(EXTRA_HOTKEY_SPECS)) {
      const state = extraHotkeys[action];
      const wanted = settings[EXTRA_HOTKEY_FIELDS[action]];
      hotkeyMap[action] = {
        label: EXTRA_HOTKEY_SPECS[action].label,
        accelerator: state.accelerator,
        wanted: wanted || '',
        registered: Boolean(state.accelerator),
        removable: true,
        error: state.error,
        suggestion: state.error ? hotkeySuggestion(action, wanted || '') : null
      };
    }
    return {
      version: app.getVersion(),
      theme: {
        preference: normalizeTheme(settings.theme),
        style: normalizeThemeStyle(settings.themeStyle),
        resolved: resolvedTheme()
      },
      platform: process.platform,
      settings,
      effectiveSaveFolder,
      dataDir: storage.layout.dataDir,
      canStartOnLogin: app.isPackaged,
      hotkey: {
        registered: Boolean(hotkeyAccel),
        accelerator: hotkeyAccel,
        error: hotkeyError
      },
      hotkeys: hotkeyMap,
      pins: {
        count: pins.size,
        hidden: pinsHidden,
        anyClickThrough: anyPinClickThrough()
      },
      tray: {
        enabled: settings.showTrayIcon !== false,
        active: Boolean(trayController.tray),
        failed: trayController.failed
      },
      portable: {
        // enabled = portable storage is actually active right now.
        // requestedEnabled = portable was asked for (marker/forced)
        // even when the folder was not writable and we fell back.
        enabled: portableEnabled,
        requestedEnabled: storage.requestedLayout.mode === 'portable',
        forced: Boolean(storage.portableForced),
        forcedUnavailable: Boolean(storage.portableForced && storage.fallback),
        markerExists: Boolean(storage.markerExists),
        activeMode: storage.layout.mode,
        activeDataDir: storage.layout.dataDir,
        profileDataDir: storage.profileLayout.dataDir,
        markerPath: storage.markerPath,
        baseDir: storage.baseDir,
        dataDir: storage.layout.dataDir,
        portableDataDir: path.join(storage.baseDir, DATA_FOLDER_NAME),
        fallbackError: storage.fallback ? storage.fallback.message : null
      }
    };
  }

  function hotkeyErrorSummary() {
    const messages = [];
    if (hotkeyError) messages.push(`Screenshot: ${hotkeyError}`);
    for (const action of Object.keys(EXTRA_HOTKEY_SPECS)) {
      const state = extraHotkeys[action];
      if (state.error) messages.push(`${EXTRA_HOTKEY_SPECS[action].label}: ${state.error}`);
    }
    return messages.join(' ');
  }

  function broadcastInfo() {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('ui:info', getUiInfo());
    }
  }

  function broadcastHistoryChanged() {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('history:changed');
    }
  }

  function afterSettingsChanged({ historyChanged = false } = {}) {
    hotkeySuggestionCache.clear();
    // Safe to call on every change: the controller no-ops while the
    // icon exists, and never recreates it while the toggle is off.
    syncTrayIcon();
    updateTrayMenu();
    broadcastInfo();
    if (historyChanged) broadcastHistoryChanged();
  }

  // ---------------------------------------------------------------------------
  // Tray and start on login
  // ---------------------------------------------------------------------------

  function trayIconPath() {
    // assets/ ships inside the asar (electron-builder files), and
    // nativeImage reads through the asar path in packaged builds.
    return path.join(ASSETS_DIR, process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png');
  }

  function createTrayIcon() {
    const iconPath = trayIconPath();
    const icon = nativeImage.createFromPath(iconPath);
    if (icon.isEmpty()) {
      throw new Error(`Tray icon is missing: ${iconPath}`);
    }
    if (process.platform === 'darwin') icon.setTemplateImage(true);
    const created = new Tray(icon);
    created.setToolTip(`${APP_NAME} — screenshot and screen-pin tool`);
    created.on('double-click', () => runSafely(showGalleryWindow));
    if (process.platform === 'win32') {
      created.on('click', () => runSafely(showGalleryWindow));
    }
    return created;
  }

  function syncTrayIcon() {
    const enabled = !settingsStore || settingsStore.get().showTrayIcon !== false;
    const result = trayController.sync(enabled);
    if (result.created) updateTrayMenu();
    return result;
  }

  function updateTrayMenu() {
    const tray = trayController.tray;
    if (!tray) return;
    const current = settingsStore.get();
    const takeScreenshot = () => runSafely(startCapture);
    const pasteAccel = extraHotkeys.paste.accelerator;
    const toggleAccel = extraHotkeys.togglePins.accelerator;
    const repeatAccel = extraHotkeys.repeatRegion.accelerator;
    const template = [
      { label: `Take screenshot (${current.hotkey})`, click: takeScreenshot },
      { label: pasteAccel ? `Paste clipboard as pin (${pasteAccel})` : 'Paste clipboard as pin', click: () => runSafely(pasteClipboard) },
      { label: repeatAccel ? `Repeat last region (${repeatAccel})` : 'Repeat last region', click: () => runSafely(repeatLastRegion) },
      { type: 'separator' },
      {
        label: pinsHidden ? `Show all pins${toggleAccel ? ` (${toggleAccel})` : ''}` : `Hide all pins${toggleAccel ? ` (${toggleAccel})` : ''}`,
        enabled: pins.size > 0 || pinsHidden,
        click: () => runSafely(() => togglePinsHidden())
      },
      {
        label: 'Stop click-through pins',
        enabled: anyPinClickThrough(),
        click: () => runSafely(stopClickThroughPins)
      },
      {
        label: 'Close all pins',
        enabled: pins.size > 0,
        click: () => runSafely(closeAllPins)
      },
      { type: 'separator' },
      { label: 'Pin an image…', click: () => runSafely(pinImageFromFileDialog) },
      { label: 'History', click: () => runSafely(showGalleryWindow) },
      { label: 'Settings', click: () => runSafely(showSettingsWindow) },
      { type: 'separator' },
      {
        label: 'Start on login',
        type: 'checkbox',
        checked: current.startOnLogin,
        enabled: app.isPackaged,
        click: (item) => runSafely(async () => {
          const result = await setStartOnLogin(item.checked, { fromTray: true });
          if (!result.ok) {
            updateTrayMenu();
            await showMessageBox({
              type: 'warning',
              title: 'Start on login',
              message: 'Could not change the start on login setting.',
              detail: result.error
            });
          }
        })
      },
      { type: 'separator' },
      { label: 'Quit Pinloom', click: quitApp }
    ];
    tray.setContextMenu(Menu.buildFromTemplate(template));
  }

  function quitApp() {
    isQuitting = true;
    app.quit();
  }

  async function applyStartOnLogin(enabled) {
    if (!app.isPackaged) {
      return { ok: false, error: 'Start on login is available in packaged builds (installed or portable), not in development.' };
    }
    try {
      if (process.platform === 'linux') {
        const autostartPath = getLinuxAutostartPath({ env: process.env, homeDir: app.getPath('home') });
        if (enabled) {
          fs.mkdirSync(path.dirname(autostartPath), { recursive: true });
          const execPath = process.env.APPIMAGE || process.execPath;
          fs.writeFileSync(autostartPath, buildLinuxAutostartEntry({ execPath }), 'utf8');
        } else {
          fs.rmSync(autostartPath, { force: true });
        }
      } else if (process.platform === 'win32') {
        const execPath = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
        app.setLoginItemSettings({ openAtLogin: enabled, path: execPath });
        const state = app.getLoginItemSettings({ path: execPath });
        if (Boolean(state.openAtLogin) !== Boolean(enabled)) {
          return { ok: false, error: 'Windows did not accept the startup setting.' };
        }
      } else if (process.platform === 'darwin') {
        app.setLoginItemSettings({ openAtLogin: enabled });
        const state = app.getLoginItemSettings();
        if (Boolean(state.openAtLogin) !== Boolean(enabled)) {
          return { ok: false, error: 'macOS did not accept the login item setting.' };
        }
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: `Could not update start on login: ${error.message}` };
    }
  }

  async function setStartOnLogin(enabled, { fromTray = false } = {}) {
    const result = await applyStartOnLogin(enabled);
    if (!result.ok) return result;
    try {
      settingsStore.save({ startOnLogin: Boolean(enabled) });
    } catch (error) {
      // Try to undo the OS change if the setting could not be saved.
      await applyStartOnLogin(!enabled);
      return { ok: false, error: `Could not save the setting: ${error.message}` };
    }
    if (!fromTray) afterSettingsChanged();
    else {
      updateTrayMenu();
      broadcastInfo();
    }
    return { ok: true, info: getUiInfo() };
  }

  // ---------------------------------------------------------------------------
  // Hotkey
  // ---------------------------------------------------------------------------

  function registerHotkey(accelerator, { initial = false } = {}) {
    if (hotkeyAccel === accelerator && globalShortcut.isRegistered(accelerator)) {
      hotkeyAccel = accelerator;
      hotkeyError = null;
      lastRegisterError = null;
      return true;
    }
    try {
      const registered = globalShortcut.register(accelerator, () => runSafely(startCapture));
      if (!registered) {
        const message = describeHotkeyError(accelerator, process.platform);
        lastRegisterError = message;
        // Do not mark the hotkey as broken if an older registration is still active.
        if (initial || !hotkeyAccel) hotkeyError = initial ? `The screenshot hotkey is not active. ${message}` : message;
        return false;
      }
      if (hotkeyAccel && hotkeyAccel !== accelerator) globalShortcut.unregister(hotkeyAccel);
      hotkeyAccel = accelerator;
      hotkeyError = null;
      lastRegisterError = null;
      return true;
    } catch (error) {
      lastRegisterError = `Could not register ${accelerator}: ${error.message}`;
      if (initial || !hotkeyAccel) hotkeyError = lastRegisterError;
      return false;
    }
  }

  function anyAcceleratorOwner(accelerator, ignoreAction = null) {
    if (hotkeyAccel === accelerator) return 'capture';
    for (const action of Object.keys(extraHotkeys)) {
      if (action !== ignoreAction && extraHotkeys[action].accelerator === accelerator) return action;
    }
    return null;
  }

  function registerExtraHotkey(action, value) {
    const spec = EXTRA_HOTKEY_SPECS[action];
    if (!spec) return false;
    const state = extraHotkeys[action];
    const wanted = value === '' || value === null || value === undefined ? '' : String(value).trim();
    if (wanted && !isValidHotkey(wanted)) {
      state.error = 'That hotkey is not valid.';
      return false;
    }
    if (state.accelerator === wanted && (!wanted || globalShortcut.isRegistered(wanted))) {
      state.error = null;
      return true;
    }
    const previous = state.accelerator;
    if (wanted) {
      const owner = anyAcceleratorOwner(wanted, action);
      if (owner) {
        state.error = `${wanted} is already used by "${owner === 'capture' ? 'Take a screenshot' : EXTRA_HOTKEY_SPECS[owner].label}".`;
        return false;
      }
      try {
        const registered = globalShortcut.register(wanted, extraHotkeyRunner(action));
        if (!registered) {
          state.error = describeHotkeyError(wanted, process.platform);
          return false;
        }
      } catch (error) {
        state.error = `Could not register ${wanted}: ${error.message}`;
        return false;
      }
    }
    if (previous && previous !== wanted) {
      try { globalShortcut.unregister(previous); } catch { /* ignore */ }
    }
    state.accelerator = wanted || null;
    state.error = null;
    return true;
  }

  function extraHotkeyRunner(action) {
    if (action === 'paste') return () => runSafely(pasteClipboard);
    if (action === 'togglePins') return () => runSafely(() => togglePinsHidden());
    return () => runSafely(repeatLastRegion);
  }

  function releaseExtraHotkey(action) {
    const state = extraHotkeys[action];
    if (state && state.accelerator) {
      try { globalShortcut.unregister(state.accelerator); } catch { /* ignore */ }
      state.accelerator = null;
    }
  }

  function applySavedExtraHotkeys() {
    const settings = settingsStore.get();
    for (const action of Object.keys(EXTRA_HOTKEY_SPECS)) {
      extraHotkeys[action].error = null;
      const wanted = settings[EXTRA_HOTKEY_FIELDS[action]];
      if (!registerExtraHotkey(action, wanted) && extraHotkeys[action].error) {
        console.warn(`[Pinloom] ${SPEC_LABEL(action)} hotkey: ${extraHotkeys[action].error}`);
      }
    }
  }

  function SPEC_LABEL(action) {
    return EXTRA_HOTKEY_SPECS[action] ? EXTRA_HOTKEY_SPECS[action].label : action;
  }

  async function changeExtraHotkey(action, hotkey) {
    if (!EXTRA_HOTKEY_SPECS[action]) return { ok: false, error: 'Unknown shortcut.', info: getUiInfo() };
    const wanted = hotkey === '' || hotkey === null || hotkey === undefined ? '' : String(hotkey).trim();
    if (wanted && !isValidHotkey(wanted)) return { ok: false, error: 'That hotkey is not valid.', info: getUiInfo() };
    const field = EXTRA_HOTKEY_FIELDS[action];
    const previous = settingsStore.get()[field] || '';
    const previousActive = extraHotkeys[action].accelerator;
    if ((previous || '') === wanted && (extraHotkeys[action].accelerator || '') === wanted) {
      return { ok: true, info: getUiInfo() };
    }
    if (!registerExtraHotkey(action, wanted)) {
      const message = extraHotkeys[action].error || 'Could not register that hotkey.';
      // Restore the previous shortcut if a new one could not be registered.
      if (previousActive && extraHotkeys[action].accelerator !== previousActive) registerExtraHotkey(action, previousActive);
      broadcastInfo();
      updateTrayMenu();
      return { ok: false, error: message, info: getUiInfo() };
    }
    try {
      settingsStore.save({ [field]: wanted });
    } catch (error) {
      releaseExtraHotkey(action);
      if (previous) registerExtraHotkey(action, previous);
      return { ok: false, error: `Could not save the hotkey: ${error.message}`, info: getUiInfo() };
    }
    afterSettingsChanged();
    return { ok: true, info: getUiInfo() };
  }

  async function changeHotkey(hotkey) {
    if (!isValidHotkey(hotkey)) return { ok: false, error: 'That hotkey is not valid.' };
    const wanted = hotkey.trim();
    const previous = settingsStore.get().hotkey;
    const wasRegistered = hotkeyAccel;
    if (wanted === previous && hotkeyAccel === wanted && globalShortcut.isRegistered(wanted)) {
      return { ok: true, info: getUiInfo() };
    }
    // Release any extra shortcut that holds the wanted key, then restore it on failure.
    const conflictActions = Object.keys(EXTRA_HOTKEY_SPECS).filter((action) => extraHotkeys[action].accelerator === wanted);
    const conflictAccels = {};
    for (const action of conflictActions) {
      conflictAccels[action] = extraHotkeys[action].accelerator;
      releaseExtraHotkey(action);
    }
    if (!registerHotkey(wanted)) {
      for (const action of conflictActions) {
        extraHotkeys[action].accelerator = conflictAccels[action];
        registerExtraHotkey(action, conflictAccels[action]);
      }
      updateTrayMenu();
      return { ok: false, error: lastRegisterError || hotkeyError || 'Could not register that hotkey.', info: getUiInfo() };
    }
    try {
      settingsStore.save({ hotkey: wanted });
    } catch (error) {
      if (hotkeyAccel === wanted) {
        globalShortcut.unregister(wanted);
        hotkeyAccel = null;
      }
      if (wasRegistered) registerHotkey(wasRegistered);
      else if (previous) registerHotkey(previous);
      for (const action of conflictActions) {
        extraHotkeys[action].accelerator = conflictAccels[action];
        registerExtraHotkey(action, conflictAccels[action]);
      }
      return { ok: false, error: `Could not save the hotkey: ${error.message}`, info: getUiInfo() };
    }
    applySavedExtraHotkeys();
    afterSettingsChanged();
    return { ok: true, info: getUiInfo() };
  }

  // ---------------------------------------------------------------------------
  // History
  // ---------------------------------------------------------------------------

  function readHistoryFile(id, kind) {
    if (!historyStore) throw new Error('History is not available.');
    const file = kind === 'thumb' ? historyStore.thumbPath(id) : historyStore.imagePath(id);
    return fs.readFileSync(file);
  }

  function historyListPayload() {
    return {
      entries: historyStore.list().map((entry) => {
        let thumbDataUrl = '';
        try {
          const buffer = readHistoryFile(entry.id, 'thumb');
          thumbDataUrl = `data:image/jpeg;base64,${buffer.toString('base64')}`;
        } catch {
          try {
            const buffer = readHistoryFile(entry.id, 'image');
            thumbDataUrl = `data:image/png;base64,${buffer.toString('base64')}`;
          } catch { /* the gallery shows a placeholder */ }
        }
        return { ...entry, thumbDataUrl };
      })
    };
  }

  function addHistoryEntry(image, png) {
    if (!historyReady || !historyStore) throw new Error('History is not available.');
    const size = image.getSize();
    let thumbJpeg = Buffer.alloc(0);
    try {
      const thumbWidth = Math.max(1, Math.min(420, size.width || 420));
      thumbJpeg = image.resize({ width: thumbWidth, quality: 'good' }).toJPEG(82);
    } catch (error) {
      console.warn('[Pinloom] Could not create a thumbnail:', error.message);
    }
    let id = makeHistoryId(new Date(), () => crypto.randomBytes(4).toString('hex'));
    for (let attempt = 0; attempt < 3 && historyStore.has(id); attempt += 1) {
      id = makeHistoryId(new Date(), () => crypto.randomBytes(4).toString('hex'));
    }
    const entry = historyStore.add({
      id,
      png,
      thumbJpeg,
      width: size.width,
      height: size.height
    });
    broadcastHistoryChanged();
    return entry;
  }

  async function saveImageWithDialog(bytes, { parent = null, suggestedName = null, format = 'png' } = {}) {
    const formatKey = normalizeSaveFormat(format);
    const spec = SAVE_FORMATS[formatKey];
    const current = settingsStore.get();
    const directory = current.saveFolder || storage.layout.defaultSaveDir;
    try {
      fs.mkdirSync(directory, { recursive: true });
    } catch (error) {
      throw new Error(`The save folder is not available: ${error.message}`);
    }
    const titleFormat = formatKey === 'jpg' ? 'JPEG' : formatKey.toUpperCase();
    const options = {
      title: `Save screenshot as ${titleFormat}`,
      defaultPath: path.join(directory, suggestedName || screenshotFileName(current.screenshotNameTemplate, spec.ext)),
      filters: [{ name: spec.label, extensions: spec.extensions }]
    };
    const result = parent && !parent.isDestroyed()
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return null;
    let target = result.filePath;
    // The chosen format wins if the user types a different image extension.
    const extensionPattern = new RegExp(`\\.(${spec.extensions.join('|')})$`, 'i');
    if (!extensionPattern.test(target)) {
      const knownImageExtension = /\.(png|jpe?g|webp|gif)$/i;
      target = knownImageExtension.test(target)
        ? target.replace(knownImageExtension, `.${spec.ext}`)
        : `${target}.${spec.ext}`;
    }
    fs.writeFileSync(target, bytes);
    return target;
  }

  // ---------------------------------------------------------------------------
  // Windows
  // ---------------------------------------------------------------------------

  function configureApplicationMenu() {
    if (process.platform === 'darwin') {
      // Edit menu roles keep Cmd+C, Cmd+V and Cmd+A working in text fields.
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'editMenu' },
        { role: 'windowMenu' }
      ]));
    } else {
      Menu.setApplicationMenu(null);
    }
  }

  function mainWindowTitle() {
    return 'Pinloom — History';
  }

  function createMainWindow(view) {
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const width = Math.min(1040, Math.max(680, area.width - 24));
    const height = Math.min(720, Math.max(520, area.height - 24));
    const win = new BrowserWindow({
      ...centeredOnCursor(width, height),
      minWidth: Math.min(760, width),
      minHeight: Math.min(560, height),
      title: mainWindowTitle(),
      show: false,
      // Frame follows theme: Windows gets a themed titlebar overlay
      // (caption/border/symbols), macOS inset traffic lights over the
      // themed surface, Linux keeps the native frame + nativeTheme.
      ...(process.platform === 'win32'
        ? {
            titleBarStyle: 'hidden',
            titleBarOverlay: {
              color: frameColor(),
              symbolColor: resolvedTheme() === 'light' ? '#17203a' : '#f2f5fb',
              height: 40
            }
          }
        : process.platform === 'darwin'
          ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 13 } }
          : {}),
      backgroundColor: frameColor(),
      autoHideMenuBar: true,
      icon: path.join(ASSETS_DIR, 'icon.png'),
      webPreferences: {
        preload: path.join(PRELOAD_DIR, 'ui.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: IS_DEV_TOOLS,
        spellcheck: false
      }
    });
    // Closing hides to the tray only while a tray icon actually
    // exists. With the tray toggle off (or creation failed) closing
    // quits like a normal app — Pinloom must never run invisible
    // with no way back in.
    win.on('close', (event) => {
      if (isQuitting) return;
      if (trayController.tray) {
        event.preventDefault();
        win.hide();
      } else {
        quitApp();
      }
    });
    win.on('closed', () => {
      if (mainWindow === win) {
        mainWindow = null;
        mainWindowReady = false;
      }
    });
    win.webContents.once('did-finish-load', () => {
      mainWindowReady = true;
      if (mainWindow === win && !win.isDestroyed()) {
        win.webContents.send('ui:show-view', settingsPopupOpen ? 'settings' : 'history');
        win.webContents.send('ui:info', getUiInfo());
        win.webContents.send('history:changed');
      }
    });
    win.loadFile(path.join(RENDERER_DIR, 'app.html'), { query: { view } }).catch((error) => {
      console.error('[Pinloom] Could not load app.html:', error);
    });
    return win;
  }

  /**
   * The single entry point for History and Settings. Opens or focuses
   * the one main window; 'settings' also opens the settings popup over
   * History. Never spawns a second window.
   */
  function showMainWindow(view = 'history') {
    if (captureSession || captureStarting) return;
    settingsPopupOpen = view === 'settings';
    if (!mainWindow || mainWindow.isDestroyed()) {
      mainWindow = createMainWindow(settingsPopupOpen ? 'settings' : 'history');
      mainWindow.once('ready-to-show', () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.show();
        mainWindow.focus();
      });
      return;
    }
    mainWindow.setTitle(mainWindowTitle());
    try {
      const bounds = mainWindow.getBounds();
      const display = screen.getDisplayMatching(bounds);
      const area = display.workArea;
      const width = Math.min(bounds.width, area.width);
      const height = Math.min(bounds.height, area.height);
      const x = Math.min(Math.max(bounds.x, area.x), area.x + area.width - width);
      const y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - height);
      if (x !== bounds.x || y !== bounds.y || width !== bounds.width || height !== bounds.height) {
        mainWindow.setBounds({ x, y, width, height });
      }
    } catch { /* keep current bounds */ }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (mainWindowReady) {
      mainWindow.webContents.send('ui:show-view', settingsPopupOpen ? 'settings' : 'history');
      mainWindow.webContents.send('ui:info', getUiInfo());
      if (!settingsPopupOpen) mainWindow.webContents.send('history:changed');
    }
  }

  function showGalleryWindow() {
    showMainWindow('history');
  }

  function showSettingsWindow() {
    showMainWindow('settings');
  }

  function hideUtilityWindows() {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) mainWindow.hide();
  }

  // ---------------------------------------------------------------------------
  // Screen capture overlays
  // ---------------------------------------------------------------------------

  function getScreenPermissionStatus() {
    if (process.platform !== 'darwin') return 'granted';
    try {
      return systemPreferences.getMediaAccessStatus('screen');
    } catch {
      return 'unknown';
    }
  }

  function captureFailureInfo(code) {
    return describeCaptureError(code, { platform: process.platform, env: process.env });
  }

  async function showMessageBox(options) {
    try {
      return await dialog.showMessageBox({ noLink: true, ...options });
    } catch (error) {
      console.error('[Pinloom] Message box failed:', error);
      return { response: 0 };
    }
  }

  async function showCaptureError(code) {
    const info = captureFailureInfo(code);
    const buttons = info.actionLabel ? [info.actionLabel, 'Close'] : ['Close'];
    const result = await showMessageBox({
      type: 'warning',
      title: info.title,
      message: info.message,
      detail: info.detail,
      buttons,
      defaultId: 0,
      cancelId: info.actionLabel ? 1 : 0
    });
    if (info.actionUrl && result.response === 0) {
      shell.openExternal(info.actionUrl).catch((error) => console.error('[Pinloom] Could not open settings:', error));
    }
  }

  function mapSourcesToDisplays(displays, sources, cursorDisplay, primaryDisplay) {
    const usableSources = sources.filter((source) => source && source.thumbnail && !source.thumbnail.isEmpty());
    if (!usableSources.length) return [];
    const usedSources = new Set();
    const pairs = [];
    const pairedDisplays = new Set();

    // 1. Exact match by display id (Windows, macOS, X11).
    for (const display of displays) {
      const source = usableSources.find((candidate) => (
        !usedSources.has(candidate)
        && candidate.display_id
        && String(candidate.display_id) === String(display.id)
      ));
      if (source) {
        usedSources.add(source);
        pairedDisplays.add(display.id);
        pairs.push({ display, source });
      }
    }

    // 2. Fallback for Linux portals and other sources without a display id.
    const unmatchedSources = usableSources.filter((source) => !usedSources.has(source));
    if (unmatchedSources.length) {
      const remainingDisplays = displays.filter((display) => !pairedDisplays.has(display.id));
      const ordered = [];
      const pushIf = (display) => {
        if (display && remainingDisplays.includes(display) && !ordered.includes(display)) ordered.push(display);
      };
      pushIf(cursorDisplay);
      pushIf(primaryDisplay);
      for (const display of remainingDisplays) pushIf(display);
      for (const display of ordered) {
        const source = unmatchedSources.shift();
        if (!source) break;
        usedSources.add(source);
        pairs.push({ display, source });
      }
    }
    return pairs;
  }

  let captureCountdown = null;
  let mainWindowWasVisible = false;

  function cancelCaptureCountdown() {
    if (!captureCountdown) return false;
    clearInterval(captureCountdown.timer);
    if (captureCountdown.win && !captureCountdown.win.isDestroyed()) captureCountdown.win.destroy();
    captureCountdown = null;
    return true;
  }

  function showCountdownWindow(seconds) {
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const win = new BrowserWindow({
      width: 300,
      height: 76,
      x: Math.round(area.x + (area.width - 300) / 2),
      y: Math.round(area.y + area.height - 110),
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      title: 'Pinloom capture countdown',
      webPreferences: {
        preload: path.join(PRELOAD_DIR, 'ui.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: IS_DEV_TOOLS,
        spellcheck: false
      }
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.loadFile(path.join(RENDERER_DIR, 'countdown.html'), {
      query: { seconds: String(seconds), theme: resolvedTheme(), style: themeStyle() }
    }).catch(() => {});
    return win;
  }

  async function startCapture(options = {}) {
    if (captureCountdown) {
      // Pressing the hotkey again during the countdown cancels it.
      cancelCaptureCountdown();
      return;
    }
    if (captureSession || captureStarting) return;
    const delaySeconds = options.immediate
      ? 0
      : normalizeCaptureDelay(settingsStore ? settingsStore.get().captureDelay : 0);
    if (delaySeconds > 0) {
      const win = showCountdownWindow(delaySeconds);
      let remaining = delaySeconds;
      const timer = setInterval(() => {
        remaining -= 1;
        if (win && !win.isDestroyed()) win.webContents.send('capture:countdown', remaining);
        if (remaining <= 0) {
          cancelCaptureCountdown();
          runSafely(() => startCapture({ immediate: true }));
        }
      }, 1000);
      captureCountdown = { win, timer };
      return;
    }
    captureStarting = true;
    mainWindowWasVisible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
    try {
      hideUtilityWindows();
      // Let the desktop finish hiding Pinloom's own utility windows.
      await delay(150);

      const permission = getScreenPermissionStatus();
      if (permission === 'denied' || permission === 'restricted') {
        runSafely(() => showCaptureError('PERMISSION_DENIED'));
        return;
      }

      const displays = screen.getAllDisplays();
      const maxWidth = Math.max(1, ...displays.map((display) => Math.ceil(display.bounds.width * display.scaleFactor)));
      const maxHeight = Math.max(1, ...displays.map((display) => Math.ceil(display.bounds.height * display.scaleFactor)));

      let sources = [];
      try {
        sources = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: maxWidth, height: maxHeight },
          fetchWindowIcons: false
        });
      } catch (error) {
        console.error('[Pinloom] desktopCapturer failed:', error);
        runSafely(() => showCaptureError('CAPTURE_FAILED'));
        return;
      }

      if (!sources || !sources.length) {
        runSafely(() => showCaptureError(process.platform === 'darwin' ? 'PERMISSION_DENIED' : 'CAPTURE_FAILED'));
        return;
      }

      const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const primaryDisplay = screen.getPrimaryDisplay();
      const pairs = mapSourcesToDisplays(displays, sources, cursorDisplay, primaryDisplay);
      if (!pairs.length) {
        runSafely(() => showCaptureError(process.platform === 'darwin' ? 'PERMISSION_DENIED' : 'CAPTURE_FAILED'));
        return;
      }

      await createOverlayWindows(pairs, cursorDisplay, primaryDisplay);
    } catch (error) {
      console.error('[Pinloom] Capture could not start:', error);
      if (captureSession) finishCapture(captureSession);
      runSafely(() => showCaptureError('CAPTURE_FAILED'));
    } finally {
      captureStarting = false;
    }
  }

  async function createOverlayWindows(pairs, cursorDisplay, primaryDisplay) {
    const activePair = pairs.find((pair) => pair.display.id === cursorDisplay.id)
      || pairs.find((pair) => pair.display.id === primaryDisplay.id)
      || pairs[0];
    const sessionId = ++sessionCounter;
    const session = {
      id: sessionId,
      overlays: new Map(),
      busy: false,
      closeTimer: null,
      watchdog: null,
      focusDisplayId: activePair.display.id,
      focusPinId: null,
      historyIds: historyReady && historyStore ? historyStore.list().slice(0, HISTORY_PLAYBACK_LIMIT).map((entry) => entry.id) : []
    };
    captureSession = session;

    // Arm the watchdog before loading any overlay. If a renderer load hangs,
    // capture must fail cleanly instead of leaving captureStarting stuck and
    // every capture entry point dead until restart.
    session.watchdog = setTimeout(() => {
      if (captureSession !== session) return;
      const anyPresented = Array.from(session.overlays.values()).some((overlay) => overlay.presented);
      if (!anyPresented) {
        finishCapture(session);
        runSafely(() => showCaptureError('CAPTURE_FAILED'));
      }
    }, 9000);

    for (const pair of pairs) {
      const bounds = pair.display.bounds;
      const win = new BrowserWindow({
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        frame: false,
        transparent: false,
        backgroundColor: '#000000',
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        show: false,
        hasShadow: false,
        enableLargerThanScreen: false,
        title: 'Pinloom capture',
        webPreferences: {
          preload: path.join(PRELOAD_DIR, 'overlay.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          devTools: IS_DEV_TOOLS,
          spellcheck: false,
          backgroundThrottling: false
        }
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      try {
        win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      } catch { /* not supported on this desktop */ }

      const wcId = win.webContents.id;
      const overlay = {
        win,
        captureId: ++captureCounter,
        displayId: pair.display.id,
        displayBounds: { ...bounds },
        imageDataUrl: pair.source.thumbnail.toDataURL(),
        presented: false,
        showTimer: null
      };
      session.overlays.set(wcId, overlay);

      overlay.showTimer = setTimeout(() => presentOverlay(session, wcId), 1400);

      win.on('closed', () => {
        clearTimeout(overlay.showTimer);
        session.overlays.delete(wcId);
        if (captureSession === session && session.overlays.size === 0) cleanupCaptureSession(session);
      });
      win.webContents.on('render-process-gone', (_event, details) => {
        console.error('[Pinloom] Capture overlay stopped:', details.reason);
        if (captureSession === session) {
          finishCapture(session);
          runSafely(() => showCaptureError('CAPTURE_FAILED'));
        }
      });
      await Promise.race([
        win.loadFile(path.join(RENDERER_DIR, 'overlay.html'), { query: { theme: resolvedTheme(), corner: cornerShape(), style: themeStyle(), uiSize: interfaceSize() } }),
        delay(9000).then(() => {
          throw new Error('Capture overlay took too long to load.');
        })
      ]);
    }
  }

  function presentOverlay(session, wcId) {
    if (captureSession !== session) return;
    const overlay = session.overlays.get(wcId);
    if (!overlay || overlay.presented || overlay.win.isDestroyed()) return;
    overlay.presented = true;
    clearTimeout(overlay.showTimer);
    if (session.watchdog) {
      clearTimeout(session.watchdog);
      session.watchdog = null;
    }
    if (overlay.displayId === session.focusDisplayId) {
      overlay.win.show();
      overlay.win.focus();
    } else {
      overlay.win.showInactive();
    }
  }

  function cleanupCaptureSession(session) {
    clearTimeout(session.closeTimer);
    clearTimeout(session.watchdog);
    session.closeTimer = null;
    session.watchdog = null;
    for (const overlay of session.overlays.values()) clearTimeout(overlay.showTimer);
    session.overlays.clear();
    if (captureSession === session) captureSession = null;
  }

  function finishCapture(session) {
    if (captureSession !== session) return;
    const restoreMain = mainWindowWasVisible;
    mainWindowWasVisible = false;
    const focusPinId = session.focusPinId;
    const overlays = Array.from(session.overlays.values());
    cleanupCaptureSession(session);
    for (const overlay of overlays) {
      if (!overlay.win.isDestroyed()) overlay.win.destroy();
    }
    const pin = focusPinId ? pins.get(focusPinId) : null;
    if (pin && !pin.win.isDestroyed()) {
      setTimeout(() => {
        if (!pin.win.isDestroyed()) pin.win.focus();
      }, 0);
    } else if (restoreMain) {
      // Capture was started from the main window: bring it back instead of
      // leaving the app looking like it vanished into the tray.
      setTimeout(() => showMainWindow(settingsPopupOpen ? 'settings' : 'history'), 60);
    }
  }

  function closeOverlaysNow() {
    if (captureSession) finishCapture(captureSession);
  }

  function scheduleCaptureClose(session, delayMs) {
    if (captureSession !== session || session.closeTimer) return;
    session.closeTimer = setTimeout(() => {
      if (captureSession === session) finishCapture(session);
    }, delayMs);
  }

  function getOverlayForSender(session, sender) {
    if (!session || !sender) return null;
    return session.overlays.get(sender.id) || null;
  }

  // Brief shutter flash over the captured region after a successful
  // copy/save/pin. Pure feedback: click-through, self-destroying, and
  // only created after the image is already captured, so it can never
  // appear inside a screenshot.
  function flashCaptureRegion(overlay, selection) {
    if (!settingsStore || settingsStore.get().captureFlash === false) return;
    if (!overlay || !selection) return;
    try {
      const win = new BrowserWindow({
        x: Math.round(overlay.displayBounds.x + selection.x),
        y: Math.round(overlay.displayBounds.y + selection.y),
        width: Math.max(2, Math.round(selection.width)),
        height: Math.max(2, Math.round(selection.height)),
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        hasShadow: false,
        focusable: false,
        show: false,
        title: 'Pinloom capture flash',
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          devTools: false,
          spellcheck: false
        }
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setIgnoreMouseEvents(true);
      win.loadFile(path.join(RENDERER_DIR, 'flash.html'), {
        query: { corner: cornerShape() }
      }).catch(() => {});
      win.once('ready-to-show', () => {
        if (!win.isDestroyed()) win.showInactive();
      });
      setTimeout(() => {
        if (!win.isDestroyed()) win.destroy();
      }, 520);
    } catch { /* feedback only; never break a capture */ }
  }

  async function handleCaptureCommit(event, payload) {
    const session = captureSession;
    if (!session || !payload || typeof payload !== 'object') {
      return { ok: false, error: 'This capture is no longer active.' };
    }
    const overlay = getOverlayForSender(session, event.sender);
    if (!overlay || payload.captureId !== overlay.captureId) {
      return { ok: false, error: 'This capture is no longer active.' };
    }
    if (session.busy) {
      return { ok: false, error: 'Pinloom is still finishing the previous action.' };
    }
    const action = payload.action;
    if (!['copy', 'save', 'pin'].includes(action)) {
      return { ok: false, error: 'Unknown capture action.' };
    }
    const png = toBuffer(payload.pngBase64);
    if (!png.length) return { ok: false, error: 'The captured image is empty.' };
    const image = nativeImage.createFromBuffer(png);
    if (image.isEmpty()) return { ok: false, error: 'The captured image could not be read.' };
    const saveFormat = normalizeSaveFormat(payload.saveFormat);
    let saveBytes = png;
    if (action === 'save' && saveFormat !== 'png') {
      saveBytes = toBuffer(payload.saveBase64);
      if (!saveBytes.length) return { ok: false, error: `The image could not be encoded as ${saveFormat.toUpperCase()}.` };
    }

    const requestedSelection = payload.selection && typeof payload.selection === 'object' ? payload.selection : null;
    let regionSelection = null;
    if (requestedSelection) {
      const sx = Number(requestedSelection.x);
      const sy = Number(requestedSelection.y);
      const sw = Number(requestedSelection.width);
      const sh = Number(requestedSelection.height);
      if ([sx, sy, sw, sh].every(Number.isFinite) && sw > 0 && sh > 0) {
        regionSelection = { x: sx, y: sy, width: sw, height: sh };
      }
    }

    session.busy = true;
    try {
      let savedPath = null;
      if (action === 'copy') {
        await writeClipboardPng(png);
      } else if (action === 'save') {
        savedPath = await saveImageWithDialog(saveBytes, { parent: overlay.win, format: saveFormat });
        if (!savedPath) {
          session.busy = false;
          return { ok: false, canceled: true };
        }
      } else if (action === 'pin') {
        let desired = null;
        if (regionSelection) {
          desired = {
            x: overlay.displayBounds.x + regionSelection.x,
            y: overlay.displayBounds.y + regionSelection.y,
            width: regionSelection.width,
            height: regionSelection.height
          };
        }
        const pin = createPinFromImage(image, { desired, source: 'capture' });
        session.focusPinId = pin.id;
      }
      if (regionSelection) rememberLastRegion(overlay, regionSelection);

      let warning = null;
      try {
        addHistoryEntry(image, png);
      } catch (error) {
        console.error('[Pinloom] Could not add capture to history:', error);
        warning = `The action finished, but the capture could not be saved to history: ${error.message}`;
      }

      flashCaptureRegion(overlay, regionSelection);
      session.busy = false;
      scheduleCaptureClose(session, warning ? 2800 : 1500);
      const result = { ok: true };
      if (savedPath) result.savedPath = savedPath;
      if (warning) result.warning = warning;
      return result;
    } catch (error) {
      session.busy = false;
      console.error(`[Pinloom] Capture action "${action}" failed:`, error);
      const prefix = action === 'save' ? 'Could not save the image' : action === 'copy' ? 'Could not copy the image' : 'Could not pin the image';
      return { ok: false, error: `${prefix}: ${error.message}` };
    }
  }

  // ---------------------------------------------------------------------------
  // Pins
  // ---------------------------------------------------------------------------

  function getPinForSender(sender) {
    if (!sender) return null;
    return pinByWebContentsId.get(sender.id) || null;
  }

  function stopPinTracking(pin) {
    if (!pin) return;
    if (pin.track && pin.track.timer) clearInterval(pin.track.timer);
    const hadTrack = Boolean(pin.track);
    pin.track = null;
    if (hadTrack && !isQuitting && !pin.closed) schedulePersistPins();
  }

  function pinBoundsChanged(next, current) {
    return next.x !== current.x || next.y !== current.y || next.width !== current.width || next.height !== current.height;
  }

  function thumbnailBoundsFor(bounds, workArea) {
    const aspect = bounds.width / bounds.height || 1;
    let width = Math.min(bounds.width, THUMBNAIL_MAX_SIDE);
    let height = width / aspect;
    if (height > THUMBNAIL_MAX_SIDE) {
      height = THUMBNAIL_MAX_SIDE;
      width = height * aspect;
    }
    width = Math.max(56, Math.round(width));
    height = Math.max(40, Math.round(height));
    const centerX = bounds.x + bounds.width / 2;
    const centerY = bounds.y + bounds.height / 2;
    const area = workArea || { x: 0, y: 0, width: 100000, height: 100000 };
    const x = Geo.clamp(Math.round(centerX - width / 2), area.x + 4, Math.max(area.x + 4, area.x + area.width - width - 4));
    const y = Geo.clamp(Math.round(centerY - height / 2), area.y + 4, Math.max(area.y + 4, area.y + area.height - height - 4));
    return { x, y, width, height };
  }

  function createPinWindow(content, {
    desired = null,
    aspect,
    baseAspect = null,
    title = null,
    source = 'history',
    fileName = null,
    persistBytes = null,
    persistExt = 'png',
    restore = null
  } = {}) {
    const base = baseAspect || aspect;
    const startAspect = restore ? Geo.rotatedAspect(base, restore.transform.rotation) : aspect;
    const cursor = screen.getCursorScreenPoint();
    const targetDisplay = desired
      ? screen.getDisplayMatching({
        x: Math.round(desired.x),
        y: Math.round(desired.y),
        width: Math.max(1, Math.round(desired.width)),
        height: Math.max(1, Math.round(desired.height))
      })
      : screen.getDisplayNearestPoint(cursor);
    const cascadeIndex = pinCascade;
    pinCascade = (pinCascade + 1) % 8;
    const bounds = Geo.placePin({
      desired,
      workArea: targetDisplay.workArea,
      aspect: startAspect,
      minWidth: Geo.MIN_PIN_WIDTH,
      minHeight: Geo.MIN_PIN_HEIGHT,
      maxWidth: Geo.MAX_PIN_WIDTH,
      cascadeIndex
    });
    const startBounds = restore && restore.thumbnail
      ? thumbnailBoundsFor(bounds, targetDisplay.workArea)
      : bounds;

    // Always transparent: rounded/soft corner shapes clip the pin for
    // real instead of showing dark square corners behind the image.
    const backgroundColor = '#00000000';
    const id = `pin-${++pinCounter}`;
    const win = new BrowserWindow({
      ...startBounds,
      frame: false,
      transparent: true,
      backgroundColor,
      resizable: true,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      acceptFirstMouse: true,
      show: false,
      hasShadow: cornerShape() === 'square',
      title: title || `Pinloom — Pin ${id}`,
      webPreferences: {
        preload: path.join(PRELOAD_DIR, 'pin.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: IS_DEV_TOOLS,
        spellcheck: false,
        backgroundThrottling: false
      }
    });
    win.setAlwaysOnTop(true, 'floating');
    try {
      win.setAspectRatio(startAspect);
    } catch { /* optional on some window managers */ }
    try {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } catch { /* optional on some window managers */ }

    const wcId = win.webContents.id;
    const pin = {
      id,
      wcId,
      win,
      baseAspect: base,
      aspect: startAspect,
      opacity: 1,
      content,
      source,
      groupId: null,
      transform: { rotation: 0, flipH: false, flipV: false },
      track: null,
      closed: false,
      fileName: fileName || null,
      thumbnail: false,
      thumbnailBase: null,
      clickThrough: false
    };
    if (restore) {
      pin.opacity = restore.opacity;
      pin.transform = { ...restore.transform };
      pin.groupId = restore.groupId || null;
      pin.thumbnail = Boolean(restore.thumbnail);
      pin.thumbnailBase = restore.thumbnail ? bounds : null;
    }
    if (!pin.fileName && persistBytes && pinSession) {
      const name = `${id}.${persistExt}`;
      try {
        if (pinSession.writeImage(name, persistBytes)) pin.fileName = name;
      } catch (error) {
        console.warn('[Pinloom] Could not keep this pin for restart:', error.message);
      }
    }
    pins.set(id, pin);
    pinByWebContentsId.set(wcId, pin);
    if (pinsHidden) {
      pinsHidden = false;
      updateTrayMenu();
    }

    win.once('ready-to-show', () => {
      if (pin.closed || win.isDestroyed()) return;
      if (restore) {
        win.showInactive();
      } else {
        win.show();
        win.focus();
      }
      schedulePersistPins();
      broadcastInfo();
    });
    win.on('move', () => {
      if (!restore) schedulePersistPins();
    });
    win.on('resize', () => {
      if (!restore) schedulePersistPins();
    });
    win.on('closed', () => {
      pin.closed = true;
      stopPinTracking(pin);
      pins.delete(id);
      pinByWebContentsId.delete(wcId);
      if (!isQuitting) {
        if (pin.fileName && pinSession) pinSession.deleteImage(pin.fileName);
        schedulePersistPins();
      }
      if (pins.size === 0) pinsHidden = false;
      broadcastGroupsChanged();
      updateTrayMenu();
      broadcastInfo();
    });
    win.loadFile(path.join(RENDERER_DIR, 'pin.html'), { query: { theme: resolvedTheme(), corner: cornerShape(), style: themeStyle() } }).catch((error) => {
      console.error('[Pinloom] Could not load pin window:', error);
    });
    return pin;
  }

  function createPinFromImage(image, { desired = null, source = 'history' } = {}) {
    const size = image.getSize();
    if (!size.width || !size.height) throw new Error('The image has no size.');
    return createPinWindow(
      { kind: 'image', imageDataUrl: image.toDataURL(), width: size.width, height: size.height },
      {
        desired,
        aspect: size.width / size.height,
        title: 'Pinloom — Image pin',
        source,
        persistBytes: image.toPNG(),
        persistExt: 'png'
      }
    );
  }

  function createPinFromGif(buffer, { source = 'clipboard' } = {}) {
    const info = PinContent.parseGifInfo(buffer);
    if (!info) throw new Error('The GIF data could not be read.');
    const title = info.animated
      ? `Pinloom — Animated GIF (${info.frames} frames)`
      : 'Pinloom — GIF pin';
    return createPinWindow(
      {
        kind: 'gif',
        imageDataUrl: `data:image/gif;base64,${buffer.toString('base64')}`,
        width: info.width,
        height: info.height,
        frames: info.frames,
        animated: info.animated
      },
      { desired: null, aspect: info.width / info.height, title, source, persistBytes: buffer, persistExt: 'gif' }
    );
  }

  function centeredPinDesired(width, height) {
    const cursor = screen.getCursorScreenPoint();
    const workArea = screen.getDisplayNearestPoint(cursor).workArea;
    const safeWidth = Math.round(Math.min(width, Math.max(160, workArea.width - 40)));
    const safeHeight = Math.round(Math.min(height, Math.max(84, workArea.height - 40)));
    const offset = (pinCascade % 8) * 24;
    return {
      x: Math.round(workArea.x + (workArea.width - safeWidth) / 2 + offset),
      y: Math.round(workArea.y + (workArea.height - safeHeight) / 2 + offset),
      width: safeWidth,
      height: safeHeight
    };
  }

  function createPinFromText(rawText, { source = 'clipboard' } = {}) {
    const text = PinContent.normalizeTextPin(rawText);
    if (!text) throw new Error('The text is empty.');
    const size = PinContent.estimateTextPinSize(text, 'text');
    const desired = centeredPinDesired(size.width, size.height);
    return createPinWindow(
      { kind: 'text', text },
      {
        desired,
        aspect: desired.width / desired.height,
        title: PinContent.makePinTitle('text', text),
        source
      }
    );
  }

  function createPinFromHtml(rawHtml, fallbackText = '', { source = 'clipboard' } = {}) {
    const html = PinContent.sanitizeRichText(rawHtml);
    if (!PinContent.hasRichTextContent(html)) return createPinFromText(fallbackText, { source });
    const preview = PinContent.htmlToText(html) || fallbackText;
    const size = PinContent.estimateTextPinSize(preview, 'html');
    const desired = centeredPinDesired(size.width, size.height);
    return createPinWindow(
      { kind: 'html', html },
      {
        desired,
        aspect: desired.width / desired.height,
        title: PinContent.makePinTitle('html', preview),
        source
      }
    );
  }

  function addHistoryForImage(image, png) {
    if (!historyReady || !historyStore) return;
    try {
      addHistoryEntry(image, png);
    } catch (error) {
      console.warn('[Pinloom] Image was pinned but not added to history:', error.message);
    }
  }

  function createPinFromFile(filePath) {
    const resolved = path.resolve(filePath);
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      return false;
    }
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return false;
    const buffer = fs.readFileSync(resolved);
    if (PinContent.parseGifInfo(buffer)) {
      createPinFromGif(buffer, { source: 'clipboard' });
      return true;
    }
    const image = nativeImage.createFromBuffer(buffer);
    if (!image || image.isEmpty()) return false;
    createPinFromImage(image, { desired: null, source: 'clipboard' });
    addHistoryForImage(image, image.toPNG());
    return true;
  }

  async function pinImageFromFileDialog() {
    const options = {
      title: 'Pin an image',
      properties: ['openFile'],
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }
      ]
    };
    const result = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    if (!createPinFromFile(result.filePaths[0])) {
      return { ok: false, error: 'That file could not be pinned. Choose a PNG, JPG, WebP, GIF or BMP image.' };
    }
    return { ok: true };
  }

  function createColorSwatchPin(parsed, rawLabel) {
    const cursor = screen.getCursorScreenPoint();
    const workArea = screen.getDisplayNearestPoint(cursor).workArea;
    let width = Math.min(340, Math.max(200, Math.round(workArea.width * 0.3)));
    let height = Math.min(Math.round(width * 0.66), Math.max(120, workArea.height - 80));
    width = Math.round(height / 0.66);
    if (width > workArea.width - 40) {
      width = Math.max(160, workArea.width - 40);
      height = Math.round(width * 0.66);
    }
    const desired = {
      x: Math.round(workArea.x + (workArea.width - width) / 2),
      y: Math.round(workArea.y + (workArea.height - height) / 2),
      width,
      height
    };
    const label = String(rawLabel || parsed.hex).replace(/\s+/g, ' ').trim().slice(0, 64) || parsed.hex;
    return createPinWindow(
      { kind: 'color', color: parsed.hex, label, textColor: Color.textColorFor(parsed) },
      { desired, aspect: width / height, title: `Pinloom — ${parsed.hex}`, source: 'clipboard' }
    );
  }

  async function pasteClipboard() {
    if (captureSession || captureStarting) return;
    const payload = await readClipboardPayload();
    const text = payload.text.trim();
    const parsed = text ? Color.parseColor(text) : null;
    const filePath = text ? PinContent.parseFilePathInput(text) : null;
    let isImagePath = false;
    if (filePath) {
      try {
        isImagePath = fs.statSync(path.resolve(filePath)).isFile();
      } catch {
        isImagePath = false;
      }
    }
    const hasRichText = payload.html ? PinContent.hasRichTextContent(payload.html) : false;
    const kind = PinContent.planPaste({
      hasGif: Boolean(payload.gif),
      hasImage: Boolean(payload.image),
      isColor: Boolean(parsed),
      isImagePath,
      hasRichText,
      hasText: Boolean(text)
    });
    const showPasteError = async (message, error) => {
      await showMessageBox({
        type: 'error',
        title: 'Paste clipboard',
        message,
        detail: error && error.message ? error.message : String(error || '')
      });
    };

    if (kind === 'gif') {
      try {
        createPinFromGif(payload.gif);
      } catch (error) {
        await showPasteError('Could not pin the GIF.', error);
      }
      return;
    }

    if (kind === 'image') {
      try {
        const image = payload.image;
        const png = image.toPNG();
        createPinFromImage(image, { desired: null, source: 'clipboard' });
        addHistoryForImage(image, png);
      } catch (error) {
        await showPasteError('Could not pin the clipboard image.', error);
      }
      return;
    }

    if (kind === 'color') {
      try {
        createColorSwatchPin(parsed, text);
      } catch (error) {
        await showPasteError('Could not pin the colour swatch.', error);
      }
      return;
    }

    if (kind === 'path') {
      try {
        if (!createPinFromFile(filePath)) {
          await showMessageBox({
            type: 'error',
            title: 'Paste clipboard',
            message: 'Could not pin that image file.',
            detail: filePath
          });
        }
      } catch (error) {
        await showPasteError('Could not pin that image file.', error);
      }
      return;
    }

    if (kind === 'html') {
      try {
        createPinFromHtml(payload.html, payload.text);
      } catch (error) {
        await showPasteError('Could not pin the rich text.', error);
      }
      return;
    }

    if (kind === 'text') {
      try {
        createPinFromText(payload.text);
      } catch (error) {
        await showPasteError('Could not pin the text.', error);
      }
      return;
    }

    await showMessageBox({
      type: 'info',
      title: 'Paste clipboard',
      message: 'Nothing to pin from the clipboard.',
      detail: 'Copy an image, a GIF, text, rich text, a colour value, or the path of a local image file first.'
    });
  }

  function getPinState(pin) {
    const members = pin.groupId ? PinGroups.groupMembers(pins.values(), pin) : [pin];
    return {
      id: pin.id,
      ...pin.content,
      opacity: pin.opacity,
      transform: { ...pin.transform },
      groupId: pin.groupId || null,
      groupLabel: PinGroups.groupLabel(pin.groupId),
      groupBadge: PinGroups.groupBadge(pin.groupId),
      groupCount: pin.groupId ? members.length : 0,
      view: pinView(pin)
    };
  }

  function getPinGroupInfo(pin) {
    return {
      groupId: pin.groupId || null,
      groupLabel: PinGroups.groupLabel(pin.groupId),
      groupBadge: PinGroups.groupBadge(pin.groupId),
      groups: PinGroups.summarizeGroups(pins.values())
    };
  }

  function broadcastGroupsChanged() {
    for (const p of pins.values()) {
      if (p.closed || p.win.isDestroyed()) continue;
      try {
        p.win.webContents.send('pin:groups-changed');
      } catch { /* window is closing */ }
    }
  }

  // ---------------------------------------------------------------------------
  // Pin views: thumbnail, click-through, hide/show, persistence
  // ---------------------------------------------------------------------------

  function pinView(pin) {
    return {
      thumbnail: Boolean(pin && pin.thumbnail),
      clickThrough: Boolean(pin && pin.clickThrough),
      cornerShape: cornerShape(),
      theme: resolvedTheme(),
      style: themeStyle()
    };
  }

  function broadcastPinCornerShape() {
    for (const pin of pins.values()) {
      if (pin.closed || pin.win.isDestroyed()) continue;
      try { pin.win.setHasShadow(cornerShape() === 'square'); } catch { /* optional */ }
      sendPinView(pin);
    }
  }

  function sendPinView(pin) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return;
    try {
      pin.win.webContents.send('pin:view', pinView(pin));
    } catch { /* window is closing */ }
  }

  function applyPinThumbnail(pin, enabled) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return false;
    const want = Boolean(enabled);
    if (pin.thumbnail === want) return true;
    try {
      const current = pin.win.getBounds();
      if (want) {
        pin.thumbnailBase = current;
        const workArea = screen.getDisplayMatching(current).workArea;
        const next = thumbnailBoundsFor(current, workArea);
        pin.thumbnail = true;
        if (pinBoundsChanged(next, current)) pin.win.setBounds(next);
      } else {
        const base = pin.thumbnailBase || current;
        const workArea = screen.getDisplayMatching(base).workArea;
        const width = Math.max(Geo.MIN_PIN_WIDTH, Math.min(base.width, workArea.width - 8));
        const height = Math.max(Geo.MIN_PIN_HEIGHT, Math.min(base.height, workArea.height - 8));
        const next = {
          x: Geo.clamp(base.x, workArea.x + 4, Math.max(workArea.x + 4, workArea.x + workArea.width - width - 4)),
          y: Geo.clamp(base.y, workArea.y + 4, Math.max(workArea.y + 4, workArea.y + workArea.height - height - 4)),
          width,
          height
        };
        pin.thumbnail = false;
        pin.thumbnailBase = null;
        pin.win.setBounds(next);
      }
    } catch (error) {
      console.error('[Pinloom] Could not change thumbnail mode:', error);
      return false;
    }
    sendPinView(pin);
    schedulePersistPins();
    return true;
  }

  function togglePinThumbnail(pin) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return null;
    applyPinThumbnail(pin, !pin.thumbnail);
    return pinView(pin);
  }

  function anyPinClickThrough() {
    for (const pin of pins.values()) {
      if (!pin.closed && pin.clickThrough) return true;
    }
    return false;
  }

  function setPinClickThrough(pin, enabled) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return null;
    const want = Boolean(enabled);
    pin.clickThrough = want;
    try {
      pin.win.setIgnoreMouseEvents(want, { forward: true });
    } catch (error) {
      console.error('[Pinloom] Could not change click-through:', error);
      pin.clickThrough = false;
    }
    sendPinView(pin);
    updateTrayMenu();
    broadcastInfo();
    return pinView(pin);
  }

  function togglePinClickThrough(pin) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return null;
    return setPinClickThrough(pin, !pin.clickThrough);
  }

  function stopClickThroughPins() {
    for (const pin of pins.values()) {
      if (!pin.closed && pin.clickThrough) setPinClickThrough(pin, false);
    }
  }

  function setPinsHidden(hidden) {
    const want = Boolean(hidden);
    pinsHidden = want && pins.size > 0;
    for (const pin of pins.values()) {
      if (pin.closed || pin.win.isDestroyed()) continue;
      try {
        if (pinsHidden) pin.win.hide();
        else pin.win.showInactive();
      } catch (error) {
        console.warn('[Pinloom] Could not change pin visibility:', error.message);
      }
    }
    updateTrayMenu();
    broadcastInfo();
    return pinsHidden;
  }

  function togglePinsHidden() {
    if (!pinsHidden && pins.size === 0) return false;
    return setPinsHidden(!pinsHidden);
  }

  function closeAllPins() {
    const list = Array.from(pins.values());
    for (const pin of list) {
      if (pin.closed || pin.win.isDestroyed()) continue;
      try { pin.win.close(); } catch { /* already gone */ }
    }
  }

  function pinPngForRecognition(pin) {
    if (!pin || !pin.content) return null;
    if (pin.content.kind !== 'image' && pin.content.kind !== 'gif') return null;
    const dataUrl = String(pin.content.imageDataUrl || '');
    const comma = dataUrl.indexOf(',');
    if (comma < 0) return null;
    const buffer = Buffer.from(dataUrl.slice(comma + 1), 'base64');
    if (!buffer.length) return null;
    if (pin.content.kind === 'image') return buffer;
    const image = nativeImage.createFromBuffer(buffer);
    if (!image || image.isEmpty()) return null;
    return image.toPNG();
  }

  function pinRecordForSave(pin) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return null;
    const current = pin.win.getBounds();
    const bounds = pin.thumbnail && pin.thumbnailBase ? pin.thumbnailBase : current;
    const record = {
      kind: pin.content.kind,
      bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
      opacity: pin.opacity,
      transform: { ...pin.transform },
      groupId: pin.groupId || null,
      thumbnail: Boolean(pin.thumbnail),
      file: pin.fileName || null
    };
    if (pin.content.kind === 'text') record.text = pin.content.text || '';
    else if (pin.content.kind === 'html') record.html = pin.content.html || '';
    else if (pin.content.kind === 'color') {
      record.color = pin.content.color;
      record.label = pin.content.label || '';
      record.textColor = pin.content.textColor || '#ffffff';
    }
    return record;
  }

  function persistPinsNow() {
    if (pinPersistTimer) {
      clearTimeout(pinPersistTimer);
      pinPersistTimer = null;
    }
    if (!pinSession || !settingsStore) return;
    try {
      if (settingsStore.get().restorePins === false) {
        // Clear the saved state but keep pin image files: the pins are
        // still open, and re-enabling restore must not lose them.
        pinSession.save({ pins: [], groupCounter: 0 }, { prune: false });
        return;
      }
      const records = [];
      for (const pin of pins.values()) {
        const record = pinRecordForSave(pin);
        if (record) records.push(record);
      }
      pinSession.save({ pins: records, groupCounter: pinGroupCounter });
    } catch (error) {
      console.warn('[Pinloom] Could not save pins for restart:', error.message);
    }
  }

  function schedulePersistPins() {
    if (!pinSession) return;
    if (pinPersistTimer) clearTimeout(pinPersistTimer);
    pinPersistTimer = setTimeout(() => {
      pinPersistTimer = null;
      persistPinsNow();
    }, 450);
  }

  function restoreSavedPins() {
    if (!pinSession || !settingsStore) return;
    if (settingsStore.get().restorePins === false) return;
    const state = pinSession.load();
    pinGroupCounter = Math.max(pinGroupCounter, state.groupCounter || 0);
    for (const record of state.pins) {
      if (record.groupId) pinGroupCounter = Math.max(pinGroupCounter, Number(record.groupId.slice(1)) || 0);
      try {
        const restore = {
          opacity: record.opacity,
          transform: record.transform,
          groupId: record.groupId,
          thumbnail: record.thumbnail
        };
        const base = { desired: record.bounds, source: 'restore', restore, fileName: record.file };
        if (record.kind === 'image') {
          const buffer = pinSession.readImage(record.file);
          if (!buffer) continue;
          const image = nativeImage.createFromBuffer(buffer);
          if (!image || image.isEmpty()) continue;
          const size = image.getSize();
          createPinWindow(
            { kind: 'image', imageDataUrl: image.toDataURL(), width: size.width, height: size.height },
            {
              ...base,
              aspect: Geo.rotatedAspect(size.width / size.height, record.transform.rotation),
              baseAspect: size.width / size.height,
              title: 'Pinloom — Image pin'
            }
          );
        } else if (record.kind === 'gif') {
          const buffer = pinSession.readImage(record.file);
          if (!buffer) continue;
          const info = PinContent.parseGifInfo(buffer);
          if (!info) continue;
          createPinWindow(
            {
              kind: 'gif',
              imageDataUrl: `data:image/gif;base64,${buffer.toString('base64')}`,
              width: info.width,
              height: info.height,
              frames: info.frames,
              animated: info.animated
            },
            {
              ...base,
              aspect: Geo.rotatedAspect(info.width / info.height, record.transform.rotation),
              baseAspect: info.width / info.height,
              title: info.animated ? `Pinloom — Animated GIF (${info.frames} frames)` : 'Pinloom — GIF pin'
            }
          );
        } else if (record.kind === 'text') {
          createPinWindow(
            { kind: 'text', text: record.text },
            { ...base, aspect: record.bounds.width / record.bounds.height, title: PinContent.makePinTitle('text', record.text) }
          );
        } else if (record.kind === 'html') {
          const html = PinContent.sanitizeRichText(record.html);
          if (!PinContent.hasRichTextContent(html)) continue;
          createPinWindow(
            { kind: 'html', html },
            { ...base, aspect: record.bounds.width / record.bounds.height, title: PinContent.makePinTitle('html', PinContent.htmlToText(html)) }
          );
        } else if (record.kind === 'color') {
          createPinWindow(
            { kind: 'color', color: record.color, label: record.label || record.color, textColor: record.textColor || '#ffffff' },
            { ...base, aspect: record.bounds.width / record.bounds.height, title: `Pinloom — ${record.color}` }
          );
        }
      } catch (error) {
        console.warn('[Pinloom] Could not restore a pin:', error.message);
      }
    }
    if (state.pins.length) schedulePersistPins();
  }

  // ---------------------------------------------------------------------------
  // Repeat last region and direct region capture
  // ---------------------------------------------------------------------------

  function rememberLastRegion(overlay, selection) {
    if (!settingsStore || !overlay || !selection) return;
    const region = normalizeRegion({
      x: overlay.displayBounds.x + selection.x,
      y: overlay.displayBounds.y + selection.y,
      width: selection.width,
      height: selection.height
    });
    if (!region) return;
    try {
      settingsStore.save({ lastRegion: region });
    } catch (error) {
      console.warn('[Pinloom] Could not remember the last region:', error.message);
    }
  }

  async function grabRegionImage(region) {
    const displays = screen.getAllDisplays();
    const target = screen.getDisplayMatching({
      x: region.x,
      y: region.y,
      width: region.width,
      height: region.height
    });
    const display = displays.find((item) => item.id === target.id) || target;
    const scale = display.scaleFactor || 1;
    const maxWidth = Math.max(1, Math.ceil(display.bounds.width * scale));
    const maxHeight = Math.max(1, Math.ceil(display.bounds.height * scale));
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: maxWidth, height: maxHeight },
      fetchWindowIcons: false
    });
    const pairs = mapSourcesToDisplays([display], sources, display, display);
    const source = pairs.length ? pairs[0].source : (sources[0] || null);
    if (!source || !source.thumbnail || source.thumbnail.isEmpty()) {
      throw new Error('The screen could not be captured.');
    }
    const full = source.thumbnail;
    const fullSize = full.getSize();
    const ratioX = fullSize.width / Math.max(1, display.bounds.width);
    const ratioY = fullSize.height / Math.max(1, display.bounds.height);
    const left = Math.round((region.x - display.bounds.x) * ratioX);
    const top = Math.round((region.y - display.bounds.y) * ratioY);
    const right = Math.round((region.x + region.width - display.bounds.x) * ratioX);
    const bottom = Math.round((region.y + region.height - display.bounds.y) * ratioY);
    const x = Math.max(0, Math.min(fullSize.width - 1, left));
    const y = Math.max(0, Math.min(fullSize.height - 1, top));
    const width = Math.max(1, Math.min(fullSize.width - x, right - left));
    const height = Math.max(1, Math.min(fullSize.height - y, bottom - top));
    const cropped = full.crop({ x, y, width, height });
    if (!cropped || cropped.isEmpty()) throw new Error('The selected region could not be captured.');
    return cropped;
  }

  async function repeatLastRegion() {
    if (captureSession || captureStarting) return;
    if (!settingsStore) return;
    const region = settingsStore.get().lastRegion;
    if (!region) {
      await showMessageBox({
        type: 'info',
        title: 'Repeat last region',
        message: 'There is no earlier region yet.',
        detail: 'Pinloom remembers the area you last copied, saved, or pinned. Make a capture first, then use Repeat last region again.'
      });
      return;
    }
    try {
      hideUtilityWindows();
      const image = await grabRegionImage(region);
      const png = image.toPNG();
      await writeClipboardPng(png);
      addHistoryForImage(image, png);
    } catch (error) {
      console.error('[Pinloom] Repeat last region failed:', error);
      await showMessageBox({
        type: 'error',
        title: 'Repeat last region',
        message: 'Could not capture the last region.',
        detail: error.message
      });
    }
  }

  let cliRegionRunning = false;

  async function runCliRegion(argv) {
    if (cliRegionRunning) {
      writeStderr('Pinloom: a region capture is already running.\n');
      return;
    }
    cliRegionRunning = true;
    try {
      await runCliRegionInner(argv);
    } finally {
      cliRegionRunning = false;
    }
  }

  async function runCliRegionInner(argv) {
    const region = parseRegionArg(flagValue(argv, '--region'));
    if (!region) {
      writeStderr('Pinloom: invalid --region value. Use x,y,width,height.\n');
      process.exitCode = 1;
      // Only exit when this process was launched for the CLI; never kill a
      // running tray instance because of a typo'd second invocation.
      if (runningCli) quitApp();
      return;
    }
    const outValue = flagValue(argv, '--out');
    try {
      const image = await grabRegionImage(region);
      const png = image.toPNG();
      const saveFolder = (settingsStore && settingsStore.get().saveFolder) || storage.layout.defaultSaveDir;
      const target = outValue ? path.resolve(outValue) : path.join(saveFolder, screenshotFileName(settingsStore ? settingsStore.get().screenshotNameTemplate : undefined, 'png'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, png);
      if (settingsStore) {
        try { settingsStore.save({ lastRegion: region }); } catch { /* best effort */ }
      }
      addHistoryForImage(image, png);
      if (!argv.includes('--no-copy')) {
        try { await writeClipboardPng(png); } catch (error) { console.warn('[Pinloom] Could not copy the region:', error.message); }
      }
      writeStdout(`${target}\n`);
    } catch (error) {
      writeStderr(`Pinloom: region capture failed: ${error.message}\n`);
      process.exitCode = 1;
    }
    if (runningCli) quitApp();
  }

  function pinCanTransform(pin) {
    return Boolean(pin && pin.content && (pin.content.kind === 'image' || pin.content.kind === 'gif'));
  }

  function pushPinTransform(pin) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return;
    try {
      pin.win.webContents.send('pin:transform', { ...pin.transform });
    } catch { /* window is closing */ }
  }

  function updatePinAspect(pin) {
    pin.aspect = Geo.rotatedAspect(pin.baseAspect, pin.transform.rotation);
    try {
      pin.win.setAspectRatio(pin.aspect);
    } catch { /* optional on some window managers */ }
  }

  function rotatePin(pin, direction = 1) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return null;
    const step = Number(direction) < 0 ? -1 : 1;
    const members = PinGroups.groupMembers(pins.values(), pin).filter(pinCanTransform);
    for (const member of members) {
      if (member.closed || member.win.isDestroyed()) continue;
      stopPinTracking(member);
      member.transform.rotation = Geo.nextRotation(member.transform.rotation, step);
      updatePinAspect(member);
      try {
        const bounds = member.win.getBounds();
        const workArea = screen.getDisplayMatching(bounds).workArea;
        const next = Geo.rotatePinBounds({ bounds, rotation: 90, workArea });
        if (pinBoundsChanged(next, bounds)) member.win.setBounds(next);
      } catch (error) {
        console.error('[Pinloom] Pin rotate failed:', error);
      }
      pushPinTransform(member);
    }
    schedulePersistPins();
    return { ...pin.transform };
  }

  function flipPin(pin, axis) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return null;
    if (axis !== 'h' && axis !== 'v') return { ...pin.transform };
    const members = PinGroups.groupMembers(pins.values(), pin).filter(pinCanTransform);
    for (const member of members) {
      if (member.closed || member.win.isDestroyed()) continue;
      const flipped = Geo.flipAxis(member.transform, axis);
      member.transform = { rotation: member.transform.rotation, flipH: flipped.flipH, flipV: flipped.flipV };
      pushPinTransform(member);
    }
    schedulePersistPins();
    return { ...pin.transform };
  }

  function setPinGroup(pin, action, requestedGroupId) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return { ok: false, error: 'This pin is no longer available.' };
    if (action === 'leave') {
      pin.groupId = null;
    } else if (action === 'new') {
      pinGroupCounter += 1;
      pin.groupId = `g${pinGroupCounter}`;
    } else if (action === 'join') {
      const exists = PinGroups.summarizeGroups(pins.values()).some((group) => group.id === requestedGroupId);
      if (!exists) return { ok: false, error: 'That pin group no longer exists.' };
      pin.groupId = requestedGroupId;
    } else {
      return { ok: false, error: 'Unknown pin group action.' };
    }
    broadcastGroupsChanged();
    schedulePersistPins();
    return { ok: true, ...getPinGroupInfo(pin) };
  }

  function closePinGroup(pin) {
    if (!pin || pin.closed || pin.win.isDestroyed() || !pin.groupId) return false;
    const members = PinGroups.groupMembers(pins.values(), pin);
    for (const member of members) {
      if (member.closed || member.win.isDestroyed()) continue;
      member.win.close();
    }
    return true;
  }

  function startPinDrag(pin) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return false;
    stopPinTracking(pin);
    const items = PinGroups.groupMembers(pins.values(), pin)
      .filter((member) => member && !member.closed && !member.win.isDestroyed())
      .map((member) => ({
        pin: member,
        startBounds: member.win.getBounds(),
        startThumbnailBase: member.thumbnail && member.thumbnailBase ? { ...member.thumbnailBase } : null
      }));
    const startCursor = screen.getCursorScreenPoint();
    const track = { type: 'drag', startCursor, items, timer: null };
    track.timer = setInterval(() => {
      if (pin.closed || pin.track !== track || pin.win.isDestroyed()) {
        stopPinTracking(pin);
        return;
      }
      try {
        const cursor = screen.getCursorScreenPoint();
        const dx = cursor.x - startCursor.x;
        const dy = cursor.y - startCursor.y;
        if (!dx && !dy) return;
        for (const item of items) {
          if (item.pin.closed || item.pin.win.isDestroyed()) continue;
          const next = Geo.translateBounds(item.startBounds, dx, dy);
          if (pinBoundsChanged(next, item.pin.win.getBounds())) item.pin.win.setBounds(next);
          if (item.startThumbnailBase && item.pin.thumbnail) {
            item.pin.thumbnailBase = Geo.translateBounds(item.startThumbnailBase, dx, dy);
          }
        }
      } catch (error) {
        console.error('[Pinloom] Pin drag failed:', error);
        stopPinTracking(pin);
      }
    }, 16);
    pin.track = track;
    return true;
  }

  function startPinResize(pin, direction) {
    if (!pin || pin.closed || pin.win.isDestroyed()) return false;
    if (!['nw', 'ne', 'sw', 'se'].includes(direction)) return false;
    stopPinTracking(pin);
    const startBounds = pin.win.getBounds();
    const startCursor = screen.getCursorScreenPoint();
    const track = { type: 'resize', direction, startBounds, startCursor, timer: null };
    track.timer = setInterval(() => {
      if (pin.closed || pin.track !== track || pin.win.isDestroyed()) {
        stopPinTracking(pin);
        return;
      }
      try {
        const cursor = screen.getCursorScreenPoint();
        const next = Geo.resizePinBounds({
          bounds: startBounds,
          direction,
          startCursor,
          cursor,
          aspect: pin.aspect,
          minWidth: Geo.MIN_PIN_WIDTH,
          minHeight: Geo.MIN_PIN_HEIGHT,
          maxWidth: Geo.MAX_PIN_WIDTH
        });
        if (pinBoundsChanged(next, pin.win.getBounds())) pin.win.setBounds(next);
      } catch (error) {
        console.error('[Pinloom] Pin resize failed:', error);
        stopPinTracking(pin);
      }
    }, 16);
    pin.track = track;
    return true;
  }

  function zoomPin(pin, deltaY) {
    if (!pin || pin.closed || pin.win.isDestroyed() || pin.track) return;
    const delta = Number(deltaY);
    if (!Number.isFinite(delta) || delta === 0) return;
    try {
      const bounds = pin.win.getBounds();
      const cursor = screen.getCursorScreenPoint();
      const next = Geo.zoomPinBounds({
        bounds,
        cursor,
        deltaY: delta,
        aspect: pin.aspect,
        minWidth: Geo.MIN_PIN_WIDTH,
        minHeight: Geo.MIN_PIN_HEIGHT,
        maxWidth: Geo.MAX_PIN_WIDTH
      });
      if (pinBoundsChanged(next, bounds)) {
        pin.win.setBounds(next);
        if (pin.thumbnail) {
          pin.thumbnail = false;
          pin.thumbnailBase = null;
          sendPinView(pin);
        }
        schedulePersistPins();
      }
    } catch (error) {
      console.error('[Pinloom] Pin zoom failed:', error);
    }
  }

  // ---------------------------------------------------------------------------
  // Portable mode switching
  // ---------------------------------------------------------------------------

  async function setPortableMode(enabled) {
    const want = Boolean(enabled);
    const currently = storage.layout.mode === 'portable';
    if (storage.portableForced) {
      // Forced by the portable build / --portable / env: the toggle
      // cannot change it, including in the not-writable fallback.
      if (want === currently && !storage.fallback) {
        return { ok: true, restarting: false, info: getUiInfo() };
      }
      return {
        ok: false,
        error: storage.fallback
          ? 'This portable copy could not write beside the app, so it is using the profile folder for now. Move Pinloom to a writable folder and restart it. Portable mode cannot be turned off here.'
          : 'Portable mode is set by this build or a command-line option. It cannot be changed here.'
      };
    }
    if (want === currently) {
      // Marker fallback: portable was requested but the folder was
      // not writable, so we run in profile mode. Turning portable
      // "off" must still remove the marker or the warning repeats
      // on every launch with no way out.
      if (!want && storage.fallback) {
        try { fs.rmSync(path.join(storage.baseDir, MARKER_FILE), { force: true }); } catch { /* ignore */ }
        storage.fallback = null;
        storage.markerExists = false;
        storage.requestedLayout = storage.profileLayout;
        afterSettingsChanged();
      }
      return { ok: true, restarting: false, info: getUiInfo() };
    }

    const profileLayout = storage.profileLayout;
    const markerPath = path.join(storage.baseDir, MARKER_FILE);
    const destinationLayout = want
      ? resolveLayout({
        userDataDir: profileLayout.dataDir,
        baseDir: storage.baseDir,
        defaultSaveDir: profileLayout.defaultSaveDir,
        portableForced: true,
        markerExists: true
      })
      : profileLayout;

    // Snapshot the destination before touching it. If anything
    // fails, the destination settings/history/pins go back exactly
    // as they were and the marker never changes: no silent loss,
    // no half-switched state.
    let snapshots = [];
    try {
      persistPinsNow();
      ensureWritableDir(destinationLayout.dataDir);
      snapshots = snapshotFiles([
        destinationLayout.settingsFile,
        destinationLayout.historyIndex,
        path.join(destinationLayout.dataDir, 'pins', 'state.json'),
        markerPath
      ]);

      // Destination settings win key-by-key; a save folder pointing
      // outside the destination is reset with a note (see
      // portable-switch.js).
      const destinationRaw = readJsonIfExists(destinationLayout.settingsFile).value;
      const { settings: mergedSettings, notes } = mergeSettingsForSwitch({
        current: settingsStore.get(),
        destinationRaw,
        destinationDataDir: destinationLayout.dataDir,
        destinationMode: destinationLayout.mode
      });
      const destinationSettings = new SettingsStore({ filePath: destinationLayout.settingsFile });
      destinationSettings.load();
      destinationSettings.save(mergedSettings);

      const destinationHistory = new HistoryStore(layoutForHistory(destinationLayout));
      destinationHistory.init();
      mergeHistoryStores(historyStore, destinationHistory, { strict: true });

      // Throws on any pin copy failure: switch stops here.
      mergePinSessions(storage.layout.dataDir, destinationLayout.dataDir);

      // Marker changes LAST, only after every copy succeeded.
      if (want) fs.writeFileSync(markerPath, 'Pinloom portable mode\n', 'utf8');
      else fs.rmSync(markerPath, { force: true });

      if (notes.length) console.warn(`[Pinloom] Portable mode switch: ${notes.join(' ')}`);
      persistPinsNow();
      setTimeout(() => {
        app.relaunch();
        app.exit(0);
      }, 650);
      return { ok: true, restarting: true, notes };
    } catch (error) {
      const rollbackErrors = restoreSnapshots(snapshots);
      console.error('[Pinloom] Portable mode switch failed:', error);
      if (rollbackErrors.length) {
        console.error('[Pinloom] Portable mode switch rollback problems:', rollbackErrors.join('; '));
      }
      return {
        ok: false,
        error: `Could not switch portable mode, so nothing was changed: ${error.message}`
      };
    }
  }

  // ---------------------------------------------------------------------------
  // Updates
  // ---------------------------------------------------------------------------

  function installReadyUpdate() {
    if (!updateService) return Promise.resolve({ ok: false, error: 'Updates are not available in this build.' });
    const ready = updateService.getDownloaded();
    if (!ready) return Promise.resolve({ ok: false, error: 'Download an update first.' });
    if (!fs.existsSync(ready.filePath)) {
      return Promise.resolve({ ok: false, error: 'The update file was moved or deleted. Download it again.' });
    }
    const runningPortable = storage.portableForced || storage.markerExists || storage.layout.mode === 'portable';
    if (runningPortable && ready.installKind === 'windows-installer') {
      return Promise.resolve({
        ok: false,
        error: 'This is a portable copy, so Pinloom will not run the Setup installer over it. Download the portable update from the releases page instead.'
      });
    }

    // Re-launch into the downloaded build. Used for AppImage and for the
    // Windows portable exe, which cannot be overwritten while it is running.
    if (ready.installKind === 'portable-relaunch' || ready.installKind === 'appimage-replace') {
      let execPath = ready.filePath;
      if (ready.installKind === 'appimage-replace') {
        const currentAppImage = process.env.APPIMAGE ? path.resolve(process.env.APPIMAGE) : null;
        if (!currentAppImage) {
          shell.showItemInFolder(ready.filePath);
          return Promise.resolve({
            ok: true,
            quitting: false,
            reveal: true,
            message: `This copy is not running from an AppImage. The update was downloaded to ${ready.filePath}.`
          });
        }
        const tempFile = path.join(path.dirname(currentAppImage), `.${path.basename(currentAppImage)}.update-${process.pid}`);
        try {
          fs.copyFileSync(ready.filePath, tempFile);
          fs.chmodSync(tempFile, 0o755);
          // Rename swaps the directory entry, so the running AppImage keeps its
          // old inode while the next launch starts the new file.
          fs.renameSync(tempFile, currentAppImage);
          execPath = currentAppImage;
        } catch (error) {
          try { fs.rmSync(tempFile, { force: true }); } catch { /* ignore */ }
          shell.showItemInFolder(ready.filePath);
          return Promise.resolve({
            ok: true,
            quitting: false,
            reveal: true,
            message: `Could not replace the AppImage in place: ${error.message}. The new version is saved as ${ready.filePath}; move it to a writable folder and run it.`
          });
        }
      }
      isQuitting = true;
      persistPinsNow();
      app.relaunch({ execPath, args: [] });
      setTimeout(() => app.exit(0), 700);
      return Promise.resolve({
        ok: true,
        quitting: true,
        message: ready.installKind === 'appimage-replace'
          ? 'The new AppImage replaced the old file. Pinloom is restarting with the update.'
          : 'Pinloom is restarting with the new portable app. You can move the new file from the updates folder to replace your old portable exe.'
      });
    }

    return (async () => {
      try {
        const openError = await shell.openPath(ready.filePath);
        if (openError) return { ok: false, error: `Could not open the downloaded file: ${openError}` };
      } catch (error) {
        return { ok: false, error: `Could not open the downloaded file: ${error.message}` };
      }

      if (ready.installKind === 'windows-installer') {
        setTimeout(quitApp, 1300);
        return { ok: true, quitting: true, message: 'The installer is open. Pinloom will close so the update can finish.' };
      }
      if (ready.installKind === 'macos-dmg') {
        setTimeout(quitApp, 3000);
        return {
          ok: true,
          quitting: true,
          message: 'The disk image is open. Drag Pinloom into Applications to replace the old copy. Pinloom will close in a moment to release the old app.'
        };
      }
      shell.showItemInFolder(ready.filePath);
      return {
        ok: true,
        quitting: false,
        reveal: true,
        message: `The update is saved as ${ready.filePath}. Open it from there to install the new version.`
      };
    })();
  }

  // ---------------------------------------------------------------------------
  // IPC
  // ---------------------------------------------------------------------------

  function registerIpc() {
    // Overlay capture flow.
    ipcMain.handle('overlay:get-data', (event) => {
      const overlay = getOverlayForSender(captureSession, event.sender);
      if (!overlay) return null;
      return {
        captureId: overlay.captureId,
        displayBounds: overlay.displayBounds,
        imageDataUrl: overlay.imageDataUrl,
        historyCount: captureSession.historyIds.length,
        cornerShape: cornerShape(),
        isFallbackSource: captureSession.overlays.size === 1 && overlay.displayId === captureSession.focusDisplayId
      };
    });
    ipcMain.handle('overlay:get-history-frame', (event, index) => {
      const session = captureSession;
      const overlay = getOverlayForSender(session, event.sender);
      if (!session || !overlay) return { ok: false, error: 'This capture is no longer active.' };
      const slot = Number(index);
      if (!Number.isInteger(slot) || slot < 1 || slot > session.historyIds.length) {
        return { ok: false, error: 'That earlier snip is not available.' };
      }
      const id = session.historyIds[slot - 1];
      try {
        if (!historyStore) throw new Error('History is not available.');
        const buffer = fs.readFileSync(historyStore.imagePath(id));
        const entry = historyStore.list().find((item) => item.id === id) || {};
        return {
          ok: true,
          index: slot,
          dataUrl: `data:image/png;base64,${buffer.toString('base64')}`,
          width: entry.width || 0,
          height: entry.height || 0,
          createdAt: entry.createdAt || null
        };
      } catch (error) {
        return { ok: false, error: 'That earlier snip is no longer on disk.' };
      }
    });
    ipcMain.handle('overlay:copy-text', async (event, text) => {
      const overlay = getOverlayForSender(captureSession, event.sender);
      if (!overlay) return { ok: false, error: 'This capture is no longer active.' };
      if (typeof text !== 'string' || !text || text.length > 200) return { ok: false, error: 'There is no colour value to copy.' };
      try {
        await clipboard.writeText(text);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: `Could not copy the colour value: ${error.message}` };
      }
    });
    ipcMain.on('overlay:ready', (event) => {
      if (captureSession) presentOverlay(captureSession, event.sender.id);
    });
    ipcMain.on('capture:cancel', (event) => {
      const overlay = getOverlayForSender(captureSession, event.sender);
      if (overlay) closeOverlaysNow();
    });
    ipcMain.on('capture:done', (event, captureId) => {
      const overlay = getOverlayForSender(captureSession, event.sender);
      if (overlay && overlay.captureId === captureId) finishCapture(captureSession);
    });
    ipcMain.handle('capture:commit', handleCaptureCommit);

    // Gallery and settings.
    ipcMain.handle('ui:get-info', () => getUiInfo());
    ipcMain.on('ui:capture', () => runSafely(startCapture));
    ipcMain.on('ui:open-settings', () => showSettingsWindow());
    ipcMain.on('ui:open-history', () => showGalleryWindow());
    ipcMain.on('ui:view-changed', (_event, view) => {
      // Renderer reports the settings popup opening/closing so a
      // capture started from it restores the same state.
      settingsPopupOpen = view === 'settings';
    });

    ipcMain.handle('history:list', () => {
      if (!historyReady) return { entries: [], error: 'History is not available.' };
      return historyListPayload();
    });
    ipcMain.handle('history:copy', async (_event, id) => {
      try {
        const png = readHistoryFile(id, 'image');
        const image = nativeImage.createFromBuffer(png);
        if (image.isEmpty()) throw new Error('The image file is damaged.');
        await writeClipboardPng(png);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: `Could not copy this capture: ${error.message}` };
      }
    });
    ipcMain.handle('history:pin', (_event, id) => {
      try {
        const png = readHistoryFile(id, 'image');
        const image = nativeImage.createFromBuffer(png);
        if (image.isEmpty()) throw new Error('The image file is damaged.');
        const pin = createPinFromImage(image, { desired: null, source: 'history' });
        return { ok: true, pinId: pin.id };
      } catch (error) {
        return { ok: false, error: `Could not pin this capture: ${error.message}` };
      }
    });
    ipcMain.handle('history:save-as', async (_event, id) => {
      try {
        const png = readHistoryFile(id, 'image');
        const savedPath = await saveImageWithDialog(png, {
          parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
        });
        if (!savedPath) return { ok: false, canceled: true };
        return { ok: true, path: savedPath };
      } catch (error) {
        return { ok: false, error: `Could not save this capture: ${error.message}` };
      }
    });
    ipcMain.handle('history:delete', (_event, id) => {
      try {
        if (!historyStore) throw new Error('History is not available.');
        historyStore.remove(id);
        broadcastHistoryChanged();
        return { ok: true };
      } catch (error) {
        return { ok: false, error: `Could not delete this capture: ${error.message}` };
      }
    });
    ipcMain.handle('history:toggle-favorite', (_event, id) => {
      try {
        if (!historyStore) throw new Error('History is not available.');
        const entry = historyStore.list().find((item) => item.id === id);
        if (!entry) return { ok: false, error: 'That capture is no longer in history.' };
        historyStore.setFavorite(id, !entry.favorite);
        broadcastHistoryChanged();
        return { ok: true, favorite: !entry.favorite };
      } catch (error) {
        return { ok: false, error: `Could not update the favorite: ${error.message}` };
      }
    });
    ipcMain.handle('history:reveal', (_event, id) => {
      try {
        const file = historyStore.imagePath(id);
        if (!fs.existsSync(file)) return { ok: false, error: 'That capture file is missing.' };
        shell.showItemInFolder(file);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: `Could not show the file: ${error.message}` };
      }
    });
    ipcMain.handle('history:open', async (_event, id) => {
      try {
        const file = historyStore.imagePath(id);
        if (!fs.existsSync(file)) return { ok: false, error: 'That capture file is missing.' };
        const error = await shell.openPath(file);
        return error ? { ok: false, error } : { ok: true };
      } catch (error) {
        return { ok: false, error: `Could not open this capture: ${error.message}` };
      }
    });
    ipcMain.handle('history:pin-from-file', () => pinImageFromFileDialog());
    ipcMain.handle('history:clear', () => {
      try {
        if (!historyStore) throw new Error('History is not available.');
        const removed = historyStore.clear();
        broadcastHistoryChanged();
        return { ok: true, removed };
      } catch (error) {
        return { ok: false, error: `Could not clear history: ${error.message}` };
      }
    });

    ipcMain.handle('settings:set-hotkey', (_event, payload) => {
      if (typeof payload === 'string' || payload === undefined) return changeHotkey(payload);
      const data = payload && typeof payload === 'object' ? payload : {};
      const action = data.action || 'capture';
      if (action === 'capture') return changeHotkey(data.hotkey);
      return changeExtraHotkey(action, data.hotkey);
    });
    ipcMain.handle('settings:set-restore-pins', (_event, enabled) => {
      try {
        settingsStore.save({ restorePins: Boolean(enabled) });
        persistPinsNow();
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not save the setting: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:set-start-on-login', (_event, enabled) => setStartOnLogin(Boolean(enabled)));
    ipcMain.handle('settings:choose-save-folder', async () => {
      const info = getUiInfo();
      try {
        const options = {
          title: 'Choose save folder',
          defaultPath: info.effectiveSaveFolder,
          properties: ['openDirectory', 'createDirectory']
        };
        const result = mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showOpenDialog(mainWindow, options)
          : await dialog.showOpenDialog(options);
        if (result.canceled || !result.filePaths.length) {
          return { ok: false, canceled: true, info: getUiInfo() };
        }
        const chosen = result.filePaths[0];
        ensureWritableDir(chosen);
        settingsStore.save({ saveFolder: chosen });
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not use that folder: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:reset-save-folder', () => {
      try {
        settingsStore.save({ saveFolder: '' });
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not reset the save folder: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:set-portable-mode', (_event, enabled) => setPortableMode(enabled));
    ipcMain.handle('settings:set-theme', (_event, theme) => {
      try {
        settingsStore.save({ theme: normalizeTheme(theme) });
        applyThemePreference();
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not save the theme: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:set-capture-delay', (_event, seconds) => {
      try {
        settingsStore.save({ captureDelay: normalizeCaptureDelay(seconds) });
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not save the capture delay: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:set-tray-icon', (_event, enabled) => {
      try {
        settingsStore.save({ showTrayIcon: Boolean(enabled) });
        // Controller applies it exactly once: off destroys and latches,
        // on creates a single icon. Nothing else recreates it.
        syncTrayIcon();
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not save the tray setting: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:set-history-view', (_event, view) => {
      try {
        settingsStore.save({ historyView: normalizeHistoryView(view) });
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not save the view: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:set-corner-shape', (_event, shape) => {
      try {
        settingsStore.save({ cornerShape: normalizeCornerShape(shape) });
        broadcastPinCornerShape();
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not save the corner shape: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:set-capture-flash', (_event, enabled) => {
      try {
        settingsStore.save({ captureFlash: Boolean(enabled) });
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not save the flash setting: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:set-theme-style', (_event, style) => {
      try {
        settingsStore.save({ themeStyle: normalizeThemeStyle(style) });
        applyThemePreference();
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not save the style: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:set-screenshot-name', (_event, template) => {
      try {
        settingsStore.save({ screenshotNameTemplate: normalizeScreenshotNameTemplate(template) });
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not save the screenshot name: ${error.message}`, info: getUiInfo() };
      }
    });
    ipcMain.handle('settings:set-interface-size', (_event, size) => {
      try {
        settingsStore.save({ interfaceSize: normalizeInterfaceSize(size) });
        afterSettingsChanged();
        return { ok: true, info: getUiInfo() };
      } catch (error) {
        return { ok: false, error: `Could not save the interface size: ${error.message}`, info: getUiInfo() };
      }
    });
    // Info popup links: exact allowlist only, never arbitrary URLs.
    ipcMain.handle('ui:open-external', async (_event, key) => {
      const urls = {
        github: 'https://github.com/Makerxm800/Pinloom',
        releases: RELEASES_PAGE_URL,
        latest: `${RELEASES_PAGE_URL}/latest`
      };
      const url = urls[key];
      if (!url) return { ok: false, error: 'Unknown link.' };
      try {
        await shell.openExternal(url);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: `Could not open the link: ${error.message}` };
      }
    });
    ipcMain.handle('settings:open-save-folder', async () => {
      const folder = getUiInfo().effectiveSaveFolder;
      try {
        fs.mkdirSync(folder, { recursive: true });
        const error = await shell.openPath(folder);
        return error ? { ok: false, error } : { ok: true };
      } catch (error) {
        return { ok: false, error: error.message };
      }
    });
    ipcMain.on('capture:cancel-countdown', () => cancelCaptureCountdown());

    // Stable release updates. Network access only happens from these handlers.
    ipcMain.handle('updates:check', () => {
      if (!updateService) return { ok: false, error: 'Updates are not available in this build.' };
      return updateService.check();
    });
    ipcMain.handle('updates:download', () => {
      if (!updateService) return { ok: false, error: 'Updates are not available in this build.' };
      return updateService.download();
    });
    ipcMain.handle('updates:cancel', () => ({ ok: Boolean(updateService && updateService.cancel()) }));
    ipcMain.handle('updates:open-release', async () => {
      const check = updateService ? updateService.lastCheck : null;
      const rawUrl = check && check.release ? check.release.htmlUrl : RELEASES_PAGE_URL;
      const url = typeof rawUrl === 'string' && rawUrl.startsWith(`${RELEASES_PAGE_URL}/`) || rawUrl === RELEASES_PAGE_URL
        ? rawUrl
        : RELEASES_PAGE_URL;
      try {
        await shell.openExternal(url);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: `Could not open the release page: ${error.message}` };
      }
    });
    ipcMain.handle('updates:install', () => installReadyUpdate());

    // Pins.
    ipcMain.handle('pin:get-state', (event) => {
      const pin = getPinForSender(event.sender);
      return pin ? getPinState(pin) : null;
    });
    ipcMain.handle('pin:group-info', (event) => {
      const pin = getPinForSender(event.sender);
      if (!pin) return { ok: false, error: 'This pin is no longer available.' };
      return { ok: true, ...getPinGroupInfo(pin) };
    });
    ipcMain.handle('pin:group-set', (event, payload) => {
      const pin = getPinForSender(event.sender);
      if (!pin) return { ok: false, error: 'This pin is no longer available.' };
      const data = payload && typeof payload === 'object' ? payload : {};
      return setPinGroup(pin, data.action, data.groupId);
    });
    ipcMain.handle('pin:group-close', (event) => {
      const pin = getPinForSender(event.sender);
      return { ok: closePinGroup(pin) };
    });
    ipcMain.handle('pin:rotate', (event, direction) => {
      const pin = getPinForSender(event.sender);
      const transform = rotatePin(pin, direction);
      return { ok: Boolean(transform), transform };
    });
    ipcMain.handle('pin:flip', (event, axis) => {
      const pin = getPinForSender(event.sender);
      const transform = flipPin(pin, axis);
      return { ok: Boolean(transform), transform };
    });
    ipcMain.handle('pin:toggle-thumbnail', (event) => {
      const pin = getPinForSender(event.sender);
      const view = togglePinThumbnail(pin);
      return { ok: Boolean(view), view };
    });
    ipcMain.handle('pin:toggle-click-through', (event) => {
      const pin = getPinForSender(event.sender);
      const view = togglePinClickThrough(pin);
      return { ok: Boolean(view), view, hint: view && view.clickThrough ? 'This pin now lets clicks pass through. Turn it off from the tray menu (Stop click-through pins).' : '' };
    });
    ipcMain.handle('pin:ocr', async (event) => {
      const pin = getPinForSender(event.sender);
      if (!pin) return { ok: false, error: 'This pin is no longer available.' };
      const png = pinPngForRecognition(pin);
      if (!png) return { ok: false, error: 'Text recognition works on image and GIF pins.' };
      if (!recognition) return { ok: false, error: 'Text recognition is not available in this build.' };
      return recognition.recognizeText(png);
    });
    ipcMain.handle('pin:scan-codes', async (event) => {
      const pin = getPinForSender(event.sender);
      if (!pin) return { ok: false, error: 'This pin is no longer available.' };
      const png = pinPngForRecognition(pin);
      if (!png) return { ok: false, error: 'Code scanning works on image and GIF pins.' };
      if (!recognition) return { ok: false, error: 'Code scanning is not available in this build.' };
      return recognition.decodeCodes(png);
    });
    ipcMain.handle('pin:open-external', async (_event, url) => {
      if (typeof url !== 'string' || url.length > 2048 || !/^(https?:|mailto:)/i.test(url)) {
        return { ok: false, error: 'That link cannot be opened.' };
      }
      try { await shell.openExternal(url); return { ok: true }; }
      catch (error) { return { ok: false, error: error.message }; }
    });
    ipcMain.handle('pin:copy-text', async (_event, text) => {
      if (typeof text !== 'string' || !text || text.length > 500000) {
        return { ok: false, error: 'There is nothing to copy.' };
      }
      try {
        await clipboard.writeText(text);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: `Could not copy the text: ${error.message}` };
      }
    });
    ipcMain.handle('pin:pin-text', (event, text) => {
      const pin = getPinForSender(event.sender);
      if (!pin) return { ok: false, error: 'This pin is no longer available.' };
      try {
        const created = createPinFromText(text, { source: 'clipboard' });
        return { ok: true, pinId: created.id };
      } catch (error) {
        return { ok: false, error: error.message };
      }
    });
    ipcMain.handle('pin:drag-start', (event) => {
      const pin = getPinForSender(event.sender);
      return { ok: startPinDrag(pin) };
    });
    ipcMain.on('pin:drag-end', (event) => {
      const pin = getPinForSender(event.sender);
      if (pin) stopPinTracking(pin);
    });
    ipcMain.handle('pin:resize-start', (event, direction) => {
      const pin = getPinForSender(event.sender);
      return { ok: startPinResize(pin, direction) };
    });
    ipcMain.on('pin:resize-end', (event) => {
      const pin = getPinForSender(event.sender);
      if (pin) stopPinTracking(pin);
    });
    ipcMain.on('pin:zoom', (event, deltaY) => {
      zoomPin(getPinForSender(event.sender), deltaY);
    });
    ipcMain.on('pin:nudge', (event, payload) => {
      const pin = getPinForSender(event.sender);
      if (!pin || pin.closed || pin.win.isDestroyed() || pin.track) return;
      const dx = Number(payload && payload.dx);
      const dy = Number(payload && payload.dy);
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) > 20 || Math.abs(dy) > 20 || (!dx && !dy)) return;
      for (const member of PinGroups.groupMembers(pins.values(), pin)) {
        if (!member || member.closed || member.win.isDestroyed()) continue;
        const bounds = member.win.getBounds();
        member.win.setBounds(Geo.translateBounds(bounds, dx, dy));
        if (member.thumbnail && member.thumbnailBase) {
          member.thumbnailBase = Geo.translateBounds(member.thumbnailBase, dx, dy);
        }
      }
      schedulePersistPins();
    });
    ipcMain.on('pin:opacity', (event, value) => {
      const pin = getPinForSender(event.sender);
      if (!pin) return;
      const numeric = Number(value);
      if (Number.isFinite(numeric)) {
        pin.opacity = Geo.clamp(numeric, 0.3, 1);
        schedulePersistPins();
      }
    });
    ipcMain.on('pin:close', (event) => {
      const pin = getPinForSender(event.sender);
      if (pin && !pin.win.isDestroyed()) pin.win.close();
    });
    ipcMain.on('pin:close-all', () => {
      runSafely(closeAllPins);
    });
  }

  // ---------------------------------------------------------------------------
  // App lifecycle
  // ---------------------------------------------------------------------------

  async function onReady() {
    if (process.platform === 'darwin' && app.dock) app.dock.hide();
    configureApplicationMenu();

    try {
      session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    } catch (error) {
      console.warn('[Pinloom] Could not set permission handler:', error.message);
    }

    // Reject navigation and new windows from every renderer.
    app.on('web-contents-created', (_event, contents) => {
      contents.setWindowOpenHandler(() => ({ action: 'deny' }));
      contents.on('will-navigate', (event) => event.preventDefault());
      contents.on('will-attach-webview', (event) => event.preventDefault());
    });

    settingsStore = new SettingsStore({ filePath: storage.layout.settingsFile });
    const currentSettings = settingsStore.load();

    // Refresh the login entry on every start when it is enabled, so
    // moving a portable exe/AppImage does not leave start-on-login
    // pointing at the old location while Settings says it is on.
    if (currentSettings.startOnLogin && app.isPackaged) {
      applyStartOnLogin(true).then((result) => {
        if (!result.ok) console.warn(`[Pinloom] Start on login could not be refreshed: ${result.error}`);
      }).catch((error) => console.warn('[Pinloom] Start on login refresh failed:', error.message));
    }

    historyStore = new HistoryStore(layoutForHistory(storage.layout));
    try {
      historyStore.init();
      historyReady = true;
    } catch (error) {
      historyReady = false;
      console.error('[Pinloom] History could not be opened:', error);
    }

    pinSession = new PinSessionStore({ dir: path.join(storage.layout.dataDir, 'pins') });
    try {
      recognition = createRecognitionService({
        dataDir: storage.layout.dataDir,
        appRoot: ROOT_DIR,
        resourcesPath: process.resourcesPath,
        isPackaged: app.isPackaged
      });
    } catch (error) {
      recognition = null;
      console.warn('[Pinloom] Text and code recognition is not available:', error.message);
    }

    updateService = new UpdateService({
      currentVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      // Any portable signal counts: portable exe, --portable, env,
      // or the portable.txt marker. A portable copy only ever gets
      // the Portable update asset, never the Setup installer.
      portable: process.platform === 'win32' && Boolean(
        storage.portableForced
        || storage.markerExists
        || storage.layout.mode === 'portable'
        || process.env.PORTABLE_EXECUTABLE_FILE
        || process.env.PORTABLE_EXECUTABLE_DIR
      ),
      appImage: process.platform === 'linux' && Boolean(process.env.APPIMAGE),
      updatesDir: path.join(storage.layout.dataDir, 'updates'),
      fetchImpl: (...args) => fetch(...args),
      onProgress: (progress) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('updates:progress', progress);
        }
      }
    });

    applyThemePreference();
    nativeTheme.on('updated', () => {
      // Device theme follows the OS live, no restart.
      applyThemePreference();
      broadcastInfo();
    });

    registerIpc();
    syncTrayIcon();
    if (!trayController.tray && !runningCli && !STARTUP_FLAGS.has('--screenshot') && !STARTUP_FLAGS.has('--paste')) {
      // Tray off or creation failed: never run invisible with no way in.
      showGalleryWindow();
    }

    const initialRegistration = registerHotkey(currentSettings.hotkey, { initial: true });
    if (!initialRegistration) {
      console.warn(`[Pinloom] ${hotkeyError}`);
    }
    applySavedExtraHotkeys();
    if (!runningCli) restoreSavedPins();

    if (storage.fallback) {
      console.warn(`[Pinloom] Portable folder is not writable, using the profile folder instead: ${storage.fallback.message}`);
      setTimeout(() => {
        runSafely(async () => {
          await showMessageBox({
            type: 'warning',
            title: 'Portable mode is not available',
            message: 'Pinloom could not write to the folder beside the app.',
            detail: `Pinloom will use the normal profile folder for now.\n\n${storage.fallback.message}`
          });
        });
      }, 350);
    }

    if (runningCli) {
      setTimeout(() => runSafely(() => runCliRegion(process.argv)), 300);
    } else if (STARTUP_FLAGS.has('--screenshot')) {
      setTimeout(() => runSafely(startCapture), 350);
    } else if (STARTUP_FLAGS.has('--paste')) {
      setTimeout(() => runSafely(pasteClipboard), 300);
    } else if (STARTUP_FLAGS.has('--settings')) {
      showSettingsWindow();
    } else if (STARTUP_FLAGS.has('--history')) {
      showGalleryWindow();
    } else if (!initialRegistration) {
      // Explain why the hotkey is inactive instead of failing silently.
      showSettingsWindow();
    }
  }

  app.whenReady().then(onReady).catch((error) => {
    console.error('[Pinloom] Startup failed:', error);
    dialog.showErrorBox('Pinloom could not start', String(error && error.stack ? error.stack : error));
    app.exit(1);
  });

  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--region')) runSafely(() => runCliRegion(argv));
    else if (argv.includes('--screenshot')) runSafely(startCapture);
    else if (argv.includes('--paste')) runSafely(pasteClipboard);
    else if (argv.includes('--settings')) showSettingsWindow();
    else runSafely(showGalleryWindow);
  });

  app.on('activate', () => {
    if (!captureSession) showGalleryWindow();
  });

  app.on('window-all-closed', () => {
    // Tray app: keep running without windows.
  });

  app.on('before-quit', () => {
    isQuitting = true;
    for (const pin of pins.values()) stopPinTracking(pin);
    persistPinsNow();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (recognition) {
      try { recognition.dispose(); } catch { /* ignore */ }
      recognition = null;
    }
    trayController.destroy();
  });

  process.on('uncaughtException', (error) => {
    console.error('[Pinloom] Uncaught exception:', error);
  });
  process.on('unhandledRejection', (error) => {
    console.error('[Pinloom] Unhandled rejection:', error);
  });
}
