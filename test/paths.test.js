'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  DATA_FOLDER_NAME,
  MARKER_FILE,
  getPortableBaseDir,
  isForcedPortable,
  resolveLayout,
  ensureWritableDir,
  getLinuxAutostartPath,
  quoteDesktopExec,
  buildLinuxAutostartEntry
} = require('../src/main/paths');

function tempDir(t, prefix = 'pinloom-paths-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('getPortableBaseDir uses the electron-builder portable folder', () => {
  const tmp = path.join(os.tmpdir(), 'pinloom-base-portable');
  const base = getPortableBaseDir({
    isPackaged: true,
    execPath: path.join(tmp, 'Temp', 'Pinloom.exe'),
    appPath: path.join(tmp, 'Temp', 'resources', 'app.asar'),
    env: { PORTABLE_EXECUTABLE_DIR: path.join(tmp, 'USB', 'Pinloom') },
    platform: 'win32'
  });
  assert.equal(base, path.join(tmp, 'USB', 'Pinloom'));
});

test('getPortableBaseDir uses the folder that holds an AppImage', () => {
  const appImage = path.join(os.tmpdir(), 'apps', 'Pinloom-1.0.0.AppImage');
  const base = getPortableBaseDir({
    isPackaged: true,
    execPath: '/tmp/.mount_Pinloom/usr/bin/pinloom',
    appPath: '/tmp/.mount_Pinloom/resources/app.asar',
    env: { APPIMAGE: appImage },
    platform: 'linux'
  });
  assert.equal(base, path.dirname(appImage));
});

test('getPortableBaseDir uses the folder next to a packaged executable', () => {
  const execDir = path.join(os.tmpdir(), 'Program Files', 'Pinloom');
  const base = getPortableBaseDir({
    isPackaged: true,
    execPath: path.join(execDir, 'Pinloom.exe'),
    appPath: path.join(execDir, 'resources', 'app.asar'),
    env: {},
    platform: 'win32'
  });
  assert.equal(base, execDir);
});

test('getPortableBaseDir on macOS uses the folder that contains Pinloom.app', () => {
  const applications = path.join(os.tmpdir(), 'Applications');
  const execPath = path.join(applications, 'Pinloom.app', 'Contents', 'MacOS', 'Pinloom');
  const base = getPortableBaseDir({
    isPackaged: true,
    execPath,
    appPath: path.join(applications, 'Pinloom.app', 'Contents', 'Resources', 'app.asar'),
    env: {},
    platform: 'darwin'
  });
  assert.equal(base, applications);
});

test('getPortableBaseDir in development uses the project folder, not node_modules', () => {
  const project = path.join(os.tmpdir(), 'Pinloom-project');
  const base = getPortableBaseDir({
    isPackaged: false,
    execPath: path.join(project, 'node_modules', 'electron', 'dist', 'electron'),
    appPath: project,
    env: {},
    platform: 'linux'
  });
  assert.equal(base, project);
});

test('isForcedPortable recognizes the portable build folder, env and --portable flag', () => {
  assert.equal(isForcedPortable({}, []), false);
  assert.equal(isForcedPortable({ PINLOOM_PORTABLE: '1' }, []), true);
  assert.equal(isForcedPortable({ PINLOOM_PORTABLE: '0' }, []), false);
  assert.equal(isForcedPortable({ PORTABLE_EXECUTABLE_DIR: '/media/usb/Pinloom' }, []), true);
  assert.equal(isForcedPortable({}, ['electron', '.', '--portable']), true);
  assert.equal(isForcedPortable({}, ['Pinloom.exe', '--history']), false);
});

