(() => {
  'use strict';

  const api = window.pinloomUI;
  const $ = (id) => document.getElementById(id);

  const captureBtn = $('captureBtn');
  const settingsBtn = $('settingsBtn');
  const clearBtn = $('clearBtn');
  const retryBtn = $('retryBtn');
  const gridEl = $('grid');
  const loadingState = $('loadingState');
  const emptyState = $('emptyState');
  const errorState = $('errorState');
  const errorText = $('errorText');
  const countLabel = $('countLabel');
  const hotkeyLabel = $('hotkeyLabel');
  const emptyHotkey = $('emptyHotkey');
  const storageNote = $('storageNote');
  const toastEl = $('toast');
  const cardTemplate = $('cardTemplate');

  let info = null;
  let entries = [];
  let loadedOnce = false;
  let loadToken = 0;
  let activeOperation = false;
  let toastTimer = null;

  bindEvents();
  api.onHistoryChanged(() => { loadHistory(); });
  api.onInfo((nextInfo) => { applyInfo(nextInfo); });
  init();

  async function init() {
    await refreshInfo();
    await loadHistory();
  }

  function bindEvents() {
    captureBtn.addEventListener('click', () => api.capture());
    settingsBtn.addEventListener('click', () => api.openSettings());
    retryBtn.addEventListener('click', () => loadHistory());
    clearBtn.addEventListener('click', clearHistory);
    gridEl.addEventListener('click', onGridClick);
    window.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === ',') {
        event.preventDefault();
        api.openSettings();
      }
    });
  }

  async function refreshInfo() {
    try {
      const nextInfo = await api.getInfo();
      if (nextInfo) applyInfo(nextInfo);
    } catch (error) {
      console.error(error);
    }
  }

  function prettyHotkey(accelerator) {
    if (!accelerator) return '—';
    const modifier = info && info.platform === 'darwin' ? 'Cmd' : 'Ctrl';
    return String(accelerator).replace(/CommandOrControl|CmdOrCtrl/g, modifier);
  }

  function applyInfo(nextInfo) {
    info = nextInfo;
    const label = prettyHotkey(info.settings && info.settings.hotkey);
    hotkeyLabel.textContent = label;
    emptyHotkey.textContent = label;
    if (info.portable && info.portable.enabled) {
      storageNote.textContent = 'Portable mode · stored beside the app';
    } else {
      storageNote.textContent = 'Stored on this computer';
    }
    storageNote.title = info.dataDir ? `History folder: ${info.dataDir}` : '';
  }

  async function loadHistory() {
    const token = ++loadToken;
    if (!loadedOnce) {
      loadingState.hidden = false;
      emptyState.hidden = true;
      errorState.hidden = true;
      gridEl.hidden = true;
    }
    try {
      const result = await api.listHistory();
      if (token !== loadToken) return;
      if (result && result.error) throw new Error(result.error);
      entries = result && Array.isArray(result.entries) ? result.entries : [];
      loadedOnce = true;
      render();
    } catch (error) {
      if (token !== loadToken) return;
      console.error(error);
      loadedOnce = true;
      if (entries.length) {
        showToast(`Could not refresh history: ${error.message}`, 'error');
      } else {
        showError(error.message || 'The history folder is not available.');
      }
    }
  }

  function showError(message) {
    loadingState.hidden = true;
    emptyState.hidden = true;
    gridEl.hidden = true;
    clearBtn.hidden = true;
    errorText.textContent = message;
    errorState.hidden = false;
    countLabel.textContent = 'History unavailable';
  }

  function render() {
    loadingState.hidden = true;
    errorState.hidden = true;
    gridEl.replaceChildren();

    const fragment = document.createDocumentFragment();
    for (const entry of entries) fragment.appendChild(buildCard(entry));
    gridEl.appendChild(fragment);

    const hasEntries = entries.length > 0;
    gridEl.hidden = !hasEntries;
    emptyState.hidden = hasEntries;
    clearBtn.hidden = !hasEntries;
    countLabel.textContent = hasEntries
      ? `${entries.length} ${entries.length === 1 ? 'capture' : 'captures'} · newest first`
      : 'No captures yet';
  }

  function buildCard(entry) {
    const node = cardTemplate.content.firstElementChild.cloneNode(true);
    const timeLabel = formatDate(entry.createdAt);
    node.dataset.id = entry.id;
    node.querySelector('.shot-time').textContent = timeLabel;
    node.querySelector('.shot-time').dateTime = new Date(entry.createdAt).toISOString();
    node.querySelector('.shot-dims').textContent = entry.width && entry.height ? `${entry.width} × ${entry.height}` : 'PNG';

    const img = node.querySelector('.shot-thumb');
    const fallback = node.querySelector('.shot-thumb-fallback');
    const showFallback = () => {
      img.hidden = true;
      fallback.hidden = false;
    };
    if (entry.thumbDataUrl) {
      img.alt = `Screenshot from ${timeLabel}`;
      img.addEventListener('error', showFallback, { once: true });
      img.src = entry.thumbDataUrl;
    } else {
      showFallback();
    }
    return node;
  }

  function formatDate(timestamp) {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return 'Unknown time';
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const dayDiff = Math.round((startOfToday - startOfDate) / 86400000);
    const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (dayDiff === 0) return `Today, ${time}`;
    if (dayDiff === 1) return `Yesterday, ${time}`;
    if (dayDiff > 1 && dayDiff < 7) {
      return `${date.toLocaleDateString([], { weekday: 'long' })}, ${time}`;
    }
    const day = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
    return `${day}, ${date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()} `}${time}`.replace('  ', ' ');
  }

  function setCardBusy(card, busy) {
    card.classList.toggle('is-busy', busy);
    for (const button of card.querySelectorAll('button')) button.disabled = busy;
  }

  async function onGridClick(event) {
    const button = event.target.closest('button[data-action]');
    if (!button || activeOperation) return;
    const card = button.closest('.shot');
    if (!card) return;
    const id = card.dataset.id;
    const action = button.dataset.action;
    activeOperation = true;
    setCardBusy(card, true);
    try {
      let result;
      if (action === 'copy') {
        result = await api.copyHistory(id);
        if (result && result.ok) showToast('Copied to clipboard.', 'success');
      } else if (action === 'pin') {
        result = await api.pinHistory(id);
        if (result && result.ok) showToast('Pinned to screen.', 'success');
      } else if (action === 'save') {
        result = await api.saveHistoryAs(id);
        if (result && result.ok) {
          const fileName = String(result.path || '').split(/[\\/]/).pop();
          showToast(fileName ? `Saved as ${fileName}.` : 'Saved.', 'success');
        }
      } else if (action === 'delete') {
        result = await api.deleteHistory(id);
        if (result && result.ok) showToast('Capture deleted.', 'success');
        else showToast((result && result.error) || 'Could not delete this capture.', 'error');
        return;
      } else {
        return;
      }
      if (result && !result.ok && !result.canceled) {
        showToast(result.error || 'The action failed.', 'error');
      }
    } catch (error) {
      console.error(error);
      showToast(`The action failed: ${error.message}`, 'error');
    } finally {
      activeOperation = false;
      if (card.isConnected) setCardBusy(card, false);
    }
  }

  async function clearHistory() {
    if (!entries.length || activeOperation) return;
    const confirmed = window.confirm(`Delete all ${entries.length} ${entries.length === 1 ? 'capture' : 'captures'} from history? This cannot be undone.`);
    if (!confirmed) return;
    activeOperation = true;
    clearBtn.disabled = true;
    try {
      const result = await api.clearHistory();
      if (result && result.ok) showToast('History cleared.', 'success');
      else showToast((result && result.error) || 'Could not clear history.', 'error');
    } catch (error) {
      console.error(error);
      showToast(`Could not clear history: ${error.message}`, 'error');
    } finally {
      activeOperation = false;
      clearBtn.disabled = false;
    }
  }

  function showToast(message, kind = 'info', duration = 3200) {
    clearTimeout(toastTimer);
    toastEl.hidden = false;
    toastEl.textContent = message;
    toastEl.className = `toast${kind === 'error' ? ' is-error' : kind === 'success' ? ' is-success' : ''}`;
    if (duration > 0) {
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, duration);
    }
  }
})();
