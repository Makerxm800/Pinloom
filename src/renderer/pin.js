(() => {
  'use strict';

  const api = window.pinloomPin;
  const $ = (id) => document.getElementById(id);

  const pinEl = $('pin');
  const imageEl = $('pinImage');
  const colorEl = $('pinColor');
  const colorLabelEl = $('pinColorLabel');
  const toolbarEl = $('pinToolbar');
  const opacityRange = $('opacityRange');
  const opacityValue = $('opacityValue');
  const closeBtn = $('closeBtn');
  const tipEl = document.querySelector('.pin-tip');
  const errorEl = $('pinError');
  const errorTextEl = $('pinErrorText');
  const errorCloseBtn = $('pinErrorClose');
  const handles = Array.from(document.querySelectorAll('.pin-handle'));

  let state = null;
  let drag = null;
  let resize = null;
  let ready = false;

  bindBaseEvents();
  boot();

  async function boot() {
    try {
      state = await api.getState();
      if (!state || !state.kind) throw new Error('This pin is no longer available.');
      if (state.kind === 'color') {
        imageEl.hidden = true;
        colorEl.hidden = false;
        colorEl.style.backgroundColor = state.color;
        colorEl.style.color = state.textColor || '#ffffff';
        colorLabelEl.textContent = state.label || state.color;
        document.title = `Pinloom — ${state.color}`;
      } else {
        if (!state.imageDataUrl) throw new Error('This pin is no longer available.');
        colorEl.hidden = true;
        imageEl.src = state.imageDataUrl;
        await imageEl.decode();
      }
      const percent = clampPercent(state.opacity * 100);
      applyOpacity(percent, false);
      ready = true;
    } catch (error) {
      console.error(error);
      showError('Could not load this pin. Press Esc to close.');
    }
  }

  function clampPercent(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 100;
    return Math.max(30, Math.min(100, Math.round(numeric)));
  }

  function applyOpacity(percent, notify = true) {
    const value = clampPercent(percent);
    imageEl.style.opacity = String(value / 100);
    colorEl.style.opacity = String(value / 100);
    opacityRange.value = String(value);
    opacityValue.textContent = `${value}%`;
    if (state) state.opacity = value / 100;
    if (notify) api.setOpacity(value / 100);
  }

  function showError(message) {
    if (tipEl) tipEl.hidden = true;
    toolbarEl.hidden = true;
    colorEl.hidden = true;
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
    if (event.target.closest('.pin-toolbar, .pin-handle, .pin-error')) return;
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
        api.close();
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
    closeBtn.addEventListener('click', () => api.close());
    errorCloseBtn.addEventListener('click', () => api.close());

    window.addEventListener('wheel', (event) => {
      if (!ready) return;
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
  }
})();
