'use strict';

const MAC_SCREEN_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';

function isWayland(env = process.env) {
  return env.XDG_SESSION_TYPE === 'wayland' || Boolean(env.WAYLAND_DISPLAY);
}

/**
 * Turn a capture failure into a clear, platform-specific message.
 * Pure function so the wording is easy to unit-test.
 */
function describeCaptureError(code, { platform = process.platform, env = process.env } = {}) {
  if (code === 'PERMISSION_DENIED' && platform === 'darwin') {
    return {
      code,
      title: 'Screen Recording permission is needed',
      message: 'Pinloom cannot capture the screen because Screen Recording permission is off.',
      detail: 'Open System Settings > Privacy & Security > Screen Recording, turn on Pinloom, then restart Pinloom. macOS may also ask you to confirm access after an update.',
      actionLabel: 'Open Screen Recording Settings',
      actionUrl: MAC_SCREEN_SETTINGS_URL
    };
  }

  if (platform === 'linux' && isWayland(env)) {
    return {
      code,
      title: 'Screen capture is not available',
      message: 'Pinloom could not capture the screen in this Wayland session.',
      detail: 'Wayland needs a desktop portal to share the screen. Make sure xdg-desktop-portal and a backend such as xdg-desktop-portal-gnome or xdg-desktop-portal-kde are installed. Choose a screen in the system picker when it opens. If capture or the global hotkey still fails, log in with an X11 (Xorg) session.',
      actionLabel: null,
      actionUrl: null
    };
  }

  if (platform === 'linux') {
    return {
      code,
      title: 'Screen capture failed',
      message: 'Pinloom could not read the screen.',
      detail: 'On Linux, screen capture works best in an X11 (Xorg) session. On Wayland, install xdg-desktop-portal and its desktop backend. Also check that the desktop is not locked or showing a protected screen.',
      actionLabel: null,
      actionUrl: null
    };
  }

  if (platform === 'darwin') {
    return {
      code,
      title: 'Screen capture failed',
      message: 'Pinloom could not read the screen.',
      detail: 'Check that Screen Recording permission is on in System Settings > Privacy & Security > Screen Recording, then try again. If the screen is locked or the display is asleep, unlock it first.',
      actionLabel: 'Open Screen Recording Settings',
      actionUrl: MAC_SCREEN_SETTINGS_URL
    };
  }

  return {
    code,
    title: 'Screen capture failed',
    message: 'Pinloom could not read the screen.',
    detail: 'Try again. If the problem continues, close apps that use exclusive full-screen mode, check that the screen is not locked, and update your graphics driver.',
    actionLabel: null,
    actionUrl: null
  };
}

function describeHotkeyError(accelerator, platform = process.platform) {
  if (platform === 'linux' && isWayland(process.env)) {
    return `Could not register ${accelerator}. On Wayland, global hotkeys depend on the desktop portal and the compositor. Use the tray menu to take a screenshot, choose another hotkey, or log in with X11.`;
  }
  return `Could not register ${accelerator}. Another app may already use it. Choose a different hotkey.`;
}

module.exports = {
  MAC_SCREEN_SETTINGS_URL,
  isWayland,
  describeCaptureError,
  describeHotkeyError
};
