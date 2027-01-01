(() => {
  'use strict';

  const pinParams = new URLSearchParams(window.location.search);
  document.documentElement.dataset.theme = pinParams.get('theme') === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.style = pinParams.get('style') || 'pinloom';
  document.documentElement.dataset.corner = pinParams.get('corner') || 'rounded';
  const api = window.pinloomPin;
  const PinContent = window.PinloomPinContent;
  const $ = (id) => document.getElementById(id);

  const pinEl = $('pin');
  const mediaEl = $('pinMedia');
  const imageEl = $('pinImage');
  const colorEl = $('pinColor');
  const colorLabelEl = $('pinColorLabel');
  const textEl = $('pinText');
  const richEl = $('pinRich');
  const toolbarEl = $('pinToolbar');
  const opacityRange = $('opacityRange');
  const opacityValue = $('opacityValue');
  const transformSep = $('transformSep');
  const rotateBtn = $('rotateBtn');
  const flipHBtn = $('flipHBtn');
  const flipVBtn = $('flipVBtn');
  const recogniseSep = $('recogniseSep');
  const ocrBtn = $('ocrBtn');
  const qrBtn = $('qrBtn');
  const thumbBtn = $('thumbBtn');
  const throughBtn = $('throughBtn');
  const resultPanel = $('resultPanel');
  const resultTitle = $('resultTitle');
  const resultStatus = $('resultStatus');
  const resultBody = $('resultBody');
  const resultActions = $('resultActions');
  const resultCopyBtn = $('resultCopyBtn');
  const resultPinBtn = $('resultPinBtn');
  const resultCloseBtn = $('resultCloseBtn');
  const groupBtn = $('groupBtn');
  const groupBadge = $('groupBadge');
  const groupPanel = $('groupPanel');
  const groupList = $('groupList');
  const groupHint = $('groupHint');
  const closeBtn = $('closeBtn');
  const copyContentBtn = $('copyContentBtn');
  const tipEl = document.querySelector('.pin-tip');
  const errorEl = $('pinError');
  const errorTextEl = $('pinErrorText');
  const errorCloseBtn = $('pinErrorClose');
  const handles = Array.from(document.querySelectorAll('.pin-handle'));
  const transformButtons = [rotateBtn, flipHBtn, flipVBtn];

  let state = null;
  let drag = null;
  let resize = null;
  let ready = false;
  let groupInfo = null;
  let groupPanelOpen = false;
  let resultPanelOpen = false;
  let result = null;
  let resultBusy = false;
  let resultStatusTimer = null;
  let view = { thumbnail: false, clickThrough: false };

  bindBaseEvents();
  boot();

  async function boot() {
    try {
      state = await api.getState();
      if (!state || !state.kind) throw new Error('This pin is no longer available.');
      await applyContent(state);
      const percent = clampPercent(state.opacity * 100);
      applyOpacity(percent, false);
      applyGroupMeta(state);
      applyTransform(state.transform || defaultTransform());
      applyView(state.view || view);
      ready = true;
    } catch (error) {
      console.error(error);
      showError('Could not load this pin. Press Esc to close.');
    }
  }

  async function applyContent(nextState) {
    const kind = nextState.kind;
    pinEl.classList.add(`kind-${kind}`);
    if (tipEl) {
      tipEl.textContent = kind === 'image' || kind === 'gif'
        ? 'Drag to move · Arrows nudge · Shift+arrows = 10px · Scroll to zoom · R rotate · H / V flip · T thumbnail · X click-through · G groups'
        : 'Drag to move · Arrows nudge · Shift+arrows = 10px · Wheel to zoom · T thumbnail · X click-through · G groups';
    }
    if (kind === 'color') {
      mediaEl.hidden = true;
      textEl.hidden = true;
      richEl.hidden = true;
      colorEl.hidden = false;
      imageEl.hidden = true;
      colorEl.style.backgroundColor = nextState.color;
      colorEl.style.color = nextState.textColor || '#ffffff';
      colorLabelEl.textContent = nextState.label || nextState.color;
      document.title = `Pinloom — ${nextState.color}`;
      setTransformControlsVisible(false);
      setRecogniseVisible(false);
      copyContentBtn.hidden = false;
      return;
    }
    if (kind === 'text') {
      mediaEl.hidden = true;
      colorEl.hidden = true;
      richEl.hidden = true;
      textEl.hidden = false;
      imageEl.hidden = true;
      textEl.textContent = nextState.text || '';
      document.title = PinContent.makePinTitle('text', nextState.text || '');
      setTransformControlsVisible(false);
      setRecogniseVisible(false);
      copyContentBtn.hidden = false;
      return;
    }
    if (kind === 'html') {
      mediaEl.hidden = true;
      colorEl.hidden = true;
      textEl.hidden = true;
      richEl.hidden = false;
      imageEl.hidden = true;
      richEl.innerHTML = PinContent.sanitizeRichText(nextState.html || '');
      document.title = PinContent.makePinTitle('html', PinContent.htmlToText(nextState.html || ''));
      setTransformControlsVisible(false);
      setRecogniseVisible(false);
      copyContentBtn.hidden = false;
      return;
    }
    if (!nextState.imageDataUrl) throw new Error('This pin is no longer available.');
    colorEl.hidden = true;
    textEl.hidden = true;
    richEl.hidden = true;
    mediaEl.hidden = false;
    imageEl.hidden = false;
    imageEl.src = nextState.imageDataUrl;
    await imageEl.decode();
    document.title = kind === 'gif'
      ? (nextState.animated ? `Pinloom — Animated GIF (${nextState.frames} frames)` : 'Pinloom — GIF pin')
      : 'Pinloom — Image pin';
    setTransformControlsVisible(true);
    setRecogniseVisible(true);
    copyContentBtn.hidden = true;
  }

  function setTransformControlsVisible(visible) {
    transformSep.hidden = !visible;
    for (const button of transformButtons) button.hidden = !visible;
  }

  function setRecogniseVisible(visible) {
    recogniseSep.hidden = !visible;
    ocrBtn.hidden = !visible;
    qrBtn.hidden = !visible;
  }

  // ---------------------------------------------------------------------------
  // Thumbnail, click-through, text and code results
  // ---------------------------------------------------------------------------

  function applyView(next) {
    const source = next && typeof next === 'object' ? next : {};
    view = { thumbnail: Boolean(source.thumbnail), clickThrough: Boolean(source.clickThrough) };
    if (source.cornerShape) document.documentElement.dataset.corner = source.cornerShape;
    if (source.style) document.documentElement.dataset.style = source.style;
    if (source.theme) document.documentElement.dataset.theme = source.theme === 'light' ? 'light' : 'dark';
    pinEl.classList.toggle('thumbnail', view.thumbnail);
    pinEl.classList.toggle('click-through', view.clickThrough);
    thumbBtn.setAttribute('aria-pressed', view.thumbnail ? 'true' : 'false');
    throughBtn.setAttribute('aria-pressed', view.clickThrough ? 'true' : 'false');
    if (view.clickThrough) {
      closeGroupPanel();
      closeResultPanel();
    }
  }

  async function toggleThumbnail() {
    if (!ready) return;
    try {
      const response = await api.toggleThumbnail();
      if (response && response.ok && response.view) applyView(response.view);
    } catch (error) {
      console.error('Could not change thumbnail mode:', error);
    }
  }

  async function toggleClickThrough() {
    if (!ready) return;
    try {
      const response = await api.toggleClickThrough();
      if (response && response.ok && response.view) applyView(response.view);
    } catch (error) {
      console.error('Could not change click-through:', error);
    }
  }

  function setResultStatus(message, kind = 'info') {
    if (resultStatusTimer) {
      clearTimeout(resultStatusTimer);
      resultStatusTimer = null;
    }
    if (!message) {
      resultStatus.hidden = true;
      resultStatus.textContent = '';
      return;
    }
    resultStatus.hidden = false;
    resultStatus.className = `result-status${kind === 'error' ? ' is-error' : kind === 'warn' ? ' is-warn' : ''}`;
    resultStatus.textContent = message;
  }

  function openResultPanel(title) {
    resultPanelOpen = true;
    result = null;
    resultBody.textContent = '';
    resultActions.hidden = true;
    resultTitle.textContent = title;
    setResultStatus('');
    resultPanel.hidden = false;
  }

  function closeResultPanel() {
    if (!resultPanelOpen) return;
    resultPanelOpen = false;
    result = null;
    resultPanel.hidden = true;
    resultBody.textContent = '';
    setResultStatus('');
  }

  function showResultText(text) {
    resultBody.textContent = '';
    const pre = document.createElement('pre');
    pre.className = 'result-text';
    pre.textContent = text;
    resultBody.appendChild(pre);
  }

  function showResultCodes(codes) {
    resultBody.textContent = '';
    for (const code of codes) {
      const item = document.createElement('div');
      item.className = 'result-code';
      const badge = document.createElement('span');
      badge.className = 'result-code-format';
      badge.textContent = code.format || 'Code';
      const value = document.createElement('span');
      value.className = 'result-code-text';
      value.textContent = code.text;
      item.append(badge, value);
      resultBody.appendChild(item);
    }
  }

  async function runOcr() {
    if (!ready || resultBusy || !state || (state.kind !== 'image' && state.kind !== 'gif')) return;
    resultBusy = true;
    openResultPanel('Text from this pin');
    setResultStatus('Reading text…');
    ocrBtn.disabled = true; qrBtn.disabled = true;
    try {
      const response = await api.recognizeText();
      if (!resultPanelOpen) return;
      if (response && response.ok) {
        const text = response.text || '';
        if (!text) {
          setResultStatus(response.warning || 'No text was found in this image.', 'warn');
          return;
        }
        result = { text, canPin: true };
        showResultText(text);
        setResultStatus('');
        resultActions.hidden = false;
        resultPinBtn.hidden = false;
      } else {
        setResultStatus((response && response.error) || 'Text recognition failed.', 'error');
      }
    } catch (error) {
      if (resultPanelOpen) setResultStatus(`Text recognition failed: ${error.message}`, 'error');
    } finally {
      resultBusy = false;
      ocrBtn.disabled = false; qrBtn.disabled = false;
    }
  }

  async function runQr() {
    if (!ready || resultBusy || !state || (state.kind !== 'image' && state.kind !== 'gif')) return;
    resultBusy = true;
    openResultPanel('Codes in this pin');
    setResultStatus('Scanning…');
    qrBtn.disabled = true; ocrBtn.disabled = true;
    try {
      const response = await api.scanCodes();
      if (!resultPanelOpen) return;
      if (response && response.ok) {
        const codes = Array.isArray(response.codes) ? response.codes : [];
        if (!codes.length) {
          setResultStatus(response.warning || 'No QR code or barcode was found in this image.', 'warn');
          return;
        }
        result = { text: codes.map((code) => code.text).join('\n'), canPin: true };
        showResultCodes(codes);
        setResultStatus('');
        resultActions.hidden = false;
        resultPinBtn.hidden = false;
      } else {
        setResultStatus((response && response.error) || 'Code scanning failed.', 'error');
      }
    } catch (error) {
      if (resultPanelOpen) setResultStatus(`Code scanning failed: ${error.message}`, 'error');
    } finally {
      resultBusy = false;
      qrBtn.disabled = false; ocrBtn.disabled = false;
    }
  }

  async function copyResult() {
    if (!result || !result.text) return;
    try {
      const response = await api.copyText(result.text);
      if (response && response.ok) setResultStatus('Copied to the clipboard.');
      else setResultStatus((response && response.error) || 'Could not copy the text.', 'error');
    } catch (error) {
      setResultStatus(`Could not copy the text: ${error.message}`, 'error');
    }
  }

  async function pinResult() {
    if (!result || !result.text || !result.canPin) return;
    try {
      const response = await api.pinText(result.text);
      if (response && response.ok) setResultStatus('Pinned as a new text pin.');
      else setResultStatus((response && response.error) || 'Could not pin the text.', 'error');
    } catch (error) {
      setResultStatus(`Could not pin the text: ${error.message}`, 'error');
    }
  }

  function canTransform() {
    return Boolean(ready && state && (state.kind === 'image' || state.kind === 'gif'));
  }

  function clampPercent(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 100;
    return Math.max(30, Math.min(100, Math.round(numeric)));
  }

  function applyOpacity(percent, notify = true) {
    const value = clampPercent(percent);
    const ratio = String(value / 100);
    mediaEl.style.opacity = ratio;
    colorEl.style.opacity = ratio;
    textEl.style.opacity = ratio;
    richEl.style.opacity = ratio;
    opacityRange.value = String(value);
    opacityValue.textContent = `${value}%`;
    if (state) state.opacity = value / 100;
    if (notify) api.setOpacity(value / 100);
  }

  // ---------------------------------------------------------------------------
  // Rotate, flip and group metadata
  // ---------------------------------------------------------------------------

  function defaultTransform() {
    return { rotation: 0, flipH: false, flipV: false };
  }

  function normalizeTransform(input) {
    const source = input && typeof input === 'object' ? input : {};
    const numeric = Number(source.rotation);
    const steps = Number.isFinite(numeric) ? Math.round(numeric / 90) : 0;
    return {
      rotation: ((steps * 90) % 360 + 360) % 360,
      flipH: Boolean(source.flipH),
      flipV: Boolean(source.flipV)
    };
  }

  function applyTransform(next) {
    if (!state) return;
    state.transform = normalizeTransform(next);
    layoutMedia();
  }

  function layoutMedia() {
    if (!state || (state.kind !== 'image' && state.kind !== 'gif')) return;
    const transform = state.transform || defaultTransform();
    const quarterTurn = transform.rotation === 90 || transform.rotation === 270;
    const width = window.innerWidth;
    const height = window.innerHeight;
    mediaEl.style.width = `${quarterTurn ? height : width}px`;
    mediaEl.style.height = `${quarterTurn ? width : height}px`;
    mediaEl.style.transform = `translate(-50%, -50%) rotate(${transform.rotation}deg) scaleX(${transform.flipH ? -1 : 1}) scaleY(${transform.flipV ? -1 : 1})`;
  }

  async function rotateBy(direction) {
    if (!canTransform()) return;
    try {
      const result = await api.rotate(direction);
      if (result && result.ok && result.transform) applyTransform(result.transform);
    } catch (error) {
      console.error('Could not rotate the pin:', error);
    }
  }

  async function flip(axis) {
    if (!canTransform()) return;
    try {
      const result = await api.flip(axis);
      if (result && result.ok && result.transform) applyTransform(result.transform);
    } catch (error) {
      console.error('Could not flip the pin:', error);
    }
  }

  function applyGroupMeta(meta) {
    if (!state) return;
    const source = meta && typeof meta === 'object' ? meta : {};
    state.groupId = source.groupId || null;
    state.groupLabel = source.groupLabel || '';
    state.groupBadge = source.groupBadge || '';
    state.groupCount = Number(source.groupCount) || 0;
    groupBadge.hidden = !state.groupBadge;
    groupBadge.textContent = state.groupBadge;
    groupBtn.setAttribute('aria-expanded', groupPanelOpen ? 'true' : 'false');
    groupBtn.title = state.groupLabel ? `Pin groups — in ${state.groupLabel}` : 'Pin groups (G)';
    groupBtn.setAttribute('aria-label', state.groupLabel ? `Pin groups, in ${state.groupLabel}` : 'Pin groups');
  }

  function applyGroupResponse(info) {
    if (!info) return;
    const groups = Array.isArray(info.groups) ? info.groups : [];
    const own = groups.find((group) => group.id === (info.groupId || null));
    applyGroupMeta({
      groupId: info.groupId || null,
      groupLabel: info.groupLabel || '',
      groupBadge: info.groupBadge || '',
      groupCount: own ? own.count : 0
    });
    groupInfo = { groupId: state.groupId, groups };
  }

  async function refreshGroups() {
    if (!ready) return;
    try {
      const info = await api.getGroupInfo();
      if (info && info.ok) {
        applyGroupResponse(info);
        if (groupPanelOpen) renderGroupPanel();
      }
    } catch (error) {
      console.error('Could not read pin groups:', error);
    }
  }

  function openGroupPanel() {
    if (!ready) return;
    groupPanelOpen = true;
    pinEl.classList.add('group-open');
    groupPanel.hidden = false;
    groupBtn.setAttribute('aria-expanded', 'true');
    renderGroupPanel();
    refreshGroups();
  }

  function closeGroupPanel() {
    if (!groupPanelOpen) return;
    groupPanelOpen = false;
    pinEl.classList.remove('group-open');
    groupPanel.hidden = true;
    groupBtn.setAttribute('aria-expanded', 'false');
  }

  function toggleGroupPanel() {
    if (groupPanelOpen) closeGroupPanel();
    else openGroupPanel();
  }

  function renderGroupPanel() {
    groupList.textContent = '';
    const info = groupInfo || { groupId: state.groupId, groups: [] };
    const groups = Array.isArray(info.groups) ? info.groups : [];
    const titleEl = groupPanel.querySelector('.group-panel-title');
    if (titleEl) titleEl.textContent = state.groupLabel ? `Pin groups · ${state.groupLabel}` : 'Pin groups';

    const addOption = (label, dataset, action, className = 'group-option') => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = className;
      button.textContent = label;
      for (const [key, value] of Object.entries(dataset)) button.dataset[key] = value;
      button.addEventListener('click', action);
      groupList.appendChild(button);
      return button;
    };

    if (!state.groupId) {
      addOption('New group', { groupAction: 'new' }, () => chooseGroup('new'));
    } else {
      addOption(`Leave ${state.groupLabel || 'group'}`, { groupAction: 'leave' }, () => chooseGroup('leave'));
    }
    for (const group of groups) {
      if (group.id === state.groupId) continue;
      addOption(`Join ${group.label} (${group.count})`, { groupAction: 'join', groupId: group.id }, () => chooseGroup('join', group.id));
    }
    if (state.groupId) {
      addOption('Close all pins in group', { groupAction: 'close' }, () => {
        closeGroupPanel();
        api.closeGroup();
      }, 'group-option group-danger');
    }
    groupHint.textContent = state.groupId
      ? `Moves apply to all ${state.groupCount || 1} pins in ${state.groupLabel || 'this group'}. Rotate and flip affect image pins in the group.`
      : 'Group pins so they move together. Rotate and flip also apply to grouped image pins.';
  }

  async function chooseGroup(action, groupId = null) {
    try {
      const result = await api.setGroup({ action, groupId });
      if (result && result.ok) {
        applyGroupResponse(result);
        closeGroupPanel();
      } else if (result && result.error) {
        console.error('Pin group change failed:', result.error);
      }
    } catch (error) {
      console.error('Pin group change failed:', error);
    }
  }

  function showError(message) {
    if (tipEl) tipEl.hidden = true;
    toolbarEl.hidden = true;
    groupPanel.hidden = true;
    resultPanel.hidden = true;
    colorEl.hidden = true;
    textEl.hidden = true;
    richEl.hidden = true;
    mediaEl.hidden = true;
    imageEl.hidden = true;
    for (const handle of handles) handle.hidden = true;
    errorTextEl.textContent = message;
    errorEl.hidden = false;
  }

  // ---------------------------------------------------------------------------
  // Drag
  // ---------------------------------------------------------------------------

  function onPinPointerDown(event) {
    if (!ready || !state || event.button !== 0) return;
    if (event.target.closest('.pin-toolbar, .pin-group-panel, .pin-result-panel, .pin-handle, .pin-error, a')) return;
    event.preventDefault();
    if (drag || resize) return;
    drag = { pointerId: event.pointerId };
    pinEl.classList.add('dragging');
    try { pinEl.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    Promise.resolve(api.dragStart()).then((result) => {
      if (result && result.ok === false) endDrag(event.pointerId);
    }).catch((error) => {
      console.error(error);
      endDrag(event.pointerId);
    });
  }

  function endDrag(pointerId) {
    if (!drag || (pointerId !== undefined && pointerId !== drag.pointerId)) return;
    const activePointer = drag.pointerId;
    drag = null;
    pinEl.classList.remove('dragging');
    try {
      if (pinEl.hasPointerCapture(activePointer)) pinEl.releasePointerCapture(activePointer);
    } catch { /* ignore */ }
    api.dragEnd();
  }

  function onPinPointerEnd(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    endDrag(event.pointerId);
  }

  // ---------------------------------------------------------------------------
  // Resize
  // ---------------------------------------------------------------------------

  function onHandlePointerDown(event) {
    if (!ready || !state || event.button !== 0) return;
    const handle = event.currentTarget;
    const direction = handle.dataset.direction;
    event.preventDefault();
    event.stopPropagation();
    if (drag || resize) return;
    resize = { pointerId: event.pointerId, direction, handle };
    pinEl.classList.add('resizing');
    try { handle.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    Promise.resolve(api.resizeStart(direction)).then((result) => {
      if (result && result.ok === false) endResize(event.pointerId);
    }).catch((error) => {
      console.error(error);
      endResize(event.pointerId);
    });
  }

  function endResize(pointerId) {
    if (!resize || (pointerId !== undefined && pointerId !== resize.pointerId)) return;
    const active = resize;
    resize = null;
    pinEl.classList.remove('resizing');
    try {
      if (active.handle.hasPointerCapture(active.pointerId)) active.handle.releasePointerCapture(active.pointerId);
    } catch { /* ignore */ }
    api.resizeEnd();
  }

  function onHandlePointerEnd(event) {
    if (!resize || event.pointerId !== resize.pointerId) return;
    endResize(event.pointerId);
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  function normalizeWheelDelta(event) {
    if (event.deltaMode === 1) return event.deltaY * 32;
    if (event.deltaMode === 2) return event.deltaY * 320;
    return event.deltaY;
  }

  function bindBaseEvents() {
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (resultPanelOpen) closeResultPanel();
        else if (groupPanelOpen) closeGroupPanel();
        else api.close();
        return;
      }
      if (!ready || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const delta = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }[event.key];
        api.nudge(delta[0], delta[1]);
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'r' && canTransform()) {
        event.preventDefault();
        rotateBy(event.shiftKey ? -1 : 1);
      } else if (key === 'h' && canTransform()) {
        event.preventDefault();
        flip('h');
      } else if (key === 'v' && canTransform()) {
        event.preventDefault();
        flip('v');
      } else if (key === 'g') {
        event.preventDefault();
        toggleGroupPanel();
      } else if (key === 't') {
        event.preventDefault();
        toggleThumbnail();
      } else if (key === 'x') {
        event.preventDefault();
        toggleClickThrough();
      }
    });

    pinEl.addEventListener('pointerdown', onPinPointerDown);
    pinEl.addEventListener('pointerup', onPinPointerEnd);
    pinEl.addEventListener('pointercancel', onPinPointerEnd);
    pinEl.addEventListener('lostpointercapture', (event) => {
      if (drag && event.pointerId === drag.pointerId) endDrag(event.pointerId);
    });

    for (const handle of handles) {
      handle.addEventListener('pointerdown', onHandlePointerDown);
      handle.addEventListener('pointerup', onHandlePointerEnd);
      handle.addEventListener('pointercancel', onHandlePointerEnd);
      handle.addEventListener('lostpointercapture', (event) => {
        if (resize && event.pointerId === resize.pointerId) endResize(event.pointerId);
      });
    }

    opacityRange.addEventListener('input', () => applyOpacity(opacityRange.value, true));
    rotateBtn.addEventListener('click', () => rotateBy(1));
    flipHBtn.addEventListener('click', () => flip('h'));
    flipVBtn.addEventListener('click', () => flip('v'));
    groupBtn.addEventListener('click', () => toggleGroupPanel());
    ocrBtn.addEventListener('click', () => runOcr());
    qrBtn.addEventListener('click', () => runQr());
    thumbBtn.addEventListener('click', () => toggleThumbnail());
    throughBtn.addEventListener('click', () => toggleClickThrough());
    resultCloseBtn.addEventListener('click', () => closeResultPanel());
    resultCopyBtn.addEventListener('click', () => copyResult());
    resultPinBtn.addEventListener('click', () => pinResult());
    closeBtn.addEventListener('click', () => api.close());
    copyContentBtn.addEventListener('click', async () => {
      if (!state) return;
      const text = state.kind === 'color' ? (state.label || state.color)
        : state.kind === 'text' ? (state.text || '')
          : state.kind === 'html' ? PinContent.htmlToText(state.html || '') : '';
      if (text) await api.copyText(text).catch(() => {});
    });
    richEl.addEventListener('click', (event) => {
      const link = event.target.closest('a[href]');
      if (!link) return;
      event.preventDefault();
      api.openExternal(link.href).catch(() => {});
    });
    errorCloseBtn.addEventListener('click', () => api.close());

    window.addEventListener('pointerdown', (event) => {
      if (groupPanelOpen && !event.target.closest('#groupPanel, #groupBtn')) closeGroupPanel();
      if (resultPanelOpen && !event.target.closest('#resultPanel, #ocrBtn, #qrBtn')) closeResultPanel();
    }, true);

    window.addEventListener('resize', layoutMedia);

    window.addEventListener('wheel', (event) => {
      if (!ready) return;
      if (event.target.closest('.pin-result-panel, .pin-group-panel, .pin-toolbar')) return;
      if (state && (state.kind === 'text' || state.kind === 'html')) {
        const scroller = state.kind === 'text' ? textEl : richEl;
        if (scroller && scroller.scrollHeight > scroller.clientHeight + 1) return;
      }
      event.preventDefault();
      const delta = normalizeWheelDelta(event);
      if (delta) api.zoom(delta);
    }, { passive: false });

    window.addEventListener('blur', () => {
      if (drag) endDrag();
      if (resize) endResize();
    });

    imageEl.addEventListener('dragstart', (event) => event.preventDefault());
    pinEl.addEventListener('contextmenu', (event) => event.preventDefault());

    api.onTransform((transform) => {
      if (state) applyTransform(transform);
    });
    api.onGroupsChanged(() => {
      refreshGroups();
    });
    api.onView((nextView) => {
      applyView(nextView);
    });
  }
})();
