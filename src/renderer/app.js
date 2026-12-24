(() => {
  'use strict';

  // Shell for the ONE main window: History is the main UI. Settings is
  // NOT a tab or a separate window — the small circular gear button in
  // the top corner opens it as a popup over the app (X / Esc /
  // click-outside to close), matching Haidar's standing app pattern.
  const api = window.pinloomUI;
  const $ = (id) => document.getElementById(id);
  const gearBtn = $('settingsGearBtn');
  const settingsOverlay = $('settingsOverlay');
  const settingsPopup = $('viewSettings');
  const settingsCloseBtn = $('settingsCloseBtn');
  let settingsOpen = false;
  let lastFocused = null;

  function openSettings() {
    if (settingsOpen) return;
    settingsOpen = true;
    lastFocused = document.activeElement;
    settingsOverlay.hidden = false;
    // Restart the entrance animation each time the popup opens.
    settingsOverlay.classList.remove('is-open');
    void settingsOverlay.offsetWidth;
    settingsOverlay.classList.add('is-open');
    gearBtn.setAttribute('aria-expanded', 'true');
    if (api && typeof api.viewChanged === 'function') api.viewChanged('settings');
    settingsCloseBtn.focus();
  }

  function closeSettings({ restoreFocus = true } = {}) {
    if (!settingsOpen) return;
    settingsOpen = false;
    settingsOverlay.hidden = true;
    settingsOverlay.classList.remove('is-open');
    gearBtn.setAttribute('aria-expanded', 'false');
    if (api && typeof api.viewChanged === 'function') api.viewChanged('history');
    if (restoreFocus) {
      if (lastFocused && typeof lastFocused.focus === 'function' && document.contains(lastFocused)) lastFocused.focus();
      else gearBtn.focus();
    }
  }

  function toggleSettings() {
    if (settingsOpen) closeSettings();
    else openSettings();
  }

  gearBtn.addEventListener('click', toggleSettings);
  settingsCloseBtn.addEventListener('click', () => closeSettings());
  // Click-outside: only the dimmed backdrop itself, never the panel.
  settingsOverlay.addEventListener('mousedown', (event) => {
    if (event.target === settingsOverlay) closeSettings();
  });

  window.addEventListener('keydown', (event) => {
    // While recording a hotkey, settings.js handles Esc in the capture
    // phase and stops propagation, so this only closes the popup.
    if (event.key === 'Escape' && settingsOpen) {
      event.preventDefault();
      closeSettings();
      return;
    }
    if (event.key === 'Tab' && settingsOpen) {
      // Keep keyboard focus inside the modal popup.
      const focusable = [...settingsPopup.querySelectorAll('button, input, select, [tabindex]')]
        .filter((el) => !el.disabled && el.offsetParent !== null);
      if (focusable.length) {
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key === ',') {
      event.preventDefault();
      toggleSettings();
    }
  });

  // Tray Settings / --settings / second instance: main focuses this one
  // window and asks for the popup; 'history' closes it.
  if (api && typeof api.onShowView === 'function') {
    api.onShowView((view) => {
      if (view === 'settings') openSettings();
      else closeSettings({ restoreFocus: false });
    });
  }

  // Initial state from the main process (?view=settings opens the
  // popup over History on launch).
  const initial = new URLSearchParams(window.location.search).get('view');
  if (initial === 'settings') openSettings();

  // Theme: Light / Dark / Device. Main resolves Device via the OS and
  // broadcasts ui:info when the OS theme changes, so this stays live.
  function applyTheme(info) {
    const preference = info && info.theme ? info.theme.preference : 'device';
    const resolved = info && info.theme ? info.theme.resolved : 'dark';
    document.documentElement.dataset.theme = resolved === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.themePreference = preference;
    for (const btn of document.querySelectorAll('[data-theme-choice]')) {
      const active = btn.dataset.themeChoice === preference;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      if (btn.getAttribute('role') === 'radio') btn.setAttribute('aria-checked', String(active));
    }
  }

  for (const btn of document.querySelectorAll('[data-theme-choice]')) {
    btn.addEventListener('click', async () => {
      if (!api || typeof api.setTheme !== 'function') return;
      try {
        const result = await api.setTheme(btn.dataset.themeChoice);
        if (result && result.info) applyTheme(result.info);
      } catch (error) {
        console.error(error);
      }
    });
  }

  if (api && typeof api.onInfo === 'function') api.onInfo(applyTheme);
  if (api && typeof api.getInfo === 'function') {
    api.getInfo().then(applyTheme).catch((error) => console.error(error));
  }

  // Let gallery.js / settings.js open or close the settings popup
  // without a second window. showView/getView kept for compatibility:
  // 'settings' means the popup is open over History.
  window.pinloomShell = {
    openSettings,
    closeSettings,
    toggleSettings,
    isSettingsOpen: () => settingsOpen,
    showView: (view) => { if (view === 'settings') openSettings(); else closeSettings(); },
    getView: () => (settingsOpen ? 'settings' : 'history'),
    applyTheme
  };
})();
