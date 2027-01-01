(() => {
  'use strict';

  const api = window.pinloomUI;
  const $ = (id) => document.getElementById(id);

  const bannerEl = $('banner');
  const bannerIcon = $('bannerIcon');
  const bannerTitle = $('bannerTitle');
  const bannerText = $('bannerText');
  const hotkeyInput = $('hotkeyInput');
  const recordBtn = $('recordBtn');
  const resetHotkeyBtn = $('resetHotkeyBtn');
  const hotkeyHint = $('hotkeyHint');
  const extraHotkeysEl = $('extraHotkeys');
  const restorePinsToggle = $('restorePinsToggle');
  const loginToggle = $('loginToggle');
  const loginHint = $('loginHint');
  const savePath = $('savePath');
  const chooseFolderBtn = $('chooseFolderBtn');
  const resetFolderBtn = $('resetFolderBtn');
  const portableToggle = $('portableToggle');
  const portablePath = $('portablePath');
  const activeDataPath = $('activeDataPath');
  const portableHint = $('portableHint');
  const versionLabel = $('versionLabel');
  const versionLabel2 = $('versionLabel2');
  const modeFooter = $('modeFooter');
  const toastEl = $('toast');
  const currentVersionPill = $('currentVersionPill');
  const updateStatus = $('updateStatus');
  const updateDetail = $('updateDetail');
  const updateProgressWrap = $('updateProgressWrap');
  const updateProgressTrack = $('updateProgressTrack');
  const updateProgressBar = $('updateProgressBar');
  const updateProgressText = $('updateProgressText');
  const updateHint = $('updateHint');
  const checkUpdatesBtn = $('checkUpdatesBtn');
  const downloadUpdateBtn = $('downloadUpdateBtn');
  const installUpdateBtn = $('installUpdateBtn');
  const cancelDownloadBtn = $('cancelDownloadBtn');
  const releasePageBtn = $('releasePageBtn');
  const captureHotkeyWarning = $('captureHotkeyWarning');
  const navSettingsAlert = $('navSettingsAlert');
  const openFolderBtn = $('openFolderBtn');

  const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS', 'Fn']);
  const SPECIAL_KEYS = {
    Space: 'Space',
    PrintScreen: 'PrintScreen',
    Insert: 'Insert',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Tab: 'Tab',
    Enter: 'Enter',
    NumpadEnter: 'Enter'
  };
  const DEFAULT_HOTKEY_HINT = 'Click Record shortcut, then press the keys you want. Press Esc to cancel. Use F1–F12 or a combination with Ctrl, Alt, or Cmd. Every shortcut is optional except the screenshot hotkey.';
  const EXTRA_ROWS = [
    { action: 'paste', icon: 'icon-clipboard', title: 'Paste clipboard as pin', text: 'Pin the clipboard image, text, colour, GIF, or local image path.', field: 'pasteHotkey' },
    { action: 'togglePins', icon: 'icon-eye', title: 'Hide or show all pins', text: 'Hide every pinned window, or show them again.', field: 'togglePinsHotkey' },
    { action: 'repeatRegion', icon: 'icon-repeat', title: 'Repeat last region', text: 'Capture, copy, and keep the last region you selected.', field: 'repeatRegionHotkey' }
  ];
  const EXTRA_FIELDS = Object.fromEntries(EXTRA_ROWS.map((row) => [row.action, row.field]));
  const INSTALL_LABELS = {
    'windows-installer': 'Install update',
    'portable-relaunch': 'Restart with update',
    'macos-dmg': 'Open installer',
    'appimage-replace': 'Install and restart',
    'reveal-file': 'Show downloaded file'
  };
  const INSTALL_HINTS = {
    'windows-installer': 'Pinloom opens the downloaded installer and closes so it can replace the old version.',
    'portable-relaunch': 'Pinloom restarts with the downloaded portable app. Move the new file from the updates folder to replace your old exe when it is convenient.',
    'macos-dmg': 'Pinloom opens the disk image and closes. Drag Pinloom into Applications to replace the old copy, then open it again.',
    'appimage-replace': 'Pinloom replaces the current AppImage with the new file and restarts.',
    'reveal-file': 'Pinloom shows the update file in your file manager. Open it or extract it to install the new version.'
  };
  const UPDATE_BUTTONS = () => [checkUpdatesBtn, downloadUpdateBtn, installUpdateBtn, cancelDownloadBtn, releasePageBtn];

  let info = null;
  let recordingAction = null;
  let switching = false;
  let busy = false;
  let toastTimer = null;
  const extraRows = new Map();
  const update = {
    phase: 'idle',
    check: null,
    downloaded: null,
    error: null,
    installError: null,
    installMessage: null,
    progress: { percent: 0, received: 0, total: 0 }
  };

  buildExtraHotkeyRows();
  bindEvents();
  api.onInfo((nextInfo) => {
    if (recordingAction || switching || busy) return;
    if (nextInfo) applyInfo(nextInfo);
  });
  init();

  async function init() {
    try {
      const nextInfo = await api.getInfo();
      applyInfo(nextInfo);
    } catch (error) {
      console.error(error);
      showActionError(`Could not load settings: ${error.message}`);
    }
  }

  function buildExtraHotkeyRows() {
    for (const spec of EXTRA_ROWS) {
      const row = document.createElement('div');
      row.className = 'hotkey-map-row';
      row.dataset.action = spec.action;
      const rowIcon = document.createElement('div');
      rowIcon.className = 'panel-icon hotkey-row-icon';
      rowIcon.innerHTML = `<svg class="icon"><use href="#${spec.icon}"></use></svg>`;
      const copy = document.createElement('div');
      copy.className = 'hotkey-map-copy';
      const title = document.createElement('strong');
      title.textContent = spec.title;
      const text = document.createElement('span');
      text.textContent = spec.text;
      copy.append(title, text);
      const input = document.createElement('input');
      input.className = 'hotkey-display';
      input.type = 'text';
      input.readOnly = true;
      input.setAttribute('aria-label', `${spec.title} hotkey`);
      input.title = 'Click to record a new shortcut';
      const actions = document.createElement('div');
      actions.className = 'hotkey-map-actions';
      const record = document.createElement('button');
      record.className = 'btn btn-primary';
      record.type = 'button';
      record.textContent = 'Record shortcut';
      const off = document.createElement('button');
      off.className = 'btn btn-quiet';
      off.type = 'button';
      off.textContent = 'Turn off';
      actions.append(record, off);
      const warning = document.createElement('div');
      warning.className = 'hotkey-warning';
      warning.hidden = true;
      row.append(rowIcon, copy, input, actions, warning);
      extraHotkeysEl.appendChild(row);
      extraRows.set(spec.action, { action: spec.action, row, input, record, off, warning });
      record.addEventListener('click', () => {
        if (recordingAction === spec.action) stopRecording(true);
        else startRecording(spec.action);
      });
      input.addEventListener('click', () => {
        if (!recordingAction) startRecording(spec.action);
      });
      off.addEventListener('click', () => {
        if (busy || switching) return;
        if (recordingAction) stopRecording(false);
        saveHotkey(spec.action, '');
      });
    }
  }

  function bindEvents() {
    recordBtn.addEventListener('click', () => {
      if (recordingAction === 'capture') stopRecording(true);
      else startRecording('capture');
    });
    hotkeyInput.addEventListener('click', () => {
      if (!recordingAction) startRecording('capture');
    });
    resetHotkeyBtn.addEventListener('click', () => {
      if (busy || switching) return;
      if (recordingAction) stopRecording(false);
      saveHotkey('capture', 'F1');
    });
    window.addEventListener('keydown', onRecordKeyDown, true);

    restorePinsToggle.addEventListener('change', onRestorePinsToggle);
    loginToggle.addEventListener('change', onLoginToggle);
    chooseFolderBtn.addEventListener('click', chooseFolder);
    if (openFolderBtn) openFolderBtn.addEventListener('click', async () => {
      try {
        const result = await api.openSaveFolder();
        if (result && !result.ok) showToast(result.error || 'Could not open the save folder.', 'error');
      } catch (error) {
        showToast(`Could not open the save folder: ${error.message}`, 'error');
      }
    });
    for (const btn of document.querySelectorAll('[data-delay-choice]')) {
      btn.addEventListener('click', async () => {
        if (busy || switching) return;
        try {
          const result = await api.setCaptureDelay(Number(btn.dataset.delayChoice));
          if (result && result.ok) {
            applyInfo(result.info);
            const seconds = Number(btn.dataset.delayChoice);
            showToast(seconds ? `Capture delay: ${seconds} seconds.` : 'Capture delay off.', 'success');
          } else {
            showToast((result && result.error) || 'Could not save the capture delay.', 'error');
          }
        } catch (error) {
          showToast(`Could not save the capture delay: ${error.message}`, 'error');
        }
      });
    }
    const trayToggle = document.getElementById('trayToggle');
    if (trayToggle) trayToggle.addEventListener('change', async () => {
      try {
        const result = await api.setTrayIcon(trayToggle.checked);
        if (result && result.info) applyInfo(result.info);
        if (result && result.ok) {
          showToast(trayToggle.checked ? 'Tray icon on.' : 'Tray icon off — it will not come back on its own.', 'success');
        } else {
          showToast((result && result.error) || 'Could not save the tray setting.', 'error');
        }
      } catch (error) {
        showToast(`Could not save the tray setting: ${error.message}`, 'error');
        if (info) applyInfo(info);
      }
    });
    const flashToggle = document.getElementById('flashToggle');
    if (flashToggle) flashToggle.addEventListener('change', async () => {
      try {
        const result = await api.setCaptureFlash(flashToggle.checked);
        if (result && result.info) applyInfo(result.info);
        if (!result || !result.ok) showToast((result && result.error) || 'Could not save the flash setting.', 'error');
      } catch (error) {
        showToast(`Could not save the flash setting: ${error.message}`, 'error');
        if (info) applyInfo(info);
      }
    });
    for (const btn of document.querySelectorAll('[data-corner-choice]')) {
      btn.addEventListener('click', async () => {
        try {
          const result = await api.setCornerShape(btn.dataset.cornerChoice);
          if (result && result.info) applyInfo(result.info);
          if (result && result.ok) {
            const label = btn.dataset.cornerChoice[0].toUpperCase() + btn.dataset.cornerChoice.slice(1);
            showToast(`Corner shape: ${label}.`, 'success');
          } else {
            showToast((result && result.error) || 'Could not save the corner shape.', 'error');
          }
        } catch (error) {
          showToast(`Could not save the corner shape: ${error.message}`, 'error');
        }
      });
    }
    for (const btn of document.querySelectorAll('[data-ui-size-choice]')) {
      btn.addEventListener('click', async () => {
        try {
          const result = await api.setInterfaceSize(btn.dataset.uiSizeChoice);
          if (result && result.info) applyInfo(result.info);
          if (result && result.ok) {
            const label = btn.dataset.uiSizeChoice[0].toUpperCase() + btn.dataset.uiSizeChoice.slice(1);
            showToast(`Interface size: ${label}.`, 'success');
          } else {
            showToast((result && result.error) || 'Could not save the interface size.', 'error');
          }
        } catch (error) {
          showToast(`Could not save the interface size: ${error.message}`, 'error');
        }
      });
    }
    const nameInput = document.getElementById('screenshotNameInput');
    const namePreview = document.getElementById('screenshotNamePreview');
    const previewName = () => {
      if (!nameInput || !namePreview) return;
      const now = new Date();
      const pad = (v) => String(v).padStart(2, '0');
      const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const time = `${pad(now.getHours())}-${pad(now.getMinutes())}`;
      const filled = (nameInput.value || 'Pinloom screenshot {date} {time}')
        .replace(/\{datetime\}/g, `${day} ${time}`).replace(/\{date\}/g, day).replace(/\{time\}/g, time)
        .replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.(png|jpe?g|webp|gif)$/i, '');
      namePreview.textContent = `${filled || `Pinloom screenshot ${day} ${time}`}.png`;
    };
    if (nameInput) {
      nameInput.addEventListener('input', previewName);
      nameInput.addEventListener('change', async () => {
        try {
          const result = await api.setScreenshotName(nameInput.value);
          if (result && result.info) applyInfo(result.info);
          if (result && result.ok) showToast('Screenshot file name saved.', 'success');
          else showToast((result && result.error) || 'Could not save the screenshot name.', 'error');
        } catch (error) {
          showToast(`Could not save the screenshot name: ${error.message}`, 'error');
          if (info) applyInfo(info);
        }
      });
    }
    const nameResetBtn = document.getElementById('screenshotNameResetBtn');
    if (nameResetBtn) nameResetBtn.addEventListener('click', async () => {
      try {
        const result = await api.setScreenshotName('Pinloom screenshot {date} {time}');
        if (result && result.info) applyInfo(result.info);
        if (result && result.ok) showToast('Screenshot file name back to default.', 'success');
      } catch (error) {
        showToast(`Could not reset the screenshot name: ${error.message}`, 'error');
      }
    });
    resetFolderBtn.addEventListener('click', resetFolder);
    portableToggle.addEventListener('change', onPortableToggle);

    checkUpdatesBtn.addEventListener('click', checkForUpdates);
    downloadUpdateBtn.addEventListener('click', downloadUpdate);
    cancelDownloadBtn.addEventListener('click', cancelDownload);
    installUpdateBtn.addEventListener('click', installUpdate);
    releasePageBtn.addEventListener('click', openReleasePage);
    api.onUpdateProgress(onUpdateProgress);

    window.addEventListener('focus', () => {
      if (recordingAction || switching || busy) return;
      api.getInfo().then((nextInfo) => { if (nextInfo) applyInfo(nextInfo); }).catch((error) => console.error(error));
    });
  }

  function prettyHotkey(accelerator) {
    if (!accelerator) return '—';
    const modifier = info && info.platform === 'darwin' ? 'Cmd' : 'Ctrl';
    return String(accelerator).replace(/CommandOrControl|CmdOrCtrl/g, modifier);
  }

  // ---------------------------------------------------------------------------
  // Rendering state
  // ---------------------------------------------------------------------------

  function applyInfo(nextInfo) {
    info = nextInfo;
    versionLabel.textContent = info.version;
    versionLabel2.textContent = info.version;

    renderHotkeys();

    restorePinsToggle.checked = info.settings.restorePins !== false;
    restorePinsToggle.disabled = switching;

    loginToggle.checked = Boolean(info.settings.startOnLogin);
    loginToggle.disabled = !info.canStartOnLogin || switching;
    if (!info.canStartOnLogin) {
      loginHint.hidden = false;
      loginHint.textContent = 'Start on login is available in packaged builds (installed or portable), not in development.';
    } else if (info.portable && info.portable.requestedEnabled && info.platform === 'linux') {
      // Honest exception: Linux autostart lives in the user config
      // folder even in portable mode; the entry is refreshed on
      // every start so a moved AppImage keeps working.
      loginHint.hidden = false;
      loginHint.textContent = 'Portable note: on Linux the start-on-login entry itself lives in your user config folder (the operating system owns it). Pinloom refreshes it on every start, so moving this copy keeps it working.';
    } else if (info.portable && info.portable.requestedEnabled) {
      loginHint.hidden = false;
      loginHint.textContent = 'Portable note: the start-on-login entry points at this copy and is refreshed on every start, so moving it keeps working.';
    } else {
      loginHint.hidden = true;
    }

    for (const btn of document.querySelectorAll('[data-delay-choice]')) {
      const active = Number(btn.dataset.delayChoice) === Number(info.settings.captureDelay || 0);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
      btn.disabled = switching;
    }
    const trayToggle = document.getElementById('trayToggle');
    if (trayToggle) {
      trayToggle.checked = info.settings.showTrayIcon !== false;
      trayToggle.disabled = switching;
    }
    const trayHint = document.getElementById('trayHint');
    if (trayHint) {
      const failed = info.tray && info.tray.failed && info.settings.showTrayIcon !== false;
      trayHint.hidden = !failed;
      if (failed) trayHint.textContent = 'The tray icon could not be created on this system, so Pinloom keeps its window reachable instead. Turn the toggle off and on to try again.';
    }
    const flashToggle = document.getElementById('flashToggle');
    if (flashToggle) {
      flashToggle.checked = info.settings.captureFlash !== false;
      flashToggle.disabled = switching;
    }
    for (const btn of document.querySelectorAll('[data-ui-size-choice]')) {
      const active = btn.dataset.uiSizeChoice === (info.settings.interfaceSize || 'normal');
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
      btn.disabled = switching;
    }
    const nameInput = document.getElementById('screenshotNameInput');
    if (nameInput && document.activeElement !== nameInput) {
      nameInput.value = info.settings.screenshotNameTemplate || 'Pinloom screenshot {date} {time}';
      nameInput.dispatchEvent(new Event('input'));
    }
    for (const btn of document.querySelectorAll('[data-corner-choice]')) {
      const active = btn.dataset.cornerChoice === (info.settings.cornerShape || 'rounded');
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
      btn.disabled = switching;
    }
    if (window.pinloomShell && window.pinloomShell.moveAllIndicators) {
      requestAnimationFrame(window.pinloomShell.moveAllIndicators);
    }
    if (openFolderBtn) openFolderBtn.disabled = switching;
    savePath.textContent = info.effectiveSaveFolder;
    savePath.title = info.effectiveSaveFolder;
    chooseFolderBtn.disabled = switching;
    resetFolderBtn.disabled = switching || !info.settings.saveFolder;

    // Checked shows what was requested; in the not-writable fallback
    // portable was requested but profile storage is active, and the
    // user can uncheck to remove the marker and stop the warning.
    portableToggle.checked = Boolean(info.portable.requestedEnabled ?? info.portable.enabled);
    portableToggle.disabled = Boolean(info.portable.forced) || switching;
    portablePath.textContent = info.portable.portableDataDir;
    portablePath.title = info.portable.portableDataDir;
    if (activeDataPath) {
      activeDataPath.textContent = info.portable.activeDataDir || info.dataDir || '';
      activeDataPath.title = activeDataPath.textContent;
    }

    if (info.portable.forcedUnavailable) {
      portableHint.textContent = 'This portable copy could not write beside the app, so it is using the profile folder above for now. Move Pinloom to a writable folder and restart it. Portable mode cannot be turned off here.';
    } else if (info.portable.forced) {
      portableHint.textContent = 'Portable mode is fixed by this build or launch option. It cannot be changed here.';
    } else if (info.portable.fallbackError) {
      portableHint.textContent = 'Portable mode was requested, but the folder beside the app is not writable, so Pinloom is using the profile folder above. Fix the folder permissions and restart, or turn this off to stop asking.';
    } else if (info.portable.enabled) {
      portableHint.textContent = 'Portable mode is on: data lives in Pinloom-data beside the app. Changing this option restarts Pinloom.';
    } else {
      portableHint.textContent = 'When on, Pinloom stores data in Pinloom-data beside the app. Changing this option restarts Pinloom.';
    }

    modeFooter.textContent = info.portable.enabled
      ? `Portable mode · ${info.portable.activeDataDir || info.dataDir || ''}`
      : `Profile storage · ${info.portable.activeDataDir || info.dataDir || ''}`;

    // Hotkey problems warn inline on their own row (see renderHotkeys),
    // never as one big banner. Only the portable-folder problem banners.
    if (navSettingsAlert) navSettingsAlert.hidden = !hotkeyErrors(info);
    if (info.portable.fallbackError) {
      setBanner('portable', 'Portable mode is not available', `Pinloom could not write beside the app, so it is using the normal profile folder. ${info.portable.fallbackError}`, 'error');
    } else if (bannerEl.dataset.source === 'portable' || bannerEl.dataset.source === 'action') {
      hideBanner();
    }

    currentVersionPill.textContent = `v${info.version}`;
    renderUpdate();
  }

  function setBanner(source, title, text, kind = 'error') {
    bannerEl.hidden = false;
    bannerEl.dataset.source = source;
    bannerEl.className = `banner${kind === 'info' ? ' is-info' : kind === 'success' ? ' is-success' : ''}`;
    bannerTitle.textContent = title;
    bannerText.textContent = text;
    const iconId = kind === 'info' ? '#icon-info' : '#icon-alert';
    const use = bannerIcon.querySelector('use');
    if (use) use.setAttribute('href', iconId);
  }

  function hideBanner() {
    bannerEl.hidden = true;
    bannerEl.dataset.source = '';
  }

  function showActionError(message) {
    setBanner('action', 'That change could not be saved', message || 'Please try again.', 'error');
    showToast(message || 'That change could not be saved.', 'error');
  }

  function setHotkeyHint(text, className = '') {
    hotkeyHint.textContent = text;
    hotkeyHint.className = `hint${className ? ` ${className}` : ''}`;
    if (!className) hotkeyHint.innerHTML = DEFAULT_HOTKEY_HINT;
  }

  function resetHotkeyHint() {
    hotkeyHint.className = 'hint';
    hotkeyHint.innerHTML = DEFAULT_HOTKEY_HINT;
  }

  // ---------------------------------------------------------------------------
  // Hotkey recorder
  // ---------------------------------------------------------------------------

  function hotkeyRow(action) {
    if (action === 'capture') return { input: hotkeyInput, record: recordBtn, off: resetHotkeyBtn };
    return extraRows.get(action) || null;
  }

  function hotkeyErrors(nextInfo) {
    const list = [];
    const map = nextInfo && nextInfo.hotkeys ? nextInfo.hotkeys : {};
    for (const key of Object.keys(map)) {
      if (map[key] && map[key].error) list.push(`${map[key].label || key}: ${map[key].error}`);
    }
    return list.join(' ');
  }

  function renderHotkeyWarning(warningEl, rowEl, action) {
    if (!warningEl) return;
    const state = info && info.hotkeys ? info.hotkeys[action] : null;
    const wanted = state ? state.wanted : '';
    const hasWarning = Boolean(state && state.error && wanted && recordingAction !== action);
    warningEl.hidden = !hasWarning;
    if (rowEl) rowEl.classList.toggle('has-warning', hasWarning);
    if (!hasWarning) {
      warningEl.replaceChildren();
      return;
    }
    const suggestion = state.suggestion || null;
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'icon');
    icon.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#icon-alert');
    icon.appendChild(use);
    const copy = document.createElement('span');
    copy.className = 'hotkey-warning-copy';
    const strong = document.createElement('strong');
    strong.textContent = `${prettyHotkey(wanted)} is taken by another app, so this shortcut is off. `;
    copy.append(strong, document.createTextNode(
      suggestion
        ? 'Pick the free shortcut below, or record your own. Nothing changes until you choose.'
        : 'Record a different shortcut to turn it back on.'
    ));
    const actions = document.createElement('span');
    actions.className = 'hotkey-warning-actions';
    if (suggestion) {
      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = 'btn btn-sm btn-suggest';
      useBtn.disabled = busy || switching;
      useBtn.append(document.createTextNode('Use '));
      const kbd = document.createElement('kbd');
      kbd.textContent = prettyHotkey(suggestion);
      useBtn.append(kbd);
      useBtn.addEventListener('click', () => saveHotkey(action, suggestion));
      actions.appendChild(useBtn);
    }
    const recordAnother = document.createElement('button');
    recordAnother.type = 'button';
    recordAnother.className = 'btn btn-sm btn-quiet';
    recordAnother.textContent = 'Record another';
    recordAnother.disabled = busy || switching;
    recordAnother.addEventListener('click', () => startRecording(action));
    actions.appendChild(recordAnother);
    warningEl.replaceChildren(icon, copy, actions);
  }

  function renderHotkeys() {
    if (!info) return;
    if (recordingAction !== 'capture') {
      const captureState = info.hotkeys ? info.hotkeys.capture : null;
      hotkeyInput.value = prettyHotkey(info.settings.hotkey);
      hotkeyInput.classList.remove('is-recording');
      hotkeyInput.classList.toggle('is-error', Boolean(captureState && captureState.error));
      hotkeyInput.title = captureState && captureState.error
        ? captureState.error
        : 'Click to record a new shortcut';
      hotkeyInput.disabled = switching;
      recordBtn.textContent = 'Record shortcut';
      recordBtn.disabled = switching;
      resetHotkeyBtn.disabled = switching || info.settings.hotkey === 'F1';
    }
    renderHotkeyWarning(
      captureHotkeyWarning,
      document.querySelector('.hotkey-map-row[data-action="capture"]'),
      'capture'
    );
    for (const [action, entry] of extraRows) {
      if (recordingAction === action) continue;
      const state = info.hotkeys && info.hotkeys[action] ? info.hotkeys[action] : null;
      const wanted = state ? state.wanted : (info.settings[EXTRA_FIELDS[action]] || '');
      const active = state ? state.accelerator : null;
      entry.input.value = wanted ? prettyHotkey(wanted) : 'Off';
      entry.input.classList.remove('is-recording');
      entry.input.classList.toggle('is-error', Boolean(wanted) && !active);
      entry.input.title = state && state.error ? state.error : 'Click to record a new shortcut';
      entry.input.disabled = switching;
      entry.record.textContent = 'Record shortcut';
      entry.record.disabled = switching;
      entry.off.disabled = switching || !wanted;
      renderHotkeyWarning(entry.warning, entry.row, action);
    }
  }

  function setHotkeyControlsDisabled(disabled) {
    hotkeyInput.disabled = disabled;
    recordBtn.disabled = disabled;
    resetHotkeyBtn.disabled = disabled || !info || info.settings.hotkey === 'F1';
    for (const entry of extraRows.values()) {
      entry.input.disabled = disabled;
      entry.record.disabled = disabled;
      entry.off.disabled = disabled;
    }
  }

  function startRecording(action) {
    if (busy || switching || recordingAction) return;
    const row = hotkeyRow(action);
    if (!row) return;
    recordingAction = action;
    row.input.value = 'Press keys…';
    row.input.classList.add('is-recording');
    row.input.classList.remove('is-error');
    row.record.textContent = 'Cancel';
    hotkeyHint.className = 'hint';
    hotkeyHint.textContent = 'Hold Ctrl, Alt, or Cmd with a letter, number, or other key. Function keys such as F1–F12 work alone. Press Esc to cancel.';
  }

  function stopRecording(restoreValue) {
    const action = recordingAction;
    recordingAction = null;
    if (!action) return;
    const row = hotkeyRow(action);
    if (row) {
      row.input.classList.remove('is-recording');
      row.record.textContent = 'Record shortcut';
    }
    if (restoreValue) renderHotkeys();
    resetHotkeyHint();
  }

  function acceleratorFromEvent(event) {
    let key = null;
    if (/^Key[A-Z]$/.test(event.code)) key = event.code.slice(3);
    else if (/^Digit[0-9]$/.test(event.code)) key = event.code.slice(5);
    else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) key = event.code;
    else if (/^Numpad[0-9]$/.test(event.code)) key = `num${event.code.slice(6)}`;
    else if (SPECIAL_KEYS[event.code]) key = SPECIAL_KEYS[event.code];
    else return { error: 'unsupported' };

    const primary = event.ctrlKey || event.metaKey;
    const alt = event.altKey;
    const shift = event.shiftKey;
    const standalone = /^F\d+$/.test(key) || key === 'PrintScreen';
    if (!standalone && !primary && !alt) return { error: 'needs-modifier' };

    const parts = [];
    if (primary) parts.push('CommandOrControl');
    if (alt) parts.push('Alt');
    if (shift) parts.push('Shift');
    parts.push(key);
    return { accelerator: parts.join('+') };
  }

  function onRecordKeyDown(event) {
    if (!recordingAction) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      stopRecording(true);
      return;
    }
    if (MODIFIER_KEYS.has(event.key)) return;
    const result = acceleratorFromEvent(event);
    if (result.error === 'unsupported') {
      hotkeyHint.className = 'hint is-error';
      hotkeyHint.textContent = 'That key cannot be used here. Use a letter, number, function key (F1–F24), arrow, Tab, Enter, or Space.';
      return;
    }
    if (result.error === 'needs-modifier') {
      hotkeyHint.className = 'hint is-error';
      hotkeyHint.textContent = 'Add Ctrl, Alt, or Cmd to that key. Function keys such as F1–F12 work alone.';
      return;
    }
    const action = recordingAction;
    stopRecording(false);
    const row = hotkeyRow(action);
    if (row) row.input.value = prettyHotkey(result.accelerator);
    saveHotkey(action, result.accelerator);
  }

  function hotkeyActionLabel(action) {
    if (action === 'capture') return 'screenshot hotkey';
    const spec = EXTRA_ROWS.find((row) => row.action === action);
    return spec ? spec.title : 'shortcut';
  }

  async function saveHotkey(action, accelerator) {
    if (busy || switching) return;
    hideBanner();
    if (recordingAction) stopRecording(false);
    busy = true;
    setHotkeyControlsDisabled(true);
    resetHotkeyHint();
    try {
      const result = await api.setHotkey(action, accelerator);
      if (result && result.ok) {
        applyInfo(result.info);
        const label = hotkeyActionLabel(action);
        hotkeyHint.className = 'hint is-good';
        hotkeyHint.textContent = accelerator
          ? `${prettyHotkey(accelerator)} is now set for: ${label}.`
          : `${label} shortcut is off.`;
        showToast(accelerator ? `Hotkey saved: ${prettyHotkey(accelerator)}.` : 'Shortcut turned off.', 'success');
      } else {
        if (result && result.info) applyInfo(result.info);
        else if (info) applyInfo(info);
        hotkeyHint.className = 'hint is-error';
        hotkeyHint.textContent = (result && result.error) || 'That hotkey could not be registered.';
        showToast((result && result.error) || 'That hotkey could not be registered.', 'error');
      }
    } catch (error) {
      console.error(error);
      if (info) applyInfo(info);
      showActionError(`Could not save the hotkey: ${error.message}`);
    } finally {
      busy = false;
      setHotkeyControlsDisabled(switching);
      renderHotkeys();
      if (navSettingsAlert && info) navSettingsAlert.hidden = !hotkeyErrors(info);
    }
  }

  // ---------------------------------------------------------------------------
  // Restore pins after restart
  // ---------------------------------------------------------------------------

  async function onRestorePinsToggle() {
    if (!info || busy || switching) return;
    const wanted = restorePinsToggle.checked;
    hideBanner();
    busy = true;
    restorePinsToggle.disabled = true;
    try {
      const result = await api.setRestorePins(wanted);
      if (result && result.ok) {
        applyInfo(result.info);
        showToast(wanted ? 'Pins will be restored after a restart.' : 'Pins will not be restored after a restart.', 'success');
      } else {
        restorePinsToggle.checked = !wanted;
        showActionError((result && result.error) || 'Could not change the restore pins setting.');
      }
    } catch (error) {
      console.error(error);
      restorePinsToggle.checked = !wanted;
      showActionError(`Could not change the restore pins setting: ${error.message}`);
    } finally {
      busy = false;
      if (info) restorePinsToggle.disabled = switching;
    }
  }

  // ---------------------------------------------------------------------------
  // Start on login
  // ---------------------------------------------------------------------------

  async function onLoginToggle() {
    if (!info || busy || switching) return;
    const wanted = loginToggle.checked;
    hideBanner();
    busy = true;
    loginToggle.disabled = true;
    try {
      const result = await api.setStartOnLogin(wanted);
      if (result && result.ok) {
        applyInfo(result.info);
        showToast(wanted ? 'Pinloom will start on login.' : 'Start on login is off.', 'success');
      } else {
        loginToggle.checked = !wanted;
        showActionError((result && result.error) || 'Could not change the start on login setting.');
      }
    } catch (error) {
      console.error(error);
      loginToggle.checked = !wanted;
      showActionError(`Could not change the start on login setting: ${error.message}`);
    } finally {
      busy = false;
      if (info) loginToggle.disabled = !info.canStartOnLogin || switching;
    }
  }

  // ---------------------------------------------------------------------------
  // Save folder
  // ---------------------------------------------------------------------------

  async function chooseFolder() {
    if (busy || switching) return;
    hideBanner();
    busy = true;
    chooseFolderBtn.disabled = true;
    try {
      const result = await api.chooseSaveFolder();
      if (result && result.info) applyInfo(result.info);
      if (result && result.ok) {
        showToast('Save folder updated.', 'success');
      } else if (result && !result.canceled) {
        showActionError((result && result.error) || 'Could not use that folder.');
      }
    } catch (error) {
      console.error(error);
      showActionError(`Could not choose a save folder: ${error.message}`);
    } finally {
      busy = false;
      if (info) {
        chooseFolderBtn.disabled = switching;
        resetFolderBtn.disabled = switching || !info.settings.saveFolder;
      }
    }
  }

  async function resetFolder() {
    if (busy || switching) return;
    hideBanner();
    busy = true;
    resetFolderBtn.disabled = true;
    try {
      const result = await api.resetSaveFolder();
      if (result && result.info) applyInfo(result.info);
      if (result && result.ok) showToast('Using the default save folder.', 'success');
      else showActionError((result && result.error) || 'Could not reset the save folder.');
    } catch (error) {
      console.error(error);
      showActionError(`Could not reset the save folder: ${error.message}`);
    } finally {
      busy = false;
      if (info) {
        chooseFolderBtn.disabled = switching;
        resetFolderBtn.disabled = switching || !info.settings.saveFolder;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Portable mode
  // ---------------------------------------------------------------------------

  async function onPortableToggle() {
    if (!info || busy || switching) return;
    if (info.portable.forced) {
      portableToggle.checked = info.portable.enabled;
      return;
    }
    const wanted = portableToggle.checked;
    const message = wanted
      ? `Turn on portable mode?\n\nPinloom will keep settings, history, pins, and saves in:\n${info.portable.portableDataDir}\n\nSettings already saved there are kept. A custom save folder outside Pinloom-data resets to Pinloom-data/saves.\n\nPinloom will restart to apply this.`
      : 'Turn off portable mode?\n\nPinloom will use the normal profile folder and restart. Settings already saved there are kept, and the Pinloom-data folder stays on disk but is no longer used.';
    if (!window.confirm(message)) {
      portableToggle.checked = info.portable.enabled;
      return;
    }

    hideBanner();
    switching = true;
    busy = true;
    portableToggle.disabled = true;
    setHotkeyControlsDisabled(true);
    if (restorePinsToggle) restorePinsToggle.disabled = true;
    chooseFolderBtn.disabled = true;
    resetFolderBtn.disabled = true;
    loginToggle.disabled = true;

    try {
      const result = await api.setPortableMode(wanted);
      if (result && result.ok && result.restarting) {
        setBanner(
          'switch',
          'Restarting Pinloom',
          wanted
            ? `Portable mode is on. Pinloom is restarting and will use ${info.portable.portableDataDir}.`
            : 'Portable mode is off. Pinloom is restarting with the normal profile folder.',
          'info'
        );
        return;
      }
      switching = false;
      busy = false;
      if (result && result.info) applyInfo(result.info);
      else if (info) applyInfo(info);
      if (!result || !result.ok) {
        showActionError((result && result.error) || 'Could not switch portable mode.');
      }
    } catch (error) {
      console.error(error);
      switching = false;
      busy = false;
      if (info) applyInfo(info);
      showActionError(`Could not switch portable mode: ${error.message}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Stable release updates
  // ---------------------------------------------------------------------------

  function formatBytes(bytes) {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let amount = value;
    let index = 0;
    while (amount >= 1024 && index < units.length - 1) {
      amount /= 1024;
      index += 1;
    }
    const rounded = amount >= 100 || index === 0 ? Math.round(amount) : Math.round(amount * 10) / 10;
    return `${rounded} ${units[index]}`;
  }

  function progressPercent() {
    const percent = update.progress.percent;
    if (percent === null || percent === undefined || !Number.isFinite(Number(percent))) return null;
    return Math.max(0, Math.min(100, Math.round(Number(percent))));
  }

  function renderProgress() {
    const percent = progressPercent();
    const indeterminate = percent === null && (update.phase === 'downloading' || update.phase === 'canceling');
    updateProgressTrack.classList.toggle('is-indeterminate', indeterminate);
    updateProgressBar.style.width = indeterminate ? '38%' : `${percent || 0}%`;
    updateProgressText.textContent = percent === null
      ? (update.progress.received ? formatBytes(update.progress.received) : '…')
      : `${percent}%`;
    updateProgressTrack.setAttribute('aria-valuenow', String(percent || 0));
    updateProgressTrack.setAttribute('aria-valuetext', percent === null ? 'Downloading' : `${percent}% downloaded`);
  }

  function renderUpdate() {
    if (!info) return;
    currentVersionPill.textContent = `v${info.version}`;
    for (const button of UPDATE_BUTTONS()) button.hidden = true;
    for (const button of [checkUpdatesBtn, downloadUpdateBtn, installUpdateBtn, releasePageBtn]) button.disabled = false;
    cancelDownloadBtn.disabled = false;
    cancelDownloadBtn.textContent = 'Cancel download';
    updateProgressWrap.hidden = true;
    updateHint.hidden = true;
    updateDetail.hidden = true;
    updateStatus.className = 'update-status';

    const check = update.check;
    const currentVersion = info.version;
    let statusText = `Pinloom ${currentVersion} is installed.`;
    let detailText = '';
    let hintText = '';
    const showCheck = (label, primary = true) => {
      checkUpdatesBtn.hidden = false;
      checkUpdatesBtn.querySelector('span').textContent = label;
      checkUpdatesBtn.classList.toggle('btn-primary', primary);
      checkUpdatesBtn.classList.toggle('btn-quiet', !primary);
    };
    const showRelease = (primary = false) => {
      releasePageBtn.hidden = false;
      releasePageBtn.classList.toggle('btn-primary', primary);
      releasePageBtn.classList.toggle('btn-quiet', !primary);
    };

    switch (update.phase) {
      case 'checking':
        statusText = 'Checking GitHub for the latest stable release…';
        checkUpdatesBtn.hidden = false;
        checkUpdatesBtn.disabled = true;
        checkUpdatesBtn.querySelector('span').textContent = 'Checking…';
        break;
      case 'no-release':
        statusText = 'No stable release is published yet.';
        detailText = `Pinloom ${currentVersion} is installed. When the first stable release is on GitHub, it will appear here.`;
        hintText = 'Stable releases come from github.com/Makerxm800/Pinloom/releases. Pinloom never downloads pre-releases here.';
        showCheck('Check again');
        showRelease(false);
        break;
      case 'up-to-date':
        statusText = `You have the latest stable release (v${check.latestVersion}).`;
        detailText = `Current version: v${currentVersion}`;
        hintText = 'Pinloom will offer an update when a newer stable release is published.';
        showCheck('Check again');
        showRelease(false);
        break;
      case 'available':
        statusText = `Pinloom ${check.latestVersion} is available.`;
        if (check.asset) {
          detailText = `You have v${currentVersion}. The update file for this computer is ${check.asset.name}${check.asset.size ? ` (${formatBytes(check.asset.size)})` : ''}.`;
          hintText = 'Pinloom downloads only the file for this operating system, over HTTPS from this repository’s GitHub release. It checks the SHA-256 checksum when GitHub publishes one.';
          downloadUpdateBtn.hidden = false;
          downloadUpdateBtn.querySelector('span').textContent = 'Download update';
          showCheck('Check again', false);
          showRelease(false);
        } else {
          detailText = check.unsupportedReason || 'No update file is published for this computer.';
          hintText = 'Open the stable release page to download a build for this computer manually.';
          showRelease(true);
          showCheck('Check again', false);
        }
        break;
      case 'downloading':
      case 'canceling':
        statusText = `Downloading Pinloom ${check.latestVersion}…`;
        detailText = check.asset
          ? `${check.asset.name}${check.asset.size ? ` · ${formatBytes(check.asset.size)}` : ''}`
          : '';
        updateProgressWrap.hidden = false;
        cancelDownloadBtn.hidden = false;
        cancelDownloadBtn.disabled = update.phase === 'canceling';
        cancelDownloadBtn.textContent = update.phase === 'canceling' ? 'Canceling…' : 'Cancel download';
        renderProgress();
        break;
      case 'downloaded': {
        const downloaded = update.downloaded;
        statusText = `Pinloom ${downloaded.version} is ready to install.`;
        detailText = `${downloaded.fileName} was downloaded (${formatBytes(downloaded.size)}). ${downloaded.verified ? 'The SHA-256 checksum matches the one published on GitHub.' : 'GitHub did not publish a checksum for this file.'}`;
        hintText = INSTALL_HINTS[downloaded.installKind] || INSTALL_HINTS['reveal-file'];
        installUpdateBtn.hidden = false;
        installUpdateBtn.querySelector('span').textContent = INSTALL_LABELS[downloaded.installKind] || 'Install update';
        if (update.installError) {
          updateStatus.className = 'update-status is-error';
          detailText = update.installError;
        }
        if (update.installMessage) hintText = update.installMessage;
        break;
      }
      case 'installing':
        statusText = 'Starting the update…';
        detailText = update.installMessage || '';
        updateStatus.className = 'update-status is-good';
        break;
      case 'check-error':
        statusText = 'Update check failed.';
        detailText = update.error || 'Please try again.';
        updateStatus.className = 'update-status is-error';
        hintText = 'Nothing was downloaded. You can also open the GitHub Releases page and download a build manually.';
        showCheck('Try again');
        showRelease(false);
        break;
      case 'download-error':
        statusText = 'Download failed.';
        detailText = update.error || 'Please try again.';
        updateStatus.className = 'update-status is-error';
        downloadUpdateBtn.hidden = false;
        downloadUpdateBtn.querySelector('span').textContent = 'Try download again';
        showCheck('Check again', false);
        showRelease(false);
        break;
      default:
        hintText = 'Update checks are manual. Pinloom contacts GitHub only when you press a button here. You can also download from the stable release page yourself.';
        showCheck('Check for updates');
        showRelease(false);
        break;
    }

    updateStatus.textContent = statusText;
    if (detailText) {
      updateDetail.hidden = false;
      updateDetail.textContent = detailText;
    }
    if (hintText) {
      updateHint.hidden = false;
      updateHint.textContent = hintText;
    }
  }

  function onUpdateProgress(progress) {
    if (!progress || typeof progress !== 'object') return;
    if (progress.phase === 'downloading' || progress.phase === 'done') {
      if (update.phase !== 'downloading' && update.phase !== 'canceling') return;
      update.progress = {
        percent: progress.percent,
        received: Number(progress.received) || 0,
        total: Number(progress.total) || 0
      };
      if (update.phase === 'downloading') renderProgress();
    }
  }

  async function checkForUpdates() {
    if (!info || ['checking', 'downloading', 'canceling', 'installing'].includes(update.phase)) return;
    if (bannerEl.dataset.source === 'action') hideBanner();
    update.phase = 'checking';
    update.check = null;
    update.downloaded = null;
    update.error = null;
    update.installError = null;
    update.installMessage = null;
    renderUpdate();
    try {
      const result = await api.checkForUpdates();
      if (!result || !result.ok) {
        update.phase = 'check-error';
        update.error = (result && result.error) || 'The update check failed.';
        renderUpdate();
        return;
      }
      update.check = result;
      if (result.noRelease) update.phase = 'no-release';
      else if (!result.updateAvailable) update.phase = 'up-to-date';
      else update.phase = 'available';
      renderUpdate();
    } catch (error) {
      console.error(error);
      update.phase = 'check-error';
      update.error = `The update check failed: ${error.message}`;
      renderUpdate();
    }
  }

  async function downloadUpdate() {
    if (!update.check || !update.check.asset || !['available', 'download-error'].includes(update.phase)) return;
    update.phase = 'downloading';
    update.error = null;
    update.installError = null;
    update.installMessage = null;
    update.progress = { percent: update.check.asset.size ? 0 : null, received: 0, total: update.check.asset.size || 0 };
    renderUpdate();
    try {
      const result = await api.downloadUpdate();
      if (result && result.ok) {
        update.downloaded = result;
        update.phase = 'downloaded';
        renderUpdate();
      } else if (result && result.canceled) {
        update.phase = 'available';
        renderUpdate();
        showToast('Download canceled.', 'info');
      } else {
        update.phase = 'download-error';
        update.error = (result && result.error) || 'The download failed.';
        renderUpdate();
      }
    } catch (error) {
      console.error(error);
      update.phase = 'download-error';
      update.error = `The download failed: ${error.message}`;
      renderUpdate();
    }
  }

  function cancelDownload() {
    if (update.phase !== 'downloading') return;
    update.phase = 'canceling';
    renderUpdate();
    api.cancelUpdateDownload().catch((error) => console.error(error));
  }

  async function installUpdate() {
    if (update.phase !== 'downloaded' || !update.downloaded) return;
    update.phase = 'installing';
    update.installError = null;
    update.installMessage = null;
    renderUpdate();
    try {
      const result = await api.installUpdate();
      if (result && result.ok) {
        update.installMessage = result.message || '';
        if (result.quitting) {
          update.phase = 'installing';
          renderUpdate();
          setBanner('update', 'Updating Pinloom', update.installMessage, 'info');
        } else {
          update.phase = 'downloaded';
          renderUpdate();
          showToast(update.installMessage || 'The update is ready in your file manager.', 'success', 4800);
        }
      } else {
        update.phase = 'downloaded';
        update.installError = (result && result.error) || 'Could not start the update.';
        renderUpdate();
        showActionError(update.installError);
      }
    } catch (error) {
      console.error(error);
      update.phase = 'downloaded';
      update.installError = `Could not start the update: ${error.message}`;
      renderUpdate();
      showActionError(update.installError);
    }
  }

  async function openReleasePage() {
    try {
      const result = await api.openReleasePage();
      if (!result || !result.ok) showToast((result && result.error) || 'Could not open the release page.', 'error');
    } catch (error) {
      console.error(error);
      showToast(`Could not open the release page: ${error.message}`, 'error');
    }
  }

  // ---------------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------------

  function showToast(message, kind = 'info', duration = 3400) {
    clearTimeout(toastTimer);
    toastEl.hidden = false;
    toastEl.textContent = message;
    toastEl.className = `toast${kind === 'error' ? ' is-error' : kind === 'success' ? ' is-success' : ''}`;
    if (duration > 0) {
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, duration);
    }
  }
})();
