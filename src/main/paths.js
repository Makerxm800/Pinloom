'use strict';

/**
 * Path and portable-mode helpers. This module has no Electron dependency so it
 * can be unit-tested on any platform.
 */

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const APP_NAME = 'Pinloom';
const DATA_FOLDER_NAME = 'Pinloom-data';
const MARKER_FILE = 'portable.txt';

function getPortableBaseDir({ isPackaged, execPath, appPath, env = process.env, platform = process.platform }) {
  // electron-builder's portable target sets PORTABLE_EXECUTABLE_DIR to the
  // folder that holds the portable .exe (not the temporary unpack folder).
  if (env.PORTABLE_EXECUTABLE_DIR) return path.resolve(env.PORTABLE_EXECUTABLE_DIR);
  // An AppImage mounts itself read-only, so "beside the app" means beside the
  // .AppImage file.
  if (env.APPIMAGE) return path.dirname(path.resolve(env.APPIMAGE));
  if (isPackaged) {
    if (platform === 'darwin') {
      // .../Pinloom.app/Contents/MacOS/Pinloom -> folder that contains Pinloom.app
      return path.resolve(path.dirname(execPath), '..', '..', '..');
    }
    return path.dirname(path.resolve(execPath));
  }
  // Development: electron . runs from node_modules/electron/dist, so use the
  // project root instead.
  return path.resolve(appPath);
}

function isForcedPortable(env = process.env, argv = []) {
  return Boolean(env.PORTABLE_EXECUTABLE_DIR) || env.PINLOOM_PORTABLE === '1' || argv.includes('--portable');
}

function resolveLayout({ userDataDir, baseDir, defaultSaveDir, portableForced = false, markerExists = false }) {
  const portable = Boolean(portableForced || markerExists);
  const dataDir = portable ? path.join(baseDir, DATA_FOLDER_NAME) : userDataDir;
  const historyDir = path.join(dataDir, 'history');
  return {
    mode: portable ? 'portable' : 'profile',
    baseDir,
    markerPath: path.join(baseDir, MARKER_FILE),
    dataDir,
    settingsFile: path.join(dataDir, 'settings.json'),
    historyDir,
    historyIndex: path.join(historyDir, 'index.json'),
    historyImagesDir: path.join(historyDir, 'images'),
    historyThumbsDir: path.join(historyDir, 'thumbs'),
    defaultSaveDir: portable ? path.join(dataDir, 'saves') : defaultSaveDir
  };
}

function ensureWritableDir(dir, fsImpl = fs) {
  fsImpl.mkdirSync(dir, { recursive: true });
  const probe = path.join(dir, `.pinloom-write-test-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  fsImpl.writeFileSync(probe, 'ok');
  fsImpl.unlinkSync(probe);
  return dir;
}

function getLinuxAutostartPath({ env = process.env, homeDir }) {
  const configHome = env.XDG_CONFIG_HOME || path.join(homeDir, '.config');
  return path.join(configHome, 'autostart', 'pinloom.desktop');
}

function quoteDesktopExec(filePath) {
  // Desktop Entry spec: reserve characters inside double quotes with a backslash.
  return `"${String(filePath).replace(/(["`$\\])/g, '\\$1')}"`;
}

function buildLinuxAutostartEntry({ execPath }) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=Pinloom',
    'Comment=Pinloom screenshot and screen-pin tool',
    `Exec=${quoteDesktopExec(execPath)}`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    ''
  ].join('\n');
}

module.exports = {
  APP_NAME,
  DATA_FOLDER_NAME,
  MARKER_FILE,
  getPortableBaseDir,
  isForcedPortable,
  resolveLayout,
  ensureWritableDir,
  getLinuxAutostartPath,
  quoteDesktopExec,
  buildLinuxAutostartEntry
};
