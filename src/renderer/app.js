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

  // Info popup: same pattern as Settings (X / Esc / click-outside),
  // arrow on the button turns while it is open.
  const infoBtn = $('infoBtn');
  const infoOverlay = $('infoOverlay');
  const infoPopup = $('viewInfo');
  const infoCloseBtn = $('infoCloseBtn');
  let infoOpen = false;
  let infoLastFocused = null;

  function openInfo() {
    if (infoOpen) return;
    infoOpen = true;
    infoLastFocused = document.activeElement;
    infoOverlay.hidden = false;
    infoOverlay.classList.remove('is-open');
    void infoOverlay.offsetWidth;
    infoOverlay.classList.add('is-open');
    infoBtn.setAttribute('aria-expanded', 'true');
    const scroller = infoPopup.querySelector('.info-scroll');
    if (scroller) scroller.scrollTop = 0;
    infoCloseBtn.focus();
  }
  function closeInfo({ restoreFocus = true } = {}) {
    if (!infoOpen) return;
    infoOpen = false;
    infoOverlay.hidden = true;
    infoOverlay.classList.remove('is-open');
    infoBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) {
      if (infoLastFocused && typeof infoLastFocused.focus === 'function' && document.contains(infoLastFocused)) infoLastFocused.focus();
      else infoBtn.focus();
    }
  }
  infoBtn.addEventListener('click', () => (infoOpen ? closeInfo() : openInfo()));
  infoCloseBtn.addEventListener('click', () => closeInfo());
  infoOverlay.addEventListener('mousedown', (event) => {
    if (event.target === infoOverlay) closeInfo();
  });
  for (const [id, key] of [['infoGithubBtn', 'github'], ['infoLatestBtn', 'latest'], ['infoReleasesBtn', 'releases']]) {
    const btn = $(id);
    if (btn) btn.addEventListener('click', async () => {
      if (api && typeof api.openExternal === 'function') {
        const result = await api.openExternal(key).catch(() => null);
        if (result && !result.ok && result.error) window.alert(result.error);
      }
    });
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
    if (event.key === 'Escape' && infoOpen) {
      event.preventDefault();
      closeInfo();
      return;
    }
    if (event.key === 'Escape' && settingsOpen) {
      event.preventDefault();
      closeSettings();
      return;
    }
    if (event.key === 'Tab' && (settingsOpen || infoOpen)) {
      // Keep keyboard focus inside the modal popup.
      const focusable = [...(infoOpen ? infoPopup : settingsPopup).querySelectorAll('button, input, select, [tabindex]')]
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

  // Platform drives frame padding (Windows titlebar overlay / macOS
  // traffic lights sit over the themed surface).
  document.documentElement.dataset.platform =
    /win/i.test(navigator.platform) ? 'win32' : /mac/i.test(navigator.platform) ? 'darwin' : 'linux';

  // Sliding active indicator for tab-like controls (filter tabs,
  // view toggle, segmented controls): one pill glides
  // under the active button instead of backgrounds snapping.
  function moveIndicator(container) {
    if (!container) return;
    const indicator = container.querySelector('.slide-indicator');
    const active = container.querySelector('.is-active');
    if (!indicator || !active) return;
    indicator.style.width = `${active.offsetWidth}px`;
    indicator.style.height = `${active.offsetHeight}px`;
    indicator.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
    indicator.classList.add('is-ready');
  }
  function moveAllIndicators() {
    for (const container of document.querySelectorAll('.filter-chips, .view-toggle, .segmented-control')) {
      moveIndicator(container);
    }
  }
  window.addEventListener('resize', moveAllIndicators);
  requestAnimationFrame(moveAllIndicators);
  setTimeout(moveAllIndicators, 350);

  // Theme: Dark / Light / Device + Style. Main resolves Device via the OS and
  // broadcasts ui:info when the OS theme changes, so this stays live.
  function applyTheme(info) {
    const preference = info && info.theme ? info.theme.preference : 'device';
    const resolved = info && info.theme ? info.theme.resolved : 'dark';
    document.documentElement.dataset.theme = resolved === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.themePreference = preference;
    const style = info && info.theme && info.theme.style ? info.theme.style : 'pinloom';
    document.documentElement.dataset.style = style;
    for (const btn of document.querySelectorAll('[data-style-choice]')) {
      const active = btn.dataset.styleChoice === style;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    }
    for (const btn of document.querySelectorAll('[data-theme-choice]')) {
      const active = btn.dataset.themeChoice === preference;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      if (btn.getAttribute('role') === 'radio') btn.setAttribute('aria-checked', String(active));
    }
    requestAnimationFrame(moveAllIndicators);
    applyInterfaceSize(info);
    applyInfoContent(info);
  }

  function applyInterfaceSize(info) {
    const size = info && info.settings ? info.settings.interfaceSize : 'normal';
    document.documentElement.dataset.uiSize = ['compact', 'large'].includes(size) ? size : 'normal';
    for (const btn of document.querySelectorAll('[data-ui-size-choice]')) {
      const active = btn.dataset.uiSizeChoice === document.documentElement.dataset.uiSize;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    }
    requestAnimationFrame(moveAllIndicators);
  }

  function applyInfoContent(info) {
    if (!info) return;
    const version = info.version || '';
    const infoVersion = $('infoVersion');
    if (infoVersion && version) infoVersion.textContent = version;
    const latestVersion = $('infoLatestVersion');
    if (latestVersion && version) latestVersion.textContent = version;
    const storage = $('infoStorage');
    if (storage) {
      const activeDir = (info.portable && info.portable.activeDataDir) || info.dataDir || '';
      storage.textContent = info.portable && info.portable.enabled
        ? `Portable mode · ${activeDir}`
        : `Profile storage · ${activeDir}`;
      storage.title = activeDir;
    }
    const platform = $('infoPlatform');
    if (platform) {
      const names = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };
      platform.textContent = `Pinloom ${version} for ${names[info.platform] || 'Windows, macOS and Linux'} · MIT License.`;
    }
    const hotkeysEl = $('infoHotkeys');
    if (hotkeysEl && info.hotkeys) {
      hotkeysEl.replaceChildren();
      for (const action of ['capture', 'paste', 'togglePins', 'repeatRegion']) {
        const entry = info.hotkeys[action];
        if (!entry) continue;
        const row = document.createElement('div');
        row.className = 'info-hotkey-row';
        const label = document.createElement('span');
        label.textContent = entry.label;
        const key = document.createElement('kbd');
        key.textContent = entry.wanted
          ? String(entry.wanted).replace(/CommandOrControl|CmdOrCtrl/g, info.platform === 'darwin' ? 'Cmd' : 'Ctrl')
          : 'Off';
        row.append(label, key);
        hotkeysEl.appendChild(row);
      }
    }
  }

  for (const btn of document.querySelectorAll('[data-style-choice]')) {
    btn.addEventListener('click', async () => {
      if (!api || typeof api.setThemeStyle !== 'function') return;
      try {
        const result = await api.setThemeStyle(btn.dataset.styleChoice);
        if (result && result.info) applyTheme(result.info);
      } catch (error) {
        console.error(error);
      }
    });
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
    openInfo,
    closeInfo,
    isInfoOpen: () => infoOpen,
    showView: (view) => { if (view === 'settings') openSettings(); else closeSettings(); },
    getView: () => (settingsOpen ? 'settings' : 'history'),
    applyTheme,
    moveAllIndicators
  };

  const pinFileBtn = document.getElementById('pinFileBtn');
  if (pinFileBtn) {
    pinFileBtn.addEventListener('click', async () => {
      if (!api || typeof api.pinFromFile !== 'function') return;
      pinFileBtn.disabled = true;
      try {
        const result = await api.pinFromFile();
        if (result && !result.ok && !result.canceled && result.error) {
          window.alert(result.error);
        }
      } catch (error) {
        console.error(error);
      } finally {
        pinFileBtn.disabled = false;
      }
    });
  }
})();