test('resolveLayout uses the profile folder when portable mode is off', () => {
  const root = path.join(os.tmpdir(), 'pinloom-layout-profile');
  const userDataDir = path.join(root, 'profile');
  const baseDir = path.join(root, 'app');
  const defaultSaveDir = path.join(root, 'Pictures', 'Pinloom');
  const layout = resolveLayout({ userDataDir, baseDir, defaultSaveDir, portableForced: false, markerExists: false });
  assert.equal(layout.mode, 'profile');
  assert.equal(layout.dataDir, userDataDir);
  assert.equal(layout.settingsFile, path.join(userDataDir, 'settings.json'));
  assert.equal(layout.historyDir, path.join(userDataDir, 'history'));
  assert.equal(layout.historyIndex, path.join(userDataDir, 'history', 'index.json'));
  assert.equal(layout.historyImagesDir, path.join(userDataDir, 'history', 'images'));
  assert.equal(layout.historyThumbsDir, path.join(userDataDir, 'history', 'thumbs'));
  assert.equal(layout.defaultSaveDir, defaultSaveDir);
  assert.equal(layout.markerPath, path.join(baseDir, MARKER_FILE));
});

test('resolveLayout uses Pinloom-data beside the app when portable.txt exists', () => {
  const root = path.join(os.tmpdir(), 'pinloom-layout-marker');
  const baseDir = path.join(root, 'usb', 'Pinloom');
  const layout = resolveLayout({
    userDataDir: path.join(root, 'profile'),
    baseDir,
    defaultSaveDir: path.join(root, 'Pictures', 'Pinloom'),
    portableForced: false,
    markerExists: true
  });
  const dataDir = path.join(baseDir, DATA_FOLDER_NAME);
  assert.equal(layout.mode, 'portable');
  assert.equal(layout.dataDir, dataDir);
  assert.equal(layout.settingsFile, path.join(dataDir, 'settings.json'));
  assert.equal(layout.historyDir, path.join(dataDir, 'history'));
  assert.equal(layout.defaultSaveDir, path.join(dataDir, 'saves'));
  assert.equal(layout.markerPath, path.join(baseDir, MARKER_FILE));
});

test('resolveLayout forces portable storage when requested', () => {
  const baseDir = path.join(os.tmpdir(), 'pinloom-forced');
  const layout = resolveLayout({
    userDataDir: path.join(os.tmpdir(), 'pinloom-profile-ignored'),
    baseDir,
    defaultSaveDir: path.join(os.tmpdir(), 'Pictures'),
    portableForced: true,
    markerExists: false
  });
  assert.equal(layout.mode, 'portable');
  assert.equal(layout.dataDir, path.join(baseDir, DATA_FOLDER_NAME));
});

test('ensureWritableDir creates a folder, cleans its probe file, and reports failures', (t) => {
  const root = tempDir(t);
  const target = path.join(root, 'a', 'b', 'Pinloom-data');
  assert.equal(ensureWritableDir(target), target);
  assert.deepEqual(fs.readdirSync(target), []);

  const blocker = path.join(root, 'not-a-folder');
  fs.writeFileSync(blocker, 'x');
  assert.throws(() => ensureWritableDir(blocker));
});

test('getLinuxAutostartPath follows XDG_CONFIG_HOME or the home folder', () => {
  assert.equal(
    getLinuxAutostartPath({ env: {}, homeDir: path.join(os.tmpdir(), 'home', 'sam') }),
    path.join(os.tmpdir(), 'home', 'sam', '.config', 'autostart', 'pinloom.desktop')
  );
  assert.equal(
    getLinuxAutostartPath({ env: { XDG_CONFIG_HOME: path.join(os.tmpdir(), 'xdg') }, homeDir: '/home/ignored' }),
    path.join(os.tmpdir(), 'xdg', 'autostart', 'pinloom.desktop')
  );
});

test('desktop entries quote paths with spaces and reserved characters', () => {
  assert.equal(quoteDesktopExec('/opt/Snap Pin/Pinloom'), '"/opt/Snap Pin/Pinloom"');
  assert.equal(quoteDesktopExec('/tmp/a$b/Pinloom'), '"/tmp/a\\$b/Pinloom"');
  const entry = buildLinuxAutostartEntry({ execPath: '/home/sam/Apps/Snap Pin.AppImage' });
  assert.match(entry, /^\[Desktop Entry\]/);
  assert.match(entry, /^Type=Application$/m);
  assert.match(entry, /^Name=Pinloom$/m);
  assert.match(entry, /^Exec="\/home\/sam\/Apps\/Snap Pin\.AppImage"$/m);
  assert.match(entry, /^Terminal=false$/m);
  assert.ok(entry.endsWith('\n'));
});
