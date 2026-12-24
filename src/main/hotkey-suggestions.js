'use strict';

/**
 * Fallback shortcuts offered when a wanted global hotkey cannot be
 * registered (usually because another app already owns it, e.g. F1 for
 * Help or F3 for search in some apps). Candidates are tried in order;
 * the caller probes each one and offers the first that is actually free.
 * Pure data + selection so it is easy to unit-test.
 */
const HOTKEY_SUGGESTIONS = Object.freeze({
  capture: Object.freeze([
    'CommandOrControl+Shift+S',
    'CommandOrControl+Alt+S',
    'Alt+Shift+S',
    'F9',
    'CommandOrControl+Shift+PrintScreen'
  ]),
  paste: Object.freeze([
    'CommandOrControl+Shift+V',
    'CommandOrControl+Alt+V',
    'Alt+Shift+V',
    'F10'
  ]),
  togglePins: Object.freeze([
    'CommandOrControl+Shift+H',
    'CommandOrControl+Alt+H',
    'Alt+Shift+H',
    'F11'
  ]),
  repeatRegion: Object.freeze([
    'CommandOrControl+Shift+R',
    'CommandOrControl+Alt+R',
    'Alt+Shift+R',
    'F12'
  ])
});

/**
 * Pick the first candidate that is not already wanted/owned and that the
 * probe reports as free. `isFree(accelerator)` must return true only when
 * the shortcut can really be registered right now.
 */
function pickHotkeySuggestion(action, { exclude = [], isFree = () => true } = {}) {
  const candidates = HOTKEY_SUGGESTIONS[action] || [];
  const excluded = new Set((exclude || []).filter(Boolean));
  for (const candidate of candidates) {
    if (excluded.has(candidate)) continue;
    let free = false;
    try {
      free = Boolean(isFree(candidate));
    } catch {
      free = false;
    }
    if (free) return candidate;
  }
  return null;
}

module.exports = { HOTKEY_SUGGESTIONS, pickHotkeySuggestion };
