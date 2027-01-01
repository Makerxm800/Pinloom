(() => {
  'use strict';

  const api = window.pinloomUI;
  const $ = (id) => document.getElementById(id);

  const captureBtn = $('captureBtn');
  const clearBtn = $('clearBtn');
  const searchInput = $('searchInput');
  const sortSelect = $('sortSelect');
  const noResultsState = $('noResultsState');
  const clearSearchBtn = $('clearSearchBtn');
  const statCount = $('statCount');
  const statSize = $('statSize');
  const navHistoryCount = $('navHistoryCount');
  const filterAllBtn = $('filterAll');
  const filterFavoritesBtn = $('filterFavorites');
  const retryBtn = $('retryBtn');
  const gridEl = $('grid');
  const loadingState = $('loadingState');
  const emptyState = $('emptyState');
  const errorState = $('errorState');
  const errorText = $('errorText');
  const countLabel = $('countLabel');
  const hotkeyLabel = $('hotkeyLabel');
  const emptyHotkey = $('emptyHotkey');
  const storageNote = $('infoStorage');
  const toastEl = $('toast');
  const cardTemplate = $('cardTemplate');

  let info = null;
  let entries = [];
  let loadedOnce = false;
  let loadToken = 0;
  let activeOperation = false;
  let toastTimer = null;
  let searchQuery = '';
  let sortMode = 'newest';
  let favoritesOnly = false;
  let viewMode = 'grid';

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
    retryBtn.addEventListener('click', () => loadHistory());
    clearBtn.addEventListener('click', clearHistory);
    gridEl.addEventListener('click', onGridClick);
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value.trim().toLowerCase();
      render();
    });
    sortSelect.addEventListener('change', () => {
      sortMode = sortSelect.value;
      render();
    });
    const viewGridBtn = $('viewGridBtn');
    const viewListBtn = $('viewListBtn');
    if (viewGridBtn) viewGridBtn.addEventListener('click', () => setViewMode('grid', true));
    if (viewListBtn) viewListBtn.addEventListener('click', () => setViewMode('list', true));
    gridEl.addEventListener('dblclick', async (event) => {
      const card = event.target.closest('.shot');
      if (!card || event.target.closest('button')) return;
      try {
        const result = await api.openHistory(card.dataset.id);
        if (result && !result.ok && result.error) showToast(result.error, 'error');
      } catch (error) {
        showToast(`Could not open this capture: ${error.message}`, 'error');
      }
    });
    filterAllBtn.addEventListener('click', () => setFavoritesOnly(false));
    filterFavoritesBtn.addEventListener('click', () => setFavoritesOnly(true));
    clearSearchBtn.addEventListener('click', () => {
      searchInput.value = '';
      searchQuery = '';
      render();
      searchInput.focus();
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
    const shortcutKeys = {
      capture: info.settings && info.settings.hotkey,
      paste: info.settings && info.settings.pasteHotkey,
      togglePins: info.settings && info.settings.togglePinsHotkey,
      repeatRegion: info.settings && info.settings.repeatRegionHotkey
    };
    for (const [action, accelerator] of Object.entries(shortcutKeys)) {
      const row = document.querySelector(`[data-shortcut-row="${action}"]`);
      const key = document.querySelector(`[data-shortcut-key="${action}"]`);
      if (!row || !key) continue;
      row.hidden = !accelerator;
      if (accelerator) key.textContent = prettyHotkey(accelerator);
    }
    if (storageNote) {
      const activeDir = (info.portable && info.portable.activeDataDir) || info.dataDir || '';
      storageNote.textContent = info.portable && info.portable.enabled
        ? `Portable mode · ${activeDir}`
        : `Profile storage · ${activeDir}`;
      storageNote.title = activeDir;
    }
    const savedView = info.settings && info.settings.historyView === 'list' ? 'list' : 'grid';
    if (savedView !== viewMode) setViewMode(savedView, false);
  }

  async function loadHistory() {
    const token = ++loadToken;
    if (!loadedOnce) {
      loadingState.hidden = false;
      emptyState.hidden = true;
      errorState.hidden = true;
      noResultsState.hidden = true;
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
    noResultsState.hidden = true;
    gridEl.hidden = true;
    clearBtn.hidden = true;
    errorText.textContent = message;
    errorState.hidden = false;
    countLabel.textContent = 'History unavailable';
  }

  function setViewMode(mode, persist) {
    viewMode = mode === 'list' ? 'list' : 'grid';
    gridEl.classList.toggle('is-list', viewMode === 'list');
    const viewGridBtn = $('viewGridBtn');
    const viewListBtn = $('viewListBtn');
    if (viewGridBtn) {
      viewGridBtn.classList.toggle('is-active', viewMode === 'grid');
      viewGridBtn.setAttribute('aria-pressed', String(viewMode === 'grid'));
    }
    if (viewListBtn) {
      viewListBtn.classList.toggle('is-active', viewMode === 'list');
      viewListBtn.setAttribute('aria-pressed', String(viewMode === 'list'));
    }
    if (window.pinloomShell && window.pinloomShell.moveAllIndicators) {
      requestAnimationFrame(window.pinloomShell.moveAllIndicators);
    }
    render();
    if (persist && api.setHistoryView) {
      api.setHistoryView(viewMode).catch((error) => console.error(error));
    }
  }

  function setFavoritesOnly(value) {
    favoritesOnly = Boolean(value);
    filterAllBtn.classList.toggle('is-active', !favoritesOnly);
    filterAllBtn.setAttribute('aria-pressed', String(!favoritesOnly));
    filterFavoritesBtn.classList.toggle('is-active', favoritesOnly);
    filterFavoritesBtn.setAttribute('aria-pressed', String(favoritesOnly));
    if (window.pinloomShell && window.pinloomShell.moveAllIndicators) {
      requestAnimationFrame(window.pinloomShell.moveAllIndicators);
    }
    render();
  }

  function visibleEntries() {
    let list = entries.slice();
    if (favoritesOnly) list = list.filter((entry) => entry.favorite);
    if (searchQuery) {
      list = list.filter((entry) => {
        const haystack = [
          formatDate(entry.createdAt),
          new Date(entry.createdAt).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
          entry.width && entry.height ? `${entry.width} × ${entry.height} ${entry.width}x${entry.height}` : '',
          formatBytes(entry.bytes)
        ].join(' ').toLowerCase();
        return searchQuery.split(/\s+/).every((word) => haystack.includes(word));
      });
    }
    if (sortMode === 'oldest') list.sort((a, b) => a.createdAt - b.createdAt);
    else if (sortMode === 'largest') list.sort((a, b) => (b.bytes || 0) - (a.bytes || 0));
    else if (sortMode === 'smallest') list.sort((a, b) => (a.bytes || 0) - (b.bytes || 0));
    else list.sort((a, b) => b.createdAt - a.createdAt);
    return list;
  }

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${Math.round(value / 102.4) / 10} KB`;
    return `${Math.round(value / (1024 * 102.4)) / 10} MB`;
  }

  function render() {
    loadingState.hidden = true;
    errorState.hidden = true;
    gridEl.replaceChildren();

    const visible = visibleEntries();
    const fragment = document.createDocumentFragment();
    visible.forEach((entry, index) => {
      const card = buildCard(entry);
      card.style.animationDelay = `${Math.min(index, 11) * 28}ms`;
      fragment.appendChild(card);
    });
    gridEl.appendChild(fragment);

    const hasEntries = entries.length > 0;
    const hasVisible = visible.length > 0;
    gridEl.hidden = !hasVisible;
    emptyState.hidden = hasEntries;
    noResultsState.hidden = !(hasEntries && !hasVisible && !favoritesOnly);
    clearBtn.hidden = !hasEntries;
    searchInput.disabled = !hasEntries;
    sortSelect.disabled = !hasEntries;

    const totalBytes = entries.reduce((sum, entry) => sum + (Number(entry.bytes) || 0), 0);
    statCount.textContent = String(entries.length);
    statSize.textContent = formatBytes(totalBytes);
    navHistoryCount.hidden = !hasEntries;
    navHistoryCount.textContent = String(entries.length);

    if (!hasEntries) {
      countLabel.textContent = 'No captures yet — your snips will live here.';
    } else if (favoritesOnly && !hasVisible) {
      countLabel.textContent = 'No favorites yet — star a capture to keep it here.';
    } else if (searchQuery || favoritesOnly) {
      countLabel.textContent = `${visible.length} of ${entries.length} ${entries.length === 1 ? 'capture' : 'captures'} match “${searchInput.value.trim()}”`;
    } else {
      countLabel.textContent = `${entries.length} ${entries.length === 1 ? 'capture' : 'captures'} · stored only on this computer`;
    }
  }

  function buildCard(entry) {
    const node = cardTemplate.content.firstElementChild.cloneNode(true);
    const timeLabel = formatDate(entry.createdAt);
    node.dataset.id = entry.id;
    node.querySelector('.shot-time').textContent = timeLabel;
    node.querySelector('.shot-time').dateTime = new Date(entry.createdAt).toISOString();
    node.querySelector('.shot-dims').textContent = entry.width && entry.height ? `${entry.width} × ${entry.height}` : 'PNG';
    node.classList.toggle('is-favorite', Boolean(entry.favorite));
    const starBtn = node.querySelector('[data-action="favorite"]');
    if (starBtn) {
      starBtn.classList.toggle('is-active', Boolean(entry.favorite));
      starBtn.setAttribute('aria-pressed', String(Boolean(entry.favorite)));
      starBtn.title = entry.favorite ? 'Remove from favorites' : 'Mark as favorite';
      starBtn.setAttribute('aria-label', entry.favorite ? 'Remove from favorites' : 'Mark as favorite');
    }
    const sizeEl = node.querySelector('.shot-size');
    if (sizeEl) {
      const megapixels = entry.width && entry.height ? (entry.width * entry.height) / 1000000 : 0;
      sizeEl.textContent = [
        entry.bytes ? formatBytes(entry.bytes) : '',
        megapixels >= 0.1 ? `${Math.round(megapixels * 10) / 10} MP` : ''
      ].filter(Boolean).join(' · ');
    }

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
        if (result && result.ok) {
          showToast('Copied to clipboard.', 'success');
          const label = button.querySelector('span');
          if (label) {
            const original = label.textContent;
            label.textContent = 'Copied';
            button.classList.add('is-done');
            setTimeout(() => { label.textContent = original; button.classList.remove('is-done'); }, 1400);
          }
        }
      } else if (action === 'pin') {
        result = await api.pinHistory(id);
        if (result && result.ok) {
          showToast('Pinned to screen.', 'success');
          button.classList.add('is-done');
          setTimeout(() => button.classList.remove('is-done'), 1400);
        }
      } else if (action === 'save') {
        result = await api.saveHistoryAs(id);
        if (result && result.ok) {
          const fileName = String(result.path || '').split(/[\\/]/).pop();
          showToast(fileName ? `Saved as ${fileName}.` : 'Saved.', 'success');
        }
      } else if (action === 'favorite') {
        button.classList.remove('is-popping');
        void button.offsetWidth;
        button.classList.add('is-popping');
        result = await api.toggleFavorite(id);
        if (result && result.ok) showToast(result.favorite ? 'Added to favorites.' : 'Removed from favorites.', 'success');
      } else if (action === 'reveal') {
        result = await api.revealHistory(id);
        if (result && result.ok) showToast('Shown in folder.', 'success');
      } else if (action === 'delete') {
        if (!window.confirm('Delete this capture from history? This cannot be undone.')) return;
        card.classList.add('is-deleting');
        await new Promise((resolve) => setTimeout(resolve, 230));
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
