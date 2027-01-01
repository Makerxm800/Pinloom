'use strict';

/**
 * Owns the tray icon lifecycle so it can never glitch itself in and out
 * of existence:
 *
 * - The tray is created ONCE. Repeated sync(true) calls (settings
 *   changes, theme changes, captures, pin changes) are no-ops while it
 *   exists; callers update its menu/tooltip in place instead.
 * - sync(false) destroys it once and latches OFF: later sync(false)
 *   calls do nothing and nothing recreates it behind the user's back.
 *   Only an explicit sync(true) (the Settings toggle) brings it back,
 *   exactly once.
 * - If creation fails (missing icon, OS refusal), the failure latches:
 *   sync(true) will not retry-loop on every settings change. The user
 *   can toggle off/on to retry deliberately, or restart the app.
 */
function createTrayController({ createTray, onError } = {}) {
  if (typeof createTray !== 'function') throw new TypeError('createTray is required');
  let tray = null;
  let wanted = false;
  let failed = false;

  function isAlive() {
    return Boolean(tray) && !(typeof tray.isDestroyed === 'function' && tray.isDestroyed());
  }

  function destroyCurrent() {
    if (!tray) return;
    const current = tray;
    tray = null;
    try {
      if (typeof current.destroy === 'function' && !(typeof current.isDestroyed === 'function' && current.isDestroyed())) {
        current.destroy();
      }
    } catch { /* already gone */ }
  }

  function sync(enabled) {
    const want = Boolean(enabled);
    if (!want) {
      wanted = false;
      failed = false;
      destroyCurrent();
      return { tray: null, created: false, failed: false };
    }
    if (isAlive()) {
      wanted = true;
      return { tray, created: false, failed: false };
    }
    if (tray && !isAlive()) tray = null; // OS destroyed it under us
    if (failed && wanted) {
      // Latched failure: do not retry on every sync. An explicit
      // off -> on toggle (wanted flips false first) clears this.
      return { tray: null, created: false, failed: true };
    }
    wanted = true;
    try {
      const created = createTray();
      if (!created) throw new Error('Tray icon could not be created.');
      tray = created;
      failed = false;
      return { tray, created: true, failed: false };
    } catch (error) {
      tray = null;
      failed = true;
      if (typeof onError === 'function') onError(error);
      return { tray: null, created: false, failed: true, error };
    }
  }

  return {
    sync,
    get tray() { return isAlive() ? tray : null; },
    get wanted() { return wanted; },
    get failed() { return failed; },
    destroy() {
      wanted = false;
      failed = false;
      destroyCurrent();
    }
  };
}

module.exports = { createTrayController };
