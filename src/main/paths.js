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
  return Boolean(env.PORTABLE_EXECUTABLE_DIR)
    || Boolean(env.PORTABLE_EXECUTABLE_FILE)
    || env.PINLOOM_PORTABLE === '1'
    || argv.includes('--portable');
}

/**
 * Chromium auxiliary folders. In portable mode every one of these is
 * explicitly redirected under Pinloom-data so session data, logs and
 * crash dumps cannot drift into the user profile.
 */
function portableAuxPaths(dataDir) {
  return {
    userData: dataDir,
    sessionData: path.join(dataDir, 'session'),
    logs: path.join(dataDir, 'logs'),
    crashDumps: path.join(dataDir, 'crash-dumps')
  };
}

function defaultInstanceLockPath({ env = process.env, tmpDir, userName = '' } = {}) {
  if (env.PINLOOM_INSTANCE_LOCK_PATH) return path.resolve(env.PINLOOM_INSTANCE_LOCK_PATH);
  const safeUser = String(userName || 'user').replace(/[^A-Za-z0-9._-]+/g, '_') || 'user';
  return path.join(tmpDir, `pinloom-${safeUser}.instance.lock`);
}

function pidIsAlive(pid, killImpl = process.kill) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    killImpl(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return Boolean(error && error.code === 'EPERM');
  }
}

/**
 * Cross-mode single-instance guard. Electron's own lock is scoped to
 * the userData folder, so a portable copy (Pinloom-data) and an
 * installed copy (profile) could otherwise run at the same time and
 * fight over the global hotkeys. This small lock file lives in the
 * OS temp folder — never in the profile — and records the owner pid
 * and storage mode. A stale lock (dead pid) is taken over.
 */
function acquireInstanceLock({ lockPath, mode, pid = process.pid, fsImpl = fs, killImpl = process.kill }) {
  fsImpl.mkdirSync(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fsImpl.openSync(lockPath, 'wx');
      try {
        fsImpl.writeFileSync(fd, `${JSON.stringify({ pid, mode })}\n`, 'utf8');
      } finally {
        fsImpl.closeSync(fd);
      }
      let released = false;
      return {
        acquired: true,
        lockPath,
        release() {
          if (released) return;
          released = true;
          try {
            const raw = fsImpl.readFileSync(lockPath, 'utf8');
            const owner = JSON.parse(raw);
            if (owner && owner.pid === pid) fsImpl.rmSync(lockPath, { force: true });
          } catch { /* already gone or replaced */ }
        }
      };
    } catch (error) {
      if (!error || error.code !== 'EEXIST') throw error;
      let owner = null;
      try {
        owner = JSON.parse(fsImpl.readFileSync(lockPath, 'utf8'));
      } catch { /* unreadable lock counts as stale */ }
      if (owner && owner.pid !== pid && pidIsAlive(owner.pid, killImpl)) {
        return { acquired: false, lockPath, owner, release() {} };
      }
      // Stale lock from a crashed/killed copy: take it over.
      try { fsImpl.rmSync(lockPath, { force: true }); } catch { /* retry below */ }
    }
  }
  return { acquired: false, lockPath, owner: null, release() {} };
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
  portableAuxPaths,
  defaultInstanceLockPath,
  pidIsAlive,
  acquireInstanceLock,
  resolveLayout,
  ensureWritableDir,
  getLinuxAutostartPath,
  quoteDesktopExec,
  buildLinuxAutostartEntry
};
