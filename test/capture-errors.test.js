'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MAC_SCREEN_SETTINGS_URL,
  isWayland,
  describeCaptureError,
  describeHotkeyError
} = require('../src/main/capture-errors');

test('macOS permission errors explain Screen Recording and link to settings', () => {
  const info = describeCaptureError('PERMISSION_DENIED', { platform: 'darwin', env: {} });
  assert.equal(info.code, 'PERMISSION_DENIED');
  assert.match(info.title, /Screen Recording permission/i);
  assert.match(info.message, /Screen Recording permission is off/i);
  assert.match(info.detail, /Privacy & Security/);
  assert.match(info.detail, /restart/i);
  assert.equal(info.actionLabel, 'Open Screen Recording Settings');
  assert.equal(info.actionUrl, MAC_SCREEN_SETTINGS_URL);
});

test('macOS generic capture errors still explain the permission path', () => {
  const info = describeCaptureError('CAPTURE_FAILED', { platform: 'darwin', env: {} });
  assert.equal(info.code, 'CAPTURE_FAILED');
  assert.match(info.detail, /Screen Recording permission/);
  assert.equal(info.actionUrl, MAC_SCREEN_SETTINGS_URL);
});

test('Wayland errors explain the portal and the X11 alternative', () => {
  const waylandEnv = { XDG_SESSION_TYPE: 'wayland' };
  assert.equal(isWayland(waylandEnv), true);
  const info = describeCaptureError('CAPTURE_FAILED', { platform: 'linux', env: waylandEnv });
  assert.equal(info.code, 'CAPTURE_FAILED');
  assert.match(info.title, /not available/i);
  assert.match(info.detail, /xdg-desktop-portal/);
  assert.match(info.detail, /X11|Xorg/);
  assert.match(info.detail, /picker/i);
  assert.equal(info.actionUrl, null);
});

test('Wayland detection also accepts WAYLAND_DISPLAY and treats X11 as not Wayland', () => {
  assert.equal(isWayland({ WAYLAND_DISPLAY: 'wayland-0' }), true);
  assert.equal(isWayland({ XDG_SESSION_TYPE: 'x11' }), false);
  assert.equal(isWayland({}), false);
});

test('X11 Linux errors point to Xorg without mentioning Wayland-only steps', () => {
  const info = describeCaptureError('CAPTURE_FAILED', { platform: 'linux', env: { XDG_SESSION_TYPE: 'x11' } });
  assert.match(info.message, /could not read the screen/i);
  assert.match(info.detail, /X11 \(Xorg\)/);
  assert.doesNotMatch(info.detail, /log in with an X11/);
  assert.equal(info.actionUrl, null);
});

test('Windows errors give a generic, actionable message without a settings URL', () => {
  const info = describeCaptureError('CAPTURE_FAILED', { platform: 'win32', env: {} });
  assert.equal(info.title, 'Screen capture failed');
  assert.match(info.detail, /exclusive full-screen/i);
  assert.match(info.detail, /graphics driver/i);
  assert.equal(info.actionLabel, null);
  assert.equal(info.actionUrl, null);
});

test('hotkey errors mention X11 when running on Wayland and suggest the tray otherwise', () => {
  const previous = process.env.XDG_SESSION_TYPE;
  try {
    process.env.XDG_SESSION_TYPE = 'x11';
    const x11 = describeHotkeyError('F1', 'linux');
    assert.match(x11, /Could not register F1/);
    assert.match(x11, /Another app may already use it/i);
    assert.doesNotMatch(x11, /Wayland/);

    process.env.XDG_SESSION_TYPE = 'wayland';
    const wayland = describeHotkeyError('F1', 'linux');
    assert.match(wayland, /Wayland/);
    assert.match(wayland, /tray menu/);
  } finally {
    if (previous === undefined) delete process.env.XDG_SESSION_TYPE;
    else process.env.XDG_SESSION_TYPE = previous;
  }
});
