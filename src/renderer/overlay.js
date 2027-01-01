(() => {
  'use strict';

  const overlayParams = new URLSearchParams(window.location.search);
  document.documentElement.dataset.theme = overlayParams.get('theme') === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.style = overlayParams.get('style') || 'pinloom';
  document.documentElement.dataset.corner = overlayParams.get('corner') || 'rounded';
  document.documentElement.dataset.uiSize = ['compact', 'large'].includes(overlayParams.get('uiSize')) ? overlayParams.get('uiSize') : 'normal';
  const cornerRadius = () => {
    const shape = document.documentElement.dataset.corner;
    return shape === 'square' ? 0 : shape === 'soft' ? 8 : 16;
  };
  function roundedRectPath(context, x, y, width, height) {
    const radius = Math.min(cornerRadius(), width / 2, height / 2);
    context.beginPath();
    if (radius > 0 && typeof context.roundRect === 'function') {
      context.roundRect(x, y, width, height, radius);
    } else {
      context.rect(x, y, width, height);
    }
  }
  const api = window.pinloom;
  const Geo = window.PinloomGeometry;
  const Color = window.PinloomColor;
  const Gif = window.PinloomGif;
  const UIDetect = window.PinloomUIDetect;
  const Annot = window.PinloomAnnotations;
  const clamp = Geo.clamp;
  const $ = (id) => document.getElementById(id);

  const overlayEl = $('overlay');
  const screenEl = $('screen');
  const cutoutEl = $('cutout');
  const stageEl = $('stage');
  const canvasEl = $('canvas');
  const hintEl = $('hint');
  const hintTextEl = $('hintText');
  const sizeBadgeEl = $('sizeBadge');
  const toolbarEl = $('toolbar');
  const textInputEl = $('textInput');
  const toastEl = $('toast');
  const sizeRangeEl = $('sizeRange');
  const sizeValueEl = $('sizeValue');
  const undoBtn = $('undoBtn');
  const redoBtn = $('redoBtn');
  const styleBtn = $('styleBtn');
  const stylePanelEl = $('stylePanel');
  const customColorEl = $('customColor');
  const customColorHexEl = $('customColorHex');
  const presetListEl = $('presetList');
  const presetNameEl = $('presetName');
  const presetSaveBtn = $('presetSaveBtn');
  const presetCountEl = $('presetCount');
  const eraserRingEl = $('eraserRing');
  const adjustBtn = $('adjustBtn');
  const copyBtn = $('copyBtn');
  const saveBtn = $('saveBtn');
  const pinBtn = $('pinBtn');
  const formatBtn = $('formatBtn');
  const formatMenuEl = $('formatMenu');
  const formatValueEl = $('formatValue');
  const snapToggleToolbarBtn = $('snapToggleToolbar');
  const loupeToggleBtn = $('loupeToggle');
  const refineFrameEl = $('refineFrame');

  const frameNavEl = $('frameNav');
  const framePrevBtn = $('framePrev');
  const frameNextBtn = $('frameNext');
  const frameLabelEl = $('frameLabel');
  const pickHudEl = $('pickHud');
  const colorCopyBtn = $('colorCopyBtn');
  const pickSwatchEl = $('pickSwatch');
  const pickValueEl = $('pickValue');
  const colorFormatBtn = $('colorFormatBtn');
  const snapToggleBtn = $('snapToggle');
  const loupeEl = $('loupe');
  const loupeCanvas = $('loupeCanvas');
  const loupeCtx = loupeCanvas.getContext('2d');
  const loupeCoordsEl = $('loupeCoords');
  const loupeSwatchEl = $('loupeSwatch');
  const loupeValueEl = $('loupeValue');
  const refineHudEl = $('refineHud');
  const refineDoneBtn = $('refineDoneBtn');
  const snapBoxEl = $('snapBox');
  const snapTagEl = $('snapTag');

  const TOOL_SHORTCUTS = Annot.TOOL_SHORTCUTS;
  const VALID_TOOLS = Annot.TOOLS;
  const FORMAT_LABELS = { hex: 'HEX', rgb: 'RGB', hsl: 'HSL' };
  const FORMAT_NAMES = { png: 'PNG', jpg: 'JPG', webp: 'WebP', gif: 'GIF' };
  const ARROW_STEPS = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1]
  };
  const SNAP_TOLERANCE = 8;
  const MIN_SELECTION_CSS = 6;
  const MIN_CROP_PIXELS = 8;
  const DETECT_MAX_DIM = 960;
  const LOUPE_ZOOM = 8;
  const LOUPE_COLS = 18;
  const LOUPE_ROWS = 14;
  const PRESET_STORAGE_KEY = 'pinloom.annotationPresets.v1';
  const CALLOUT_DRAG_MIN = 8;

  let state = 'loading'; // loading | selecting | editing | refining | done | cancelled | error
  let capture = null;

  // Current frame: the live screenshot (index 0) or an earlier snip (1..N).
  let frame = null;
  let liveFrame = null;
  let historyCount = 0;
  let frameLoading = false;
  let screenUrl = '';
  const historyFrames = new Map();

  // Selection (CSS pixels, relative to the overlay window).
  let sel = null;
  let selectionDrag = null;
  let clickSnapBox = null;

  // Visual UI detection and snapping.
  let detectTimer = null;
  let detectToken = 0;
  let uiBoxesCss = [];
  let snapEnabled = true;
  let loupeEnabled = true;
  let saveFormat = 'png';
  let formatMenuOpen = false;
  let refineDrag = null;
  let snapHover = null;
  let lastHover = null;

  // Colour picker state.
  let colorFormat = 'hex';
  let pickedColor = null;

  // Editor state.
  let canvasCtx = null;
  let baseCanvas = null;
  let canvasW = 0;
  let canvasH = 0;
  let annotations = [];
  let undoStack = [];
  let redoStack = [];
  let draft = null;
  let drawing = false;
  let strokePointerId = null;
  let eraserSession = null;
  let style = Annot.normalizeStyle();
  let stylePanelOpen = false;
  let tool = 'rect';
  let color = '#ff453a';
  let size = 3;
  let textDraft = null;
  let labelDraft = null;
  let presets = [];
  let busy = false;
  let done = false;
  let toastTimer = null;

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------

  loadPresets();
  bindEvents();
  boot();

  async function boot() {
    try {
      capture = await api.getData();
      if (!capture) throw new Error('This capture is no longer active.');
      historyCount = Number.isInteger(capture.historyCount) ? capture.historyCount : 0;

      const image = new Image();
      image.src = capture.imageDataUrl;
      await image.decode();
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('The screenshot has no pixels.');

      liveFrame = makeFrame(image, { index: 0, kind: 'live', url: image.src });
      state = 'selecting';
      overlayEl.dataset.state = 'selecting';
      applyFrame(liveFrame);
      showSelectionHud();
      signalReady();
    } catch (error) {
      console.error(error);
      state = 'error';
      overlayEl.dataset.state = 'error';
      hintEl.hidden = false;
      hintTextEl.textContent = 'Could not show the screenshot. Press Esc to close.';
      signalReady();
    }
  }

  function signalReady() {
    try { api.ready(); } catch (error) { console.error(error); }
  }

  function showHint(text) {
    hintTextEl.textContent = text;
    hintEl.hidden = false;
  }

  function makeFrame(image, meta) {
    const width = image.naturalWidth || meta.width || 0;
    const height = image.naturalHeight || meta.height || 0;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0);
    return {
      index: meta.index || 0,
      kind: meta.kind || 'live',
      url: meta.url || image.src,
      image,
      canvas,
      width,
      height,
      createdAt: meta.createdAt || null
    };
  }

  function frameDisplayRect(target = frame) {
    if (!target || target.kind === 'live') {
      return { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    }
    const scale = Math.min(window.innerWidth / target.width, window.innerHeight / target.height);
    const width = target.width * scale;
    const height = target.height * scale;
    return {
      x: Math.round((window.innerWidth - width) / 2),
      y: Math.round((window.innerHeight - height) / 2),
      width,
      height
    };
  }

  function imageRectToCss(rect, target = frame) {
    const display = frameDisplayRect(target);
    if (!target || !target.width || !target.height) return { x: 0, y: 0, width: 0, height: 0 };
    const sx = display.width / target.width;
    const sy = display.height / target.height;
    return {
      x: display.x + rect.x * sx,
      y: display.y + rect.y * sy,
      width: rect.width * sx,
      height: rect.height * sy
    };
  }

  function cssToImagePoint(clientX, clientY, target = frame) {
    const display = frameDisplayRect(target);
    const x = clamp(clientX - display.x, 0, Math.max(0, display.width));
    const y = clamp(clientY - display.y, 0, Math.max(0, display.height));
    return {
      x: target.width ? (x / display.width) * target.width : 0,
      y: target.height ? (y / display.height) * target.height : 0
    };
  }

  function pixelSizeFor(cssWidth, cssHeight, target = frame) {
    const display = frameDisplayRect(target);
    return {
      width: Math.max(1, Math.round(cssWidth * (target.width / Math.max(1, display.width)))),
      height: Math.max(1, Math.round(cssHeight * (target.height / Math.max(1, display.height))))
    };
  }

  // ---------------------------------------------------------------------------
  // Frame background and history playback
  // ---------------------------------------------------------------------------

  function applyFrame(nextFrame, { keepSelection = false } = {}) {
    if (!nextFrame) return;
    const changed = !frame || frame.index !== nextFrame.index || frame.kind !== nextFrame.kind;
    frame = nextFrame;
    screenUrl = `url("${frame.url}")`;
    detectToken += 1;
    clearTimeout(detectTimer);
    uiBoxesCss = [];
    pickedColor = null;
    snapHover = null;
    lastHover = null;
    snapBoxEl.hidden = true;
    loupeEl.hidden = true;

    if (!keepSelection) resetSelectionVisual();
    refreshScreenBackground();
    updatePickerReadout();
    updateFrameNav();
    if (changed) animateFrameLabel();
    refreshHintText();
    if (state === 'selecting') {
      frameNavEl.hidden = false;
      pickHudEl.hidden = false;
      hintEl.hidden = false;
    }
    scheduleDetection(frame);
  }

  function refreshScreenBackground() {
    if (!frame) return;
    screenEl.style.backgroundImage = screenUrl;
    if (frame.kind === 'live') {
      screenEl.style.backgroundSize = '100% 100%';
      screenEl.style.backgroundPosition = 'center';
    } else {
      const display = frameDisplayRect();
      screenEl.style.backgroundSize = `${display.width}px ${display.height}px`;
      screenEl.style.backgroundPosition = `${display.x}px ${display.y}px`;
    }
  }

  function refreshHintText() {
    if (state !== 'selecting' || !frame) return;
    if (frame.kind === 'history') {
      hintTextEl.textContent = `Earlier snip ${frame.index} of ${historyCount} · Drag to pick an area`;
    } else if (historyCount > 0) {
      hintTextEl.textContent = 'Drag to select · [ ] replays earlier snips';
    } else {
      hintTextEl.textContent = 'Drag to select · Click a highlighted UI box';
    }
  }

  function formatDateTime(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    try {
      return date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function updateFrameNav() {
    const loading = frameLoading;
    framePrevBtn.disabled = loading || !frame || frame.index <= 0;
    frameNextBtn.disabled = loading || !frame || frame.index >= historyCount;
    frameLabelEl.textContent = loading
      ? 'Loading…'
      : frame && frame.kind === 'history'
        ? `Earlier ${frame.index} / ${historyCount}`
        : 'Live screen';
    if (frame && frame.kind === 'history' && frame.createdAt) {
      frameNavEl.title = `Earlier snip${formatDateTime(frame.createdAt) ? ` from ${formatDateTime(frame.createdAt)}` : ''} · [ and ] cycle`;
    } else if (historyCount > 0) {
      frameNavEl.title = `[ and ] or PageUp/PageDown replay ${historyCount} earlier snip${historyCount === 1 ? '' : 's'}`;
    } else {
      frameNavEl.title = 'No earlier snips yet';
    }
  }

  function animateFrameLabel() {
    if (!frameLabelEl) return;
    frameLabelEl.classList.remove('is-swap');
    void frameLabelEl.offsetWidth;
    frameLabelEl.classList.add('is-swap');
  }

  async function goToFrame(index) {
    if (state !== 'selecting' || !frame || frameLoading || selectionDrag) return;
    const target = clamp(Math.round(index), 0, historyCount);
    if (target === frame.index) return;
    if (target === 0) {
      applyFrame(liveFrame);
      return;
    }
    const cached = historyFrames.get(target);
    if (cached) {
      applyFrame(cached);
      return;
    }

    frameLoading = true;
    hideHoverAssist();
    updateFrameNav();
    try {
      const result = await api.getHistoryFrame(target);
      if (!result || !result.ok) throw new Error((result && result.error) || 'That earlier snip is not available.');
      if (historyFrames.has(target)) {
        if (state === 'selecting') applyFrame(historyFrames.get(target));
        return;
      }
      const image = new Image();
      image.src = result.dataUrl;
      await image.decode();
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('That earlier snip could not be read.');
      const loaded = makeFrame(image, {
        index: target,
        kind: 'history',
        url: result.dataUrl,
        width: result.width,
        height: result.height,
        createdAt: result.createdAt
      });
      historyFrames.set(target, loaded);
      if (state === 'selecting' && !selectionDrag) applyFrame(loaded);
    } catch (error) {
      console.error(error);
      showToast(error.message || 'That earlier snip could not be loaded.', 'error', 3600);
    } finally {
      frameLoading = false;
      if (state === 'selecting') updateFrameNav();
    }
  }

  function cycleFrame(delta) {
    if (state !== 'selecting' || !frame || frameLoading) return;
    goToFrame(frame.index + delta);
  }

  // ---------------------------------------------------------------------------
  // Visual UI detection and snapping
  // ---------------------------------------------------------------------------

  function scheduleDetection(target) {
    const token = ++detectToken;
    clearTimeout(detectTimer);
    if (!target || !UIDetect || typeof UIDetect.detectBoxes !== 'function') return;
    detectTimer = setTimeout(() => {
      if (token !== detectToken || frame !== target || state !== 'selecting') return;
      try {
        const largest = Math.max(target.width, target.height);
        const scale = Math.min(1, DETECT_MAX_DIM / largest);
        const workW = Math.max(1, Math.round(target.width * scale));
        const workH = Math.max(1, Math.round(target.height * scale));
        if (workW < 8 || workH < 8) return;
        const work = document.createElement('canvas');
        work.width = workW;
        work.height = workH;
        const context = work.getContext('2d', { willReadFrequently: true });
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'medium';
        context.drawImage(target.canvas, 0, 0, workW, workH);
        const pixels = context.getImageData(0, 0, workW, workH).data;
        const boxes = UIDetect.detectBoxes(pixels, workW, workH);
        if (token !== detectToken || frame !== target || state !== 'selecting') return;
        const sx = target.width / workW;
        const sy = target.height / workH;
        uiBoxesCss = boxes.map((box) => imageRectToCss({
          x: box.x * sx,
          y: box.y * sy,
          width: box.width * sx,
          height: box.height * sy
        }, target));
        if (lastHover && state === 'selecting') {
          updateSnapHoverAt(lastHover.clientX, lastHover.clientY, lastHover.altKey);
        }
      } catch (error) {
        console.warn('[Pinloom] UI element detection skipped:', error.message);
      }
    }, 45);
  }

  function updateSnapHoverAt(clientX, clientY, altKey) {
    if (state !== 'selecting' || !snapEnabled || altKey || !uiBoxesCss.length) {
      snapHover = null;
      snapBoxEl.hidden = true;
      return;
    }
    const box = UIDetect.pickSmallestBoxAt(uiBoxesCss, clientX, clientY);
    if (!box || box.width < 8 || box.height < 8) {
      snapHover = null;
      snapBoxEl.hidden = true;
      return;
    }
    if (snapHover
      && snapHover.x === box.x && snapHover.y === box.y
      && snapHover.width === box.width && snapHover.height === box.height) {
      return;
    }
    snapHover = box;
    positionSnapBox(box);
  }

  function positionSnapBox(box) {
    snapBoxEl.hidden = false;
    snapBoxEl.style.left = `${box.x}px`;
    snapBoxEl.style.top = `${box.y}px`;
    snapBoxEl.style.width = `${box.width}px`;
    snapBoxEl.style.height = `${box.height}px`;
    const pixels = pixelSizeFor(box.width, box.height);
    snapTagEl.textContent = `UI element · ${pixels.width} × ${pixels.height}`;
    snapTagEl.classList.toggle('is-inside', box.y < 34);
  }

  function syncSnapUi() {
    for (const btn of [snapToggleBtn, snapToggleToolbarBtn]) {
      if (!btn) continue;
      btn.classList.toggle('is-on', snapEnabled);
      btn.setAttribute('aria-pressed', String(snapEnabled));
      btn.title = snapEnabled
        ? 'Snap to UI elements: on (S). Hold Alt to bypass while selecting.'
        : 'Snap to UI elements: off (S)';
    }
  }

  function toggleSnap() {
    if (state !== 'selecting' && state !== 'editing' && state !== 'refining') return;
    snapEnabled = !snapEnabled;
    syncSnapUi();
    snapHover = null;
    snapBoxEl.hidden = true;
    if (snapEnabled && state === 'selecting' && lastHover) {
      updateSnapHoverAt(lastHover.clientX, lastHover.clientY, lastHover.altKey);
    }
    showToast(snapEnabled ? 'Snapping on' : 'Snapping off', 'info', 1300);
  }

  function syncLoupeUi() {
    if (!loupeToggleBtn) return;
    loupeToggleBtn.classList.toggle('is-on', loupeEnabled);
    loupeToggleBtn.setAttribute('aria-pressed', String(loupeEnabled));
    loupeToggleBtn.title = loupeEnabled
      ? 'Magnifier: on (M while selecting)'
      : 'Magnifier: off (M while selecting)';
  }

  function toggleLoupe() {
    if (state !== 'selecting') return;
    loupeEnabled = !loupeEnabled;
    syncLoupeUi();
    if (!loupeEnabled) loupeEl.hidden = true;
    else if (lastHover) updateLoupeAt(lastHover.clientX, lastHover.clientY);
    showToast(loupeEnabled ? 'Magnifier on' : 'Magnifier off', 'info', 1300);
  }

  // ---------------------------------------------------------------------------
  // Colour picker and magnifier
  // ---------------------------------------------------------------------------

  function updatePickerReadout() {
    let text = '—';
    if (pickedColor) text = Color.formatColor(pickedColor, colorFormat);
    colorFormatBtn.textContent = FORMAT_LABELS[colorFormat] || 'HEX';
    pickValueEl.textContent = text;
    loupeValueEl.textContent = text;
    const swatch = pickedColor ? Color.rgbToHex(pickedColor) : 'rgba(255, 255, 255, 0.08)';
    pickSwatchEl.style.background = swatch;
    loupeSwatchEl.style.background = swatch;
  }

  function cycleColorFormat() {
    if (state !== 'selecting') return;
    colorFormat = Color.nextColorFormat(colorFormat);
    updatePickerReadout();
    pickHudEl.classList.remove('is-flash');
    void pickHudEl.offsetWidth;
    pickHudEl.classList.add('is-flash');
  }

  function flashClass(element, className, duration = 420) {
    if (!element) return;
    element.classList.remove(className);
    void element.offsetWidth;
    element.classList.add(className);
    setTimeout(() => element.classList.remove(className), duration);
  }

  async function copyPickedColor() {
    if (state !== 'selecting') return;
    if (!pickedColor) {
      showToast('Move over the image to pick a colour first.', 'info', 1800);
      return;
    }
    const text = Color.formatColor(pickedColor, colorFormat);
    try {
      const result = await api.copyText(text);
      if (result && result.ok) {
        showToast(`Copied ${text}`, 'info', 1600);
        flashClass(colorCopyBtn, 'is-copied', 380);
      } else {
        showToast((result && result.error) || 'Could not copy the colour value.', 'error', 2600);
      }
    } catch (error) {
      console.error(error);
      showToast(`Could not copy the colour value: ${error.message}`, 'error', 2800);
    }
  }

  function hideHoverAssist() {
    loupeEl.hidden = true;
    snapBoxEl.hidden = true;
    snapHover = null;
  }

  function updateLoupeAt(clientX, clientY) {
    if (state !== 'selecting' || !frame) {
      loupeEl.hidden = true;
      return;
    }
    const display = frameDisplayRect();
    const inside = clientX >= display.x && clientX <= display.x + display.width
      && clientY >= display.y && clientY <= display.y + display.height;
    if (!inside) {
      loupeEl.hidden = true;
      pickedColor = null;
      updatePickerReadout();
      return;
    }
    const ix = clamp(Math.floor((clientX - display.x) * (frame.width / display.width)), 0, frame.width - 1);
    const iy = clamp(Math.floor((clientY - display.y) * (frame.height / display.height)), 0, frame.height - 1);
    if (!loupeEnabled) {
      // Colour picking still works with the magnifier off.
      const context0 = frame.canvas.getContext('2d', { willReadFrequently: true });
      try {
        const pixel0 = context0.getImageData(ix, iy, 1, 1).data;
        pickedColor = { r: pixel0[0], g: pixel0[1], b: pixel0[2] };
        updatePickerReadout();
      } catch { /* keep previous colour */ }
      loupeEl.hidden = true;
      return;
    }
    const context = frame.canvas.getContext('2d', { willReadFrequently: true });
    try {
      const pixel = context.getImageData(ix, iy, 1, 1).data;
      pickedColor = { r: pixel[0], g: pixel[1], b: pixel[2] };
    } catch (error) {
      console.warn('[Pinloom] Could not read pixel colour:', error.message);
      pickedColor = null;
    }
    updatePickerReadout();

    const canvasWLoupe = loupeCanvas.width;
    const canvasHLoupe = loupeCanvas.height;
    const halfW = Math.floor(LOUPE_COLS / 2);
    const halfH = Math.floor(LOUPE_ROWS / 2);
    const startX = ix - halfW;
    const startY = iy - halfH;
    loupeCtx.setTransform(1, 0, 0, 1, 0, 0);
    loupeCtx.globalAlpha = 1;
    loupeCtx.fillStyle = '#070a12';
    loupeCtx.fillRect(0, 0, canvasWLoupe, canvasHLoupe);
    loupeCtx.imageSmoothingEnabled = false;

    const srcX0 = Math.max(0, startX);
    const srcY0 = Math.max(0, startY);
    const srcX1 = Math.min(frame.width, startX + LOUPE_COLS);
    const srcY1 = Math.min(frame.height, startY + LOUPE_ROWS);
    if (srcX1 > srcX0 && srcY1 > srcY0) {
      loupeCtx.drawImage(
        frame.canvas,
        srcX0, srcY0, srcX1 - srcX0, srcY1 - srcY0,
        (srcX0 - startX) * LOUPE_ZOOM, (srcY0 - startY) * LOUPE_ZOOM,
        (srcX1 - srcX0) * LOUPE_ZOOM, (srcY1 - srcY0) * LOUPE_ZOOM
      );
    }

    const pixelX = (ix - startX) * LOUPE_ZOOM;
    const pixelY = (iy - startY) * LOUPE_ZOOM;
    const centerX = Math.round(pixelX + LOUPE_ZOOM / 2) + 0.5;
    const centerY = Math.round(pixelY + LOUPE_ZOOM / 2) + 0.5;
    loupeCtx.lineWidth = 1;
    loupeCtx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    loupeCtx.beginPath();
    loupeCtx.moveTo(centerX, 0);
    loupeCtx.lineTo(centerX, pixelY);
    loupeCtx.moveTo(centerX, pixelY + LOUPE_ZOOM);
    loupeCtx.lineTo(centerX, canvasHLoupe);
    loupeCtx.moveTo(0, centerY);
    loupeCtx.lineTo(pixelX, centerY);
    loupeCtx.moveTo(pixelX + LOUPE_ZOOM, centerY);
    loupeCtx.lineTo(canvasWLoupe, centerY);
    loupeCtx.stroke();
    loupeCtx.lineWidth = 2;
    loupeCtx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
    loupeCtx.strokeRect(pixelX - 1, pixelY - 1, LOUPE_ZOOM + 2, LOUPE_ZOOM + 2);
    loupeCtx.lineWidth = 1;
    loupeCtx.strokeStyle = '#ffffff';
    loupeCtx.strokeRect(pixelX + 0.5, pixelY + 0.5, LOUPE_ZOOM - 1, LOUPE_ZOOM - 1);

    loupeCoordsEl.textContent = `${ix}, ${iy}`;
    loupeEl.hidden = false;
    const loupeW = loupeEl.offsetWidth || 146;
    const loupeH = loupeEl.offsetHeight || 146;
    let left = clientX + 24;
    let top = clientY + 24;
    if (left + loupeW > window.innerWidth - 8) left = clientX - loupeW - 24;
    if (top + loupeH > window.innerHeight - 8) top = clientY - loupeH - 24;
    left = clamp(left, 8, Math.max(8, window.innerWidth - loupeW - 8));
    top = clamp(top, 8, Math.max(8, window.innerHeight - loupeH - 8));
    loupeEl.style.left = `${Math.round(left)}px`;
    loupeEl.style.top = `${Math.round(top)}px`;
  }

  // ---------------------------------------------------------------------------
  // Selection
  // ---------------------------------------------------------------------------

  function normalizeRect(x1, y1, x2, y2) {
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1)
    };
  }

  function onOverlayPointerDown(event) {
    if (state !== 'selecting' || event.button !== 0 || frameLoading) return;
    if (event.target.closest('.toolbar, .style-panel, .toast, .text-input, .frame-nav, .pick-hud, .refine-hud, button, label')) return;
    const display = frameDisplayRect();
    const inside = event.clientX >= display.x && event.clientX <= display.x + display.width
      && event.clientY >= display.y && event.clientY <= display.y + display.height;
    if (!inside) return;
    event.preventDefault();
    const startX = clamp(event.clientX, display.x, display.x + display.width);
    const startY = clamp(event.clientY, display.y, display.y + display.height);
    clickSnapBox = snapEnabled && !event.altKey && snapHover
      ? { x: snapHover.x, y: snapHover.y, width: snapHover.width, height: snapHover.height }
      : null;
    hideHoverAssist();
    selectionDrag = { pointerId: event.pointerId, startX, startY };
    sel = { x: startX, y: startY, width: 0, height: 0 };
    try { overlayEl.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    updateSelectionVisual();
  }

  function onSelectionMove(event) {
    if (!selectionDrag || event.pointerId !== selectionDrag.pointerId || state !== 'selecting') return;
    const display = frameDisplayRect();
    const currentX = clamp(event.clientX, display.x, display.x + display.width);
    const currentY = clamp(event.clientY, display.y, display.y + display.height);
    let next = normalizeRect(selectionDrag.startX, selectionDrag.startY, currentX, currentY);
    if (snapEnabled && !event.altKey && uiBoxesCss.length) {
      const snapped = UIDetect.snapSelectionToBoxes(next, uiBoxesCss, SNAP_TOLERANCE);
      if (snapped) next = { x: snapped.x, y: snapped.y, width: snapped.width, height: snapped.height };
    }
    sel = next;
    updateSelectionVisual();
    updateLoupeAt(currentX, currentY);
  }

  function onSelectionEnd(event) {
    if (!selectionDrag || event.pointerId !== selectionDrag.pointerId) return;
    const active = selectionDrag;
    const fallbackBox = clickSnapBox;
    const wasCancel = event.type === 'pointercancel';
    selectionDrag = null;
    clickSnapBox = null;
    try {
      if (overlayEl.hasPointerCapture(event.pointerId)) overlayEl.releasePointerCapture(event.pointerId);
    } catch { /* ignore */ }
    if (state !== 'selecting') return;
    if (wasCancel) {
      resetSelectionVisual();
      hideHoverAssist();
      return;
    }
    const display = frameDisplayRect();
    const currentX = clamp(event.clientX, display.x, display.x + display.width);
    const currentY = clamp(event.clientY, display.y, display.y + display.height);
    let finalSel = normalizeRect(active.startX, active.startY, currentX, currentY);
    if (snapEnabled && !event.altKey && uiBoxesCss.length) {
      const snapped = UIDetect.snapSelectionToBoxes(finalSel, uiBoxesCss, SNAP_TOLERANCE);
      if (snapped) finalSel = { x: snapped.x, y: snapped.y, width: snapped.width, height: snapped.height };
    }
    sel = finalSel;
    const tooSmall = Math.max(finalSel.width, finalSel.height) < MIN_SELECTION_CSS
      || Math.min(finalSel.width, finalSel.height) < 2;
    if (tooSmall && fallbackBox && !event.altKey) {
      sel = { x: fallbackBox.x, y: fallbackBox.y, width: fallbackBox.width, height: fallbackBox.height };
      finalizeSelection();
      return;
    }
    if (!tooSmall) {
      finalizeSelection();
    } else {
      resetSelectionVisual();
      hideHoverAssist();
    }
  }

  function updateSelectionVisual() {
    if (!sel || !frame) return;
    const display = frameDisplayRect();
    cutoutEl.hidden = false;
    cutoutEl.classList.remove('is-editing');
    cutoutEl.style.left = `${sel.x}px`;
    cutoutEl.style.top = `${sel.y}px`;
    cutoutEl.style.width = `${sel.width}px`;
    cutoutEl.style.height = `${sel.height}px`;
    cutoutEl.style.backgroundImage = screenUrl;
    cutoutEl.style.backgroundSize = `${display.width}px ${display.height}px`;
    cutoutEl.style.backgroundPosition = `${display.x - sel.x}px ${display.y - sel.y}px`;
    cutoutEl.style.backgroundColor = 'transparent';
    if (sel.width > 0 && sel.height > 0) showSizeBadge(sel);
    else hideSizeBadge();
  }

  function showSizeBadge(selection) {
    if (!selection || !frame) {
      sizeBadgeEl.hidden = true;
      return;
    }
    const pixels = pixelSizeFor(Math.max(0, selection.width), Math.max(0, selection.height));
    sizeBadgeEl.hidden = false;
    sizeBadgeEl.textContent = `${pixels.width} × ${pixels.height}`;
    const badgeWidth = sizeBadgeEl.offsetWidth;
    const badgeHeight = sizeBadgeEl.offsetHeight;
    let left = clamp(selection.x + selection.width - badgeWidth, 6, Math.max(6, window.innerWidth - badgeWidth - 6));
    let top = selection.y + selection.height + 8;
    if (top + badgeHeight > window.innerHeight - 6) top = selection.y - badgeHeight - 8;
    if (top < 6) {
      top = clamp(selection.y + selection.height - badgeHeight - 8, 6, Math.max(6, window.innerHeight - badgeHeight - 6));
    }
    sizeBadgeEl.style.left = `${left}px`;
    sizeBadgeEl.style.top = `${top}px`;
  }

  function hideSizeBadge() {
    sizeBadgeEl.hidden = true;
  }

  function resetSelectionVisual() {
    sel = null;
    clickSnapBox = null;
    cutoutEl.hidden = true;
    cutoutEl.classList.remove('is-editing');
    stageEl.hidden = true;
    hideSizeBadge();
  }

  function positionCutout() {
    if (!sel) return;
    cutoutEl.style.left = `${sel.x}px`;
    cutoutEl.style.top = `${sel.y}px`;
    cutoutEl.style.width = `${sel.width}px`;
    cutoutEl.style.height = `${sel.height}px`;
  }

  function selectionCropRect() {
    const display = frameDisplayRect();
    const sx = frame.width / display.width;
    const sy = frame.height / display.height;
    const sx0 = clamp(Math.round((sel.x - display.x) * sx), 0, frame.width - 1);
    const sy0 = clamp(Math.round((sel.y - display.y) * sy), 0, frame.height - 1);
    const sx1 = clamp(Math.round((sel.x + sel.width - display.x) * sx), sx0 + 1, frame.width);
    const sy1 = clamp(Math.round((sel.y + sel.height - display.y) * sy), sy0 + 1, frame.height);
    return { sx0, sy0, sx1, sy1, width: sx1 - sx0, height: sy1 - sy0 };
  }

  function rebuildEditorCanvas() {
    if (!frame || !sel) return;
    const crop = selectionCropRect();
    canvasW = crop.width;
    canvasH = crop.height;
    baseCanvas = document.createElement('canvas');
    baseCanvas.width = canvasW;
    baseCanvas.height = canvasH;
    const baseCtx = baseCanvas.getContext('2d');
    baseCtx.imageSmoothingEnabled = true;
    baseCtx.imageSmoothingQuality = 'high';
    baseCtx.drawImage(frame.canvas, crop.sx0, crop.sy0, crop.width, crop.height, 0, 0, canvasW, canvasH);

    canvasEl.width = canvasW;
    canvasEl.height = canvasH;
    canvasCtx = canvasEl.getContext('2d');
    positionCutout();
    render();
  }

  function finalizeSelection() {
    if (!sel || !frame) return;
    detectToken += 1;
    clearTimeout(detectTimer);
    hideSelectionHud();
    cutoutEl.classList.add('is-editing');
    cutoutEl.style.backgroundImage = 'none';
    cutoutEl.style.backgroundColor = '#0b0d12';
    stageEl.hidden = false;

    annotations = [];
    undoStack = [];
    redoStack = [];
    draft = null;
    drawing = false;
    strokePointerId = null;
    eraserSession = null;
    style = Annot.normalizeStyle();
    closeStylePanel();
    hideEraserRing();
    rebuildEditorCanvas();

    state = 'editing';
    overlayEl.dataset.state = 'editing';
    syncSnapUi();
    syncFormatUi();
    applyToolUi();
    updateUndoState();
    positionToolbar();
  }

  function hideSelectionHud() {
    frameNavEl.hidden = true;
    pickHudEl.hidden = true;
    hintEl.hidden = true;
    hideHoverAssist();
    hideSizeBadge();
  }

  function showSelectionHud() {
    frameNavEl.hidden = false;
    pickHudEl.hidden = false;
    hintEl.hidden = false;
    updateFrameNav();
    refreshHintText();
  }

  // ---------------------------------------------------------------------------
  // Toolbar and tools
  // ---------------------------------------------------------------------------

  function positionToolbar() {
    if (!sel) return;
    const margin = 10;
    const gap = 10;
    toolbarEl.hidden = false;
    toolbarEl.style.visibility = 'hidden';

    // getBoundingClientRect includes the interface-size zoom.
    const toolbarRect = toolbarEl.getBoundingClientRect();
    const tw = toolbarRect.width;
    const th = toolbarRect.height;
    const maxLeft = Math.max(margin, window.innerWidth - tw - margin);
    const left = clamp(Math.round(sel.x + sel.width / 2 - tw / 2), margin, maxLeft);
    let top = sel.y + sel.height + gap;
    if (top + th > window.innerHeight - margin) {
      const above = sel.y - th - gap;
      if (above >= margin) top = above;
      else top = clamp(window.innerHeight - th - margin, margin, Math.max(margin, window.innerHeight - th - margin));
    }
    toolbarEl.style.left = `${left}px`;
    toolbarEl.style.top = `${Math.round(top)}px`;
    toolbarEl.style.visibility = 'visible';
  }

  function applyToolUi() {
    for (const button of toolbarEl.querySelectorAll('[data-tool]')) {
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
    }
    for (const swatch of toolbarEl.querySelectorAll('[data-color]')) {
      const active = swatch.dataset.color.toLowerCase() === color.toLowerCase();
      swatch.classList.toggle('is-active', active);
      swatch.setAttribute('aria-pressed', String(active));
    }
    sizeValueEl.textContent = String(size);
    sizeRangeEl.value = String(size);
    syncCustomColorUi();
    canvasEl.style.cursor = tool === 'text' ? 'text' : tool === 'eraser' ? 'none' : 'crosshair';
    updateStyleUi();
    if (tool !== 'eraser') hideEraserRing();
  }

  function setTool(nextTool) {
    if (state !== 'editing' || busy || done) return;
    if (!VALID_TOOLS.includes(nextTool)) return;
    finishText(true);
    closeStylePanel();
    tool = nextTool;
    applyToolUi();
  }

  function setColor(nextColor) {
    if (typeof nextColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(nextColor)) return;
    finishText(true);
    color = nextColor;
    applyToolUi();
  }

  function setSize(nextSize) {
    const numeric = Number(nextSize);
    if (!Number.isFinite(numeric)) return;
    size = clamp(Math.round(numeric), 1, 10);
    applyToolUi();
  }

  function updateUndoState() {
    undoBtn.disabled = busy || state === 'refining' || undoStack.length === 0;
    redoBtn.disabled = busy || state === 'refining' || redoStack.length === 0;
    adjustBtn.disabled = busy || (state !== 'refining' && (annotations.length > 0 || !textInputEl.hidden));
    adjustBtn.classList.toggle('is-on', state === 'refining');
    adjustBtn.setAttribute('aria-pressed', String(state === 'refining'));
    adjustBtn.title = state === 'refining'
      ? 'Move / resize: on. Click or press Enter to finish (G)'
      : annotations.length > 0
        ? 'Move / resize selection (undo annotations first) (G)'
        : 'Move / resize selection: drag inside to move, drag edges to resize (G)';
  }

  function pushUndoSnapshot(snapshot) {
    undoStack.push(snapshot);
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
  }

  function undoLast() {
    if (busy || done || state !== 'editing') return;
    finishText(true);
    if (!undoStack.length) return;
    redoStack.push(annotations.slice());
    annotations = undoStack.pop();
    draft = null;
    drawing = false;
    strokePointerId = null;
    eraserSession = null;
    updateUndoState();
    render();
  }

  function redoLast() {
    if (busy || done || state !== 'editing') return;
    finishText(true);
    if (!redoStack.length) return;
    undoStack.push(annotations.slice());
    annotations = redoStack.pop();
    draft = null;
    drawing = false;
    strokePointerId = null;
    eraserSession = null;
    updateUndoState();
    render();
  }

  function updateStyleUi() {
    for (const button of stylePanelEl.querySelectorAll('[data-line-style]')) {
      button.setAttribute('aria-pressed', String(button.dataset.lineStyle === style.line));
    }
    for (const button of stylePanelEl.querySelectorAll('[data-fill-style]')) {
      button.setAttribute('aria-pressed', String(button.dataset.fillStyle === style.fill));
    }
    for (const button of stylePanelEl.querySelectorAll('[data-shadow]')) {
      button.setAttribute('aria-pressed', String((button.dataset.shadow === 'on') === style.shadow));
    }
    styleBtn.setAttribute('aria-expanded', String(stylePanelOpen));
  }

  function positionStylePanel() {
    const rect = styleBtn.getBoundingClientRect();
    const panelWidth = stylePanelEl.offsetWidth || 244;
    const panelHeight = stylePanelEl.offsetHeight || 150;
    const left = clamp(rect.left + rect.width / 2 - panelWidth / 2, 8, Math.max(8, window.innerWidth - panelWidth - 8));
    let top = rect.top - panelHeight - 8;
    if (top < 8) top = Math.min(window.innerHeight - panelHeight - 8, rect.bottom + 8);
    stylePanelEl.style.left = `${Math.round(left)}px`;
    stylePanelEl.style.top = `${Math.round(Math.max(8, top))}px`;
  }

  function openStylePanel() {
    if (state !== 'editing' || busy || done) return;
    stylePanelOpen = true;
    stylePanelEl.hidden = false;
    updateStyleUi();
    positionStylePanel();
  }

  function closeStylePanel() {
    const active = document.activeElement;
    if (active && stylePanelEl.contains(active) && typeof active.blur === 'function') active.blur();
    stylePanelOpen = false;
    stylePanelEl.hidden = true;
    if (styleBtn) styleBtn.setAttribute('aria-expanded', 'false');
  }

  function toggleStylePanel() {
    if (stylePanelOpen) closeStylePanel();
    else openStylePanel();
  }

  function setLineStyle(value) {
    if (!Annot.LINE_STYLES.includes(value)) return;
    style = Annot.normalizeStyle({ ...style, line: value });
    updateStyleUi();
  }

  function setFillStyle(value) {
    if (!Annot.FILL_STYLES.includes(value)) return;
    style = Annot.normalizeStyle({ ...style, fill: value });
    updateStyleUi();
  }

  function setShadow(value) {
    style = Annot.normalizeStyle({ ...style, shadow: value === true || value === 'on' });
    updateStyleUi();
  }

  function onStylePanelClick(event) {
    const lineButton = event.target.closest('[data-line-style]');
    if (lineButton) { setLineStyle(lineButton.dataset.lineStyle); return; }
    const fillButton = event.target.closest('[data-fill-style]');
    if (fillButton) { setFillStyle(fillButton.dataset.fillStyle); return; }
    const shadowButton = event.target.closest('[data-shadow]');
    if (shadowButton) { setShadow(shadowButton.dataset.shadow); return; }
    const removeButton = event.target.closest('[data-preset-delete]');
    if (removeButton) { deletePreset(removeButton.dataset.presetDelete); return; }
    const applyButton = event.target.closest('[data-preset-apply]');
    if (applyButton) applyPreset(applyButton.dataset.presetApply);
  }

  // ---------------------------------------------------------------------------
  // Custom colour and saved style presets
  // ---------------------------------------------------------------------------

  function syncCustomColorUi() {
    if (customColorEl && customColorEl.value.toLowerCase() !== color.toLowerCase()) {
      customColorEl.value = color.toLowerCase();
    }
    if (customColorHexEl && document.activeElement !== customColorHexEl) {
      customColorHexEl.value = color.toLowerCase();
      customColorHexEl.classList.remove('is-invalid');
    }
  }

  function onCustomColorInput() {
    const value = Annot.normalizeHexColor(customColorEl.value);
    if (!value) return;
    setColor(value);
  }

  function onCustomColorHexInput() {
    const raw = String(customColorHexEl.value || '').trim();
    const value = Annot.normalizeHexColor(raw.startsWith('#') ? raw : `#${raw}`);
    customColorHexEl.classList.toggle('is-invalid', Boolean(raw) && !value);
    if (value) setColor(value);
  }

  function onCustomColorHexCommit() {
    const raw = String(customColorHexEl.value || '').trim();
    const value = Annot.normalizeHexColor(raw.startsWith('#') ? raw : `#${raw}`);
    if (value) {
      setColor(value);
    } else {
      customColorHexEl.value = color.toLowerCase();
      customColorHexEl.classList.remove('is-invalid');
    }
  }

  function loadPresets() {
    try {
      presets = Annot.normalizePresets(window.localStorage.getItem(PRESET_STORAGE_KEY));
    } catch {
      presets = [];
    }
    renderPresets();
  }

  function persistPresets() {
    try {
      window.localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(presets));
    } catch (error) {
      console.warn('[Pinloom] Could not save style presets:', error.message);
    }
  }

  function renderPresets() {
    if (!presetListEl) return;
    presetListEl.textContent = '';
    presets.forEach((preset, index) => {
      const chip = document.createElement('div');
      chip.className = 'preset-chip';
      const apply = document.createElement('button');
      apply.type = 'button';
      apply.className = 'preset-apply';
      apply.dataset.presetApply = String(index);
      apply.title = `${preset.name} · ${preset.color} · size ${preset.size} · ${preset.line} line, ${preset.fill} fill, shadow ${preset.shadow ? 'on' : 'off'}`;
      const dot = document.createElement('span');
      dot.className = 'preset-dot';
      dot.style.background = preset.color;
      const label = document.createElement('span');
      label.className = 'preset-apply-label';
      label.textContent = preset.name;
      apply.appendChild(dot);
      apply.appendChild(label);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'preset-remove';
      remove.dataset.presetDelete = String(index);
      remove.setAttribute('aria-label', `Delete preset ${preset.name}`);
      remove.title = `Delete preset ${preset.name}`;
      remove.textContent = '×';
      chip.appendChild(apply);
      chip.appendChild(remove);
      presetListEl.appendChild(chip);
    });
    if (presetCountEl) presetCountEl.textContent = presets.length ? `${presets.length} of ${Annot.PRESET_LIMIT}` : '';
  }

  function applyPreset(index) {
    if (state !== 'editing' || busy || done) return;
    const preset = presets[Number(index)];
    if (!preset) return;
    finishText(true);
    color = preset.color;
    size = clamp(preset.size, 1, 10);
    style = Annot.normalizeStyle({ line: preset.line, fill: preset.fill, shadow: preset.shadow });
    applyToolUi();
    showToast(`Preset “${preset.name}” applied`, 'info', 1400);
  }

  function savePresetFromCurrent() {
    if (state !== 'editing' || busy || done) return;
    const name = String(presetNameEl.value || '').replace(/\s+/g, ' ').trim().slice(0, Annot.PRESET_NAME_MAX);
    if (!name) {
      showToast('Type a preset name first.', 'info', 1800);
      presetNameEl.focus();
      return;
    }
    presets = Annot.addPreset(presets, { name, color, size, line: style.line, fill: style.fill, shadow: style.shadow });
    persistPresets();
    renderPresets();
    presetNameEl.value = '';
    positionStylePanel();
    showToast(`Preset “${name}” saved`, 'info', 1500);
  }

  function deletePreset(index) {
    if (state !== 'editing' || busy || done) return;
    const preset = presets[Number(index)];
    if (!preset) return;
    presets = Annot.removePreset(presets, preset.name);
    persistPresets();
    renderPresets();
    positionStylePanel();
  }

  function updateEraserRing(clientX, clientY) {
    if (tool !== 'eraser' || state !== 'editing' || busy || done) {
      hideEraserRing();
      return;
    }
    eraserRingEl.hidden = false;
    eraserRingEl.style.left = `${clientX}px`;
    eraserRingEl.style.top = `${clientY}px`;
  }

  function hideEraserRing() {
    eraserRingEl.hidden = true;
  }

  function setControlsDisabled(disabled) {
    for (const control of toolbarEl.querySelectorAll('button, input')) control.disabled = disabled;
    if (disabled) closeFormatMenu();
    for (const control of stylePanelEl.querySelectorAll('button, input')) control.disabled = disabled;
    toolbarEl.classList.toggle('is-busy', disabled);
    overlayEl.classList.toggle('is-busy', disabled);
    if (disabled) {
      closeStylePanel();
      hideEraserRing();
    }
    if (!disabled) updateUndoState();
  }

  function syncFormatUi() {
    formatValueEl.textContent = FORMAT_NAMES[saveFormat] || 'PNG';
    for (const option of formatMenuEl.querySelectorAll('[data-format]')) {
      const selected = option.dataset.format === saveFormat;
      option.classList.toggle('is-selected', selected);
      option.setAttribute('aria-selected', String(selected));
    }
  }

  function openFormatMenu() {
    if (busy || done) return;
    closeStylePanel();
    formatMenuOpen = true;
    formatMenuEl.hidden = false;
    formatBtn.setAttribute('aria-expanded', 'true');
    // Open upward unless the toolbar sits near the top of the screen.
    const rect = toolbarEl.getBoundingClientRect();
    formatMenuEl.classList.toggle('opens-down', rect.top < 250);
    syncFormatUi();
    const selected = formatMenuEl.querySelector('.format-option.is-selected');
    if (selected) selected.focus();
  }

  function closeFormatMenu() {
    formatMenuOpen = false;
    formatMenuEl.hidden = true;
    formatBtn.setAttribute('aria-expanded', 'false');
  }

  function setSaveFormat(format) {
    saveFormat = normalizeFormat(format);
    syncFormatUi();
    closeFormatMenu();
    formatBtn.focus();
    showToast(`Save format: ${FORMAT_NAMES[saveFormat]}`, 'info', 1200);
  }

  function onFormatMenuKeyDown(event) {
    const options = [...formatMenuEl.querySelectorAll('[data-format]')];
    const index = options.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeFormatMenu();
      formatBtn.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown'
        ? options[(index + 1) % options.length]
        : options[(index - 1 + options.length) % options.length];
      next.focus();
    } else if ((event.key === 'Enter' || event.key === ' ') && index >= 0) {
      event.preventDefault();
      event.stopPropagation();
      setSaveFormat(options[index].dataset.format);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      (event.key === 'Home' ? options[0] : options[options.length - 1]).focus();
    }
  }

  function onToolbarClick(event) {
    if (event.target.closest('.format-control')) return;
    if (event.target.closest('#snapToggleToolbar')) { toggleSnap(); return; }
    const toolButton = event.target.closest('[data-tool]');
    if (toolButton) { setTool(toolButton.dataset.tool); return; }
    const swatch = event.target.closest('[data-color]');
    if (swatch) { setColor(swatch.dataset.color); return; }
    const actionButton = event.target.closest('button');
    if (!actionButton) return;
    if (actionButton === adjustBtn) {
      if (state === 'refining') finishRefine();
      else beginRefine();
      return;
    }
    if (actionButton === undoBtn) { undoLast(); return; }
    if (actionButton === redoBtn) { redoLast(); return; }
    if (actionButton === styleBtn) { toggleStylePanel(); return; }
    if (actionButton === copyBtn) { commitAction('copy'); return; }
    if (actionButton === saveBtn) { commitAction('save'); return; }
    if (actionButton === pinBtn) { commitAction('pin'); }
  }

  // ---------------------------------------------------------------------------
  // Pixel fine-tuning (Adjust area)
  // ---------------------------------------------------------------------------

  function positionRefineFrame() {
    if (!sel || state !== 'refining') {
      refineFrameEl.hidden = true;
      return;
    }
    refineFrameEl.hidden = false;
    refineFrameEl.style.left = `${sel.x}px`;
    refineFrameEl.style.top = `${sel.y}px`;
    refineFrameEl.style.width = `${sel.width}px`;
    refineFrameEl.style.height = `${sel.height}px`;
  }

  function applyRefineUi() {
    const refining = state === 'refining';
    overlayEl.classList.toggle('is-refining', refining);
    // Annotation controls pause while moving/resizing; Move, Snap and the
    // Copy/Save/Pin actions stay live so the toggle state is always visible.
    for (const control of toolbarEl.querySelectorAll('[data-tool], [data-color], #customColor, #customColorHex, #sizeRange, #undoBtn, #redoBtn, #styleBtn')) {
      control.disabled = refining || busy;
    }
    positionRefineFrame();
    updateUndoState();
  }

  function beginRefine() {
    if (state !== 'editing' || busy || done || !sel) return;
    finishText(true);
    if (drawing) finishStroke(null);
    if (annotations.length > 0) {
      showToast('Undo your annotations before moving the area.', 'warn', 2800);
      return;
    }
    redoStack = [];
    state = 'refining';
    overlayEl.dataset.state = 'refining';
    if (snapEnabled && frame && !uiBoxesCss.length) scheduleDetection(frame);
    closeStylePanel();
    closeFormatMenu();
    hideEraserRing();
    textInputEl.hidden = true;
    refineHudEl.hidden = false;
    rebuildEditorCanvas();
    applyRefineUi();
    positionToolbar();
    showSizeBadge(sel);
  }

  function finishRefine() {
    if (state !== 'refining') return;
    refineDrag = null;
    overlayEl.style.cursor = '';
    state = 'editing';
    overlayEl.dataset.state = 'editing';
    refineHudEl.hidden = true;
    refineFrameEl.hidden = true;
    hideSizeBadge();
    if (!frame || !sel) return;
    rebuildEditorCanvas();
    applyRefineUi();
    applyToolUi();
    updateUndoState();
    positionToolbar();
  }

  function refineZoneAt(clientX, clientY) {
    if (!sel) return null;
    const edge = Math.max(4, Math.min(14, Math.floor(Math.min(sel.width, sel.height) / 3)));
    const left = sel.x;
    const top = sel.y;
    const right = sel.x + sel.width;
    const bottom = sel.y + sel.height;
    const nearLeft = Math.abs(clientX - left) <= edge;
    const nearRight = Math.abs(clientX - right) <= edge;
    const nearTop = Math.abs(clientY - top) <= edge;
    const nearBottom = Math.abs(clientY - bottom) <= edge;
    const insideX = clientX > left - edge && clientX < right + edge;
    const insideY = clientY > top - edge && clientY < bottom + edge;
    if (!insideX || !insideY) return null;
    let zone = '';
    if (nearTop) zone += 'n';
    else if (nearBottom) zone += 's';
    if (nearLeft) zone += 'w';
    else if (nearRight) zone += 'e';
    return zone || 'move';
  }

  function refineCursor(zone) {
    if (!zone) return 'crosshair';
    if (zone === 'move') return 'move';
    return `${zone}-resize`;
  }

  function snapEdge(value, axis, span = null) {
    if (!snapEnabled || !uiBoxesCss.length) return value;
    let best = value;
    let bestDist = SNAP_TOLERANCE + 2;
    for (const box of uiBoxesCss) {
      if (span) {
        const boxStart = axis === 'x' ? box.y : box.x;
        const boxEnd = boxStart + (axis === 'x' ? box.height : box.width);
        if (boxEnd < span.start || boxStart > span.end) continue;
      }
      const edges = axis === 'x' ? [box.x, box.x + box.width] : [box.y, box.y + box.height];
      for (const edgeValue of edges) {
        const dist = Math.abs(edgeValue - value);
        if (dist < bestDist) {
          bestDist = dist;
          best = edgeValue;
        }
      }
    }
    return best;
  }

  function onRefinePointerDown(event) {
    if (state !== 'refining' || busy || done || event.button !== 0) return false;
    if (event.target.closest('.toolbar, .style-panel, .refine-hud, .toast, button, input')) return false;
    const zone = refineZoneAt(event.clientX, event.clientY);
    if (!zone) return false;
    try { overlayEl.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    refineDrag = {
      pointerId: event.pointerId,
      zone,
      startX: event.clientX,
      startY: event.clientY,
      startSel: { ...sel }
    };
    event.preventDefault();
    return true;
  }

  function onRefinePointerMove(event) {
    if (state !== 'refining') return;
    if (!refineDrag) {
      if (!event.target.closest('.toolbar, .refine-hud, button, input')) {
        overlayEl.style.cursor = refineCursor(refineZoneAt(event.clientX, event.clientY));
      }
      return;
    }
    if (event.pointerId !== refineDrag.pointerId || !frame) return;
    const display = frameDisplayRect();
    const unitX = display.width / frame.width;
    const unitY = display.height / frame.height;
    const minWidth = MIN_CROP_PIXELS * unitX;
    const minHeight = MIN_CROP_PIXELS * unitY;
    const minX = display.x;
    const minY = display.y;
    const maxX = display.x + display.width;
    const maxY = display.y + display.height;
    const start = refineDrag.startSel;
    const dx = event.clientX - refineDrag.startX;
    const dy = event.clientY - refineDrag.startY;
    let left = start.x;
    let top = start.y;
    let right = start.x + start.width;
    let bottom = start.y + start.height;
    const zone = refineDrag.zone;
    const snap = (value, axis, span) => (event.altKey ? value : snapEdge(value, axis, span));
    if (zone === 'move') {
      const width = right - left;
      const height = bottom - top;
      left = snap(start.x + dx, 'x', { start: top, end: bottom });
      top = snap(start.y + dy, 'y', { start: left, end: right });
      // Snapping one edge must not change the size.
      if (Math.abs(left - (start.x + dx)) > SNAP_TOLERANCE + 2) left = start.x + dx;
      if (Math.abs(top - (start.y + dy)) > SNAP_TOLERANCE + 2) top = start.y + dy;
      left = clamp(left, minX, Math.max(minX, maxX - width));
      top = clamp(top, minY, Math.max(minY, maxY - height));
      right = left + width;
      bottom = top + height;
    } else {
      if (zone.includes('w')) left = clamp(snap(start.x + dx, 'x', { start: top, end: bottom }), minX, right - minWidth);
      if (zone.includes('e')) right = clamp(snap(start.x + start.width + dx, 'x', { start: top, end: bottom }), left + minWidth, maxX);
      if (zone.includes('n')) top = clamp(snap(start.y + dy, 'y', { start: left, end: right }), minY, bottom - minHeight);
      if (zone.includes('s')) bottom = clamp(snap(start.y + start.height + dy, 'y', { start: left, end: right }), top + minHeight, maxY);
    }
    sel = { x: left, y: top, width: right - left, height: bottom - top };
    rebuildEditorCanvas();
    positionRefineFrame();
    showSizeBadge(sel);
  }

  function onRefinePointerEnd(event) {
    if (!refineDrag || event.pointerId !== refineDrag.pointerId) return;
    refineDrag = null;
    positionToolbar();
  }

  function handleRefineKey(event) {
    const refineKey = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (refineKey === 'g' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      finishRefine();
      return true;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      finishRefine();
      return true;
    }
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const arrow = ARROW_STEPS[event.key];
    const isEdge = key === 'w' || key === 'a' || key === 's' || key === 'd';
    if (!arrow && !isEdge) return false;
    if (event.ctrlKey || event.metaKey) return false;
    event.preventDefault();
    if (!sel || !frame) return true;

    const step = event.shiftKey ? 10 : 1;
    const display = frameDisplayRect();
    const unitX = display.width / frame.width;
    const unitY = display.height / frame.height;
    const minWidth = MIN_CROP_PIXELS * unitX;
    const minHeight = MIN_CROP_PIXELS * unitY;
    const minX = display.x;
    const minY = display.y;
    const maxX = display.x + display.width;
    const maxY = display.y + display.height;

    let left = sel.x;
    let top = sel.y;
    let right = sel.x + sel.width;
    let bottom = sel.y + sel.height;

    if (arrow) {
      const width = right - left;
      const height = bottom - top;
      left = clamp(left + arrow[0] * step * unitX, minX, Math.max(minX, maxX - width));
      top = clamp(top + arrow[1] * step * unitY, minY, Math.max(minY, maxY - height));
      right = left + width;
      bottom = top + height;
    } else if (event.altKey) {
      // Alt shrinks the chosen edge inward.
      if (key === 'w') top = Math.min(bottom - minHeight, top + step * unitY);
      else if (key === 's') bottom = Math.max(top + minHeight, bottom - step * unitY);
      else if (key === 'a') left = Math.min(right - minWidth, left + step * unitX);
      else if (key === 'd') right = Math.max(left + minWidth, right - step * unitX);
    } else {
      // W/A/S/D grow the top/left/bottom/right edge outward.
      if (key === 'w') top = Math.max(minY, top - step * unitY);
      else if (key === 's') bottom = Math.min(maxY, bottom + step * unitY);
      else if (key === 'a') left = Math.max(minX, left - step * unitX);
      else if (key === 'd') right = Math.min(maxX, right + step * unitX);
    }

    left = clamp(left, minX, maxX - minWidth);
    top = clamp(top, minY, maxY - minHeight);
    right = clamp(right, left + minWidth, maxX);
    bottom = clamp(bottom, top + minHeight, maxY);
    const next = { x: left, y: top, width: right - left, height: bottom - top };
    if (Math.abs(next.x - sel.x) < 1e-6 && Math.abs(next.y - sel.y) < 1e-6
      && Math.abs(next.width - sel.width) < 1e-6 && Math.abs(next.height - sel.height) < 1e-6) {
      return true;
    }
    sel = next;
    rebuildEditorCanvas();
    positionRefineFrame();
    showSizeBadge(sel);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------

  function uiScale() {
    return sel && sel.width > 0 ? canvasW / sel.width : 1;
  }

  function canvasPoint(event) {
    const rect = canvasEl.getBoundingClientRect();
    const scaleX = canvasW / Math.max(1, rect.width);
    const scaleY = canvasH / Math.max(1, rect.height);
    return {
      x: clamp((event.clientX - rect.left) * scaleX, 0, canvasW),
      y: clamp((event.clientY - rect.top) * scaleY, 0, canvasH)
    };
  }

  function eraserTolerance() {
    return 8 * uiScale();
  }

  function eraseAnnotationsAt(point) {
    if (!eraserSession) return;
    const result = Annot.eraseAt(annotations, point, eraserTolerance(), uiScale());
    if (result.removed > 0) {
      // Removing a callout renumbers the rest in reading order.
      annotations = Annot.renumberCallouts(result.remaining, uiScale()).annotations;
      eraserSession.removed = true;
      render();
    }
  }

  function onCanvasPointerDown(event) {
    if (state !== 'editing' || busy || done || event.button !== 0) return;
    if (!textInputEl.hidden) finishText(true);
    if (stylePanelOpen) closeStylePanel();
    if (tool === 'text') {
      event.preventDefault();
      openTextInput(canvasPoint(event));
      return;
    }
    const point = canvasPoint(event);
    if (tool === 'eraser') {
      drawing = true;
      strokePointerId = event.pointerId;
      eraserSession = { pointerId: event.pointerId, before: annotations.slice(), removed: false };
      try { canvasEl.setPointerCapture(event.pointerId); } catch { /* ignore */ }
      updateEraserRing(event.clientX, event.clientY);
      event.preventDefault();
      eraseAnnotationsAt(point);
      return;
    }
    drawing = true;
    strokePointerId = event.pointerId;
    if (tool === 'pen' || tool === 'highlighter') {
      draft = { type: tool, color, size, points: [point], style: Annot.normalizeStyle(style) };
    } else if (tool === 'callout') {
      draft = {
        type: 'callout',
        x: point.x,
        y: point.y,
        number: Annot.nextCalloutNumber(annotations),
        color,
        size,
        style: Annot.normalizeStyle(style),
        leader: null
      };
    } else {
      draft = {
        type: tool,
        color,
        size,
        x1: point.x,
        y1: point.y,
        x2: point.x,
        y2: point.y,
        style: Annot.normalizeStyle(style)
      };
    }
    try { canvasEl.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    event.preventDefault();
    render();
  }

  function onCanvasPointerMove(event) {
    if (tool === 'eraser') updateEraserRing(event.clientX, event.clientY);
    if (eraserSession && event.pointerId === eraserSession.pointerId) {
      eraseAnnotationsAt(canvasPoint(event));
      return;
    }
    if (!drawing || !draft || event.pointerId !== strokePointerId) return;
    const point = canvasPoint(event);
    if (draft.type === 'pen' || draft.type === 'highlighter') {
      const last = draft.points[draft.points.length - 1];
      if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= Math.max(0.5, uiScale() * 0.6)) {
        draft.points.push(point);
      }
    } else if (draft.type === 'callout') {
      updateCalloutDraftLeader(draft, point);
    } else {
      draft.x2 = point.x;
      draft.y2 = point.y;
    }
    render();
  }

  function updateCalloutDraftLeader(target, point) {
    const threshold = CALLOUT_DRAG_MIN * uiScale();
    if (Math.hypot(point.x - target.x, point.y - target.y) >= threshold) {
      target.leader = { x: point.x, y: point.y };
    } else {
      target.leader = null;
    }
  }

  function finishStroke(event) {
    if (eraserSession && (!event || event.pointerId === eraserSession.pointerId)) {
      const session = eraserSession;
      if (event && event.type === 'pointerup') eraseAnnotationsAt(canvasPoint(event));
      drawing = false;
      if (event) {
        try {
          if (canvasEl.hasPointerCapture(event.pointerId)) canvasEl.releasePointerCapture(event.pointerId);
        } catch { /* ignore */ }
      }
      strokePointerId = null;
      eraserSession = null;
      if (event && event.type === 'pointercancel') {
        annotations = session.before;
        updateUndoState();
        render();
        return;
      }
      if (session.removed) pushUndoSnapshot(session.before);
      updateUndoState();
      render();
      return;
    }
    if (!drawing || !draft || (event && event.pointerId !== strokePointerId)) return;
    if (event && event.type === 'pointerup') {
      const point = canvasPoint(event);
      if (draft.type === 'pen' || draft.type === 'highlighter') {
        const last = draft.points[draft.points.length - 1];
        if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 0.5) draft.points.push(point);
      } else if (draft.type === 'callout') {
        const threshold = CALLOUT_DRAG_MIN * uiScale();
        if (Math.hypot(point.x - draft.x, point.y - draft.y) >= threshold) {
          // A drag keeps the circle at the start and draws a leader line.
          draft.leader = { x: point.x, y: point.y };
        } else {
          // A plain click places the numbered circle under the cursor.
          draft.x = point.x;
          draft.y = point.y;
          draft.leader = null;
        }
      } else {
        draft.x2 = point.x;
        draft.y2 = point.y;
      }
    }
    drawing = false;
    if (event) {
      try {
        if (canvasEl.hasPointerCapture(event.pointerId)) canvasEl.releasePointerCapture(event.pointerId);
      } catch { /* ignore */ }
    }
    strokePointerId = null;

    if (event && event.type === 'pointercancel') {
      draft = null;
      render();
      return;
    }

    const candidate = draft;
    draft = null;
    let placed = null;
    if (candidate && isAnnotationValid(candidate)) {
      pushUndoSnapshot(annotations.slice());
      annotations.push(candidate);
      placed = candidate;
    }
    updateUndoState();
    render();
    if (placed && placed.type === 'callout' && Annot.calloutLeader(placed)) {
      openCalloutLabel(placed);
    }
  }

  function isAnnotationValid(annotation) {
    const scale = uiScale();
    if (annotation.type === 'pen' || annotation.type === 'highlighter') return annotation.points.length > 0;
    if (annotation.type === 'callout') return true;
    if (annotation.type === 'arrow' || annotation.type === 'line') {
      return Math.hypot(annotation.x2 - annotation.x1, annotation.y2 - annotation.y1) >= 4 * scale;
    }
    if (annotation.type === 'rect' || annotation.type === 'ellipse' || annotation.type === 'mosaic' || annotation.type === 'blur') {
      return Math.abs(annotation.x2 - annotation.x1) >= 4 * scale && Math.abs(annotation.y2 - annotation.y1) >= 4 * scale;
    }
    return false;
  }

  function drawPolyline(context, points) {
    if (!points.length) return;
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) context.lineTo(points[index].x, points[index].y);
    if (points.length === 1) context.lineTo(points[0].x + 0.01, points[0].y);
    context.stroke();
  }

  function applyStrokeStyle(context, style, lineWidth, scale, cap = 'butt') {
    context.setLineDash(Annot.dashPattern(style.line, lineWidth, scale));
    context.lineCap = style.line === 'dotted' ? 'round' : cap;
  }

  function applyShadow(context, style, scale) {
    if (!style.shadow) return;
    context.shadowColor = 'rgba(0, 0, 0, 0.45)';
    context.shadowBlur = 8 * scale;
    context.shadowOffsetY = 3 * scale;
  }

  function fillShape(context, color, alpha) {
    if (alpha <= 0) return;
    const previous = context.globalAlpha;
    context.globalAlpha = previous * alpha;
    context.fillStyle = color;
    context.fill();
    context.globalAlpha = previous;
  }

  function drawAnnotation(context, annotation, scale) {
    context.save();
    const lineWidth = Math.max(1, annotation.size * scale);
    const style = Annot.normalizeStyle(annotation.style);

    if (annotation.type === 'rect') {
      const x = Math.min(annotation.x1, annotation.x2);
      const y = Math.min(annotation.y1, annotation.y2);
      const width = Math.abs(annotation.x2 - annotation.x1);
      const height = Math.abs(annotation.y2 - annotation.y1);
      applyShadow(context, style, scale);
      if (style.fill !== 'none') {
        roundedRectPath(context, x, y, width, height);
        fillShape(context, annotation.color, Annot.fillAlpha(style.fill));
      }
      context.strokeStyle = annotation.color;
      context.lineWidth = lineWidth;
      context.lineJoin = 'round';
      applyStrokeStyle(context, style, lineWidth, scale, 'butt');
      roundedRectPath(context, x, y, width, height);
      context.stroke();
    } else if (annotation.type === 'ellipse') {
      const cx = (annotation.x1 + annotation.x2) / 2;
      const cy = (annotation.y1 + annotation.y2) / 2;
      const rx = Math.abs(annotation.x2 - annotation.x1) / 2;
      const ry = Math.abs(annotation.y2 - annotation.y1) / 2;
      if (rx < 0.5 || ry < 0.5) { context.restore(); return; }
      applyShadow(context, style, scale);
      context.beginPath();
      context.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      if (style.fill !== 'none') fillShape(context, annotation.color, Annot.fillAlpha(style.fill));
      context.strokeStyle = annotation.color;
      context.lineWidth = lineWidth;
      context.lineJoin = 'round';
      applyStrokeStyle(context, style, lineWidth, scale, 'butt');
      context.stroke();
    } else if (annotation.type === 'line') {
      applyShadow(context, style, scale);
      context.strokeStyle = annotation.color;
      context.lineWidth = lineWidth;
      context.lineJoin = 'round';
      applyStrokeStyle(context, style, lineWidth, scale, 'round');
      context.beginPath();
      context.moveTo(annotation.x1, annotation.y1);
      context.lineTo(annotation.x2, annotation.y2);
      context.stroke();
    } else if (annotation.type === 'arrow') {
      const dx = annotation.x2 - annotation.x1;
      const dy = annotation.y2 - annotation.y1;
      const length = Math.hypot(dx, dy);
      if (length < 0.5) { context.restore(); return; }
      const angle = Math.atan2(dy, dx);
      const headLength = Math.min(length * 0.65, Math.max(12 * scale, lineWidth * 4));
      const shaftEndX = annotation.x2 - Math.cos(angle) * headLength * 0.86;
      const shaftEndY = annotation.y2 - Math.sin(angle) * headLength * 0.86;
      applyShadow(context, style, scale);
      context.strokeStyle = annotation.color;
      context.fillStyle = annotation.color;
      context.lineWidth = lineWidth;
      context.lineJoin = 'round';
      applyStrokeStyle(context, style, lineWidth, scale, 'round');
      context.beginPath();
      context.moveTo(annotation.x1, annotation.y1);
      context.lineTo(shaftEndX, shaftEndY);
      context.stroke();
      context.setLineDash([]);
      const spread = 0.48;
      context.beginPath();
      context.moveTo(annotation.x2, annotation.y2);
      context.lineTo(annotation.x2 - Math.cos(angle - spread) * headLength, annotation.y2 - Math.sin(angle - spread) * headLength);
      context.lineTo(annotation.x2 - Math.cos(angle + spread) * headLength, annotation.y2 - Math.sin(angle + spread) * headLength);
      context.closePath();
      context.fill();
    } else if (annotation.type === 'callout') {
      const radius = Annot.calloutRadius(annotation.size, scale);
      const leader = Annot.calloutLeader(annotation);
      if (leader) {
        applyShadow(context, style, scale);
        context.strokeStyle = annotation.color;
        context.lineWidth = lineWidth;
        context.lineJoin = 'round';
        applyStrokeStyle(context, style, lineWidth, scale, 'round');
        context.beginPath();
        context.moveTo(leader.x1, leader.y1);
        context.lineTo(leader.x2, leader.y2);
        context.stroke();
        context.setLineDash([]);
        // A small dot marks where the leader points.
        context.fillStyle = annotation.color;
        context.beginPath();
        context.arc(leader.x2, leader.y2, Math.max(lineWidth * 1.6, 3.5 * scale), 0, Math.PI * 2);
        context.fill();
      }
      applyShadow(context, style, scale);
      context.beginPath();
      context.arc(annotation.x, annotation.y, radius, 0, Math.PI * 2);
      context.fillStyle = annotation.color;
      context.fill();
      context.shadowColor = 'transparent';
      context.shadowBlur = 0;
      context.shadowOffsetY = 0;
      const parsed = Color && typeof Color.parseColor === 'function' ? Color.parseColor(annotation.color) : null;
      const labelColor = parsed && typeof Color.textColorFor === 'function' ? Color.textColorFor(parsed) : '#ffffff';
      const fontPx = Math.max(9, radius * 1.08);
      context.font = `800 ${fontPx}px ui-sans-serif, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillStyle = labelColor;
      context.fillText(String(annotation.number), annotation.x, annotation.y + radius * 0.04);
      const layout = Annot.calloutLabelLayout(annotation, scale);
      if (layout) {
        context.font = `700 ${layout.fontPx}px ui-sans-serif, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
        context.textAlign = layout.align;
        context.textBaseline = layout.baseline;
        context.lineJoin = 'round';
        context.lineWidth = Math.max(2, 3.2 * scale);
        context.strokeStyle = 'rgba(0, 0, 0, 0.62)';
        context.strokeText(layout.text, layout.x, layout.y);
        context.fillStyle = annotation.color;
        context.fillText(layout.text, layout.x, layout.y);
      }
    } else if (annotation.type === 'pen') {
      context.strokeStyle = annotation.color;
      context.fillStyle = annotation.color;
      context.lineWidth = lineWidth;
      context.lineCap = 'round';
      context.lineJoin = 'round';
      if (annotation.points.length === 1) {
        context.beginPath();
        context.arc(annotation.points[0].x, annotation.points[0].y, lineWidth / 2, 0, Math.PI * 2);
        context.fill();
      } else {
        drawPolyline(context, annotation.points);
      }
    } else if (annotation.type === 'highlighter') {
      const width = Math.max(2, (annotation.size * 4 + 8) * scale);
      context.globalAlpha = 0.36;
      context.strokeStyle = annotation.color;
      context.fillStyle = annotation.color;
      context.lineWidth = width;
      context.lineCap = 'round';
      context.lineJoin = 'round';
      if (annotation.points.length === 1) {
        context.beginPath();
        context.arc(annotation.points[0].x, annotation.points[0].y, width / 2, 0, Math.PI * 2);
        context.fill();
      } else {
        drawPolyline(context, annotation.points);
      }
    } else if (annotation.type === 'text') {
      const fontPx = Math.max(8, (13 + annotation.size * 3) * scale);
      context.font = `700 ${fontPx}px ui-sans-serif, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
      context.textBaseline = 'top';
      context.textAlign = 'left';
      context.fillStyle = annotation.color;
      context.shadowColor = 'rgba(0, 0, 0, 0.45)';
      context.shadowBlur = Math.max(2, 3 * scale);
      context.shadowOffsetY = Math.max(1, scale);
      context.fillText(annotation.text, annotation.x, annotation.y);
    } else if (annotation.type === 'mosaic') {
      const region = clampRegion(annotation);
      if (region.width < 1 || region.height < 1) { context.restore(); return; }
      const block = Math.max(3, Math.round((annotation.size * 2 + 2) * scale));
      const smallW = Math.max(1, Math.ceil(region.width / block));
      const smallH = Math.max(1, Math.ceil(region.height / block));
      const small = document.createElement('canvas');
      small.width = smallW;
      small.height = smallH;
      const smallCtx = small.getContext('2d');
      smallCtx.imageSmoothingEnabled = true;
      smallCtx.drawImage(baseCanvas, region.x, region.y, region.width, region.height, 0, 0, smallW, smallH);
      context.imageSmoothingEnabled = false;
      context.drawImage(small, 0, 0, smallW, smallH, region.x, region.y, region.width, region.height);
    } else if (annotation.type === 'blur') {
      const region = clampRegion(annotation);
      if (region.width < 1 || region.height < 1) { context.restore(); return; }
      const radius = Math.max(2, (annotation.size * 2 + 2) * scale);
      const pad = Math.ceil(radius * 2);
      const px0 = clamp(region.x - pad, 0, canvasW);
      const py0 = clamp(region.y - pad, 0, canvasH);
      const px1 = clamp(region.x + region.width + pad, 0, canvasW);
      const py1 = clamp(region.y + region.height + pad, 0, canvasH);
      if (px1 <= px0 || py1 <= py0) { context.restore(); return; }
      context.beginPath();
      context.rect(region.x, region.y, region.width, region.height);
      context.clip();
      context.filter = `blur(${radius}px)`;
      context.drawImage(baseCanvas, px0, py0, px1 - px0, py1 - py0, px0, py0, px1 - px0, py1 - py0);
    }

    context.restore();
  }

  function clampRegion(annotation) {
    const x1 = clamp(Math.round(Math.min(annotation.x1, annotation.x2)), 0, canvasW);
    const y1 = clamp(Math.round(Math.min(annotation.y1, annotation.y2)), 0, canvasH);
    const x2 = clamp(Math.round(Math.max(annotation.x1, annotation.x2)), 0, canvasW);
    const y2 = clamp(Math.round(Math.max(annotation.y1, annotation.y2)), 0, canvasH);
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  }

  function render() {
    if (!canvasCtx || !baseCanvas) return;
    canvasCtx.setTransform(1, 0, 0, 1, 0, 0);
    canvasCtx.globalAlpha = 1;
    canvasCtx.globalCompositeOperation = 'source-over';
    canvasCtx.filter = 'none';
    canvasCtx.clearRect(0, 0, canvasW, canvasH);
    canvasCtx.drawImage(baseCanvas, 0, 0);
    const scale = uiScale();
    for (const annotation of annotations) drawAnnotation(canvasCtx, annotation, scale);
    if (draft) drawAnnotation(canvasCtx, draft, scale);
  }

  // ---------------------------------------------------------------------------
  // Text labels
  // ---------------------------------------------------------------------------

  function openTextInput(point) {
    finishText(true);
    const scale = uiScale();
    const fontSize = 13 + size * 3;
    const estimatedCharWidth = fontSize * 0.62;
    const width = clamp(Math.round(Math.max(140, 12 * estimatedCharWidth)), 140, Math.min(280, Math.max(140, window.innerWidth - 24)));
    let left = Math.round(sel.x + point.x / scale);
    let top = Math.round(sel.y + point.y / scale);
    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - width - 8);
    if (top + fontSize * 2 + 8 > window.innerHeight - 8) top = Math.max(8, window.innerHeight - fontSize * 2 - 16);
    const canvasX = clamp((left - sel.x) * scale, 0, canvasW);
    const canvasY = clamp((top - sel.y) * scale, 0, canvasH);

    textDraft = { x: canvasX, y: canvasY, color, size };
    labelDraft = null;
    textInputEl.value = '';
    textInputEl.placeholder = 'Type a label…';
    textInputEl.hidden = false;
    textInputEl.style.left = `${left}px`;
    textInputEl.style.top = `${top}px`;
    textInputEl.style.width = `${width}px`;
    textInputEl.style.fontSize = `${fontSize}px`;
    textInputEl.style.color = color;
    textInputEl.style.background = color.toLowerCase() === '#0b0d12' ? 'rgba(255, 255, 255, 0.86)' : 'rgba(8, 10, 16, 0.74)';
    updateUndoState();
    requestAnimationFrame(() => {
      if (!textDraft) return;
      textInputEl.focus({ preventScroll: true });
      const end = textInputEl.value.length;
      textInputEl.setSelectionRange(end, end);
    });
  }

  /** Text box for the optional label at the end of a callout leader line. */
  function openCalloutLabel(annotation) {
    if (!sel || !frame || state !== 'editing' || busy || done) return;
    const scale = uiScale();
    // calloutLabelLayout needs text to size the box; use a placeholder for the
    // empty label while the user types into the input.
    const layout = Annot.calloutLabelLayout(annotation.label ? annotation : { ...annotation, label: 'Label' }, scale);
    if (!layout || !layout.box) return;
    finishText(true);
    const boxLeft = sel.x + layout.box.x / scale;
    const boxTop = sel.y + layout.box.y / scale;
    const boxWidth = layout.box.width / scale;
    const fontPx = Math.max(12, layout.fontPx / scale);
    const width = clamp(Math.round(Math.max(130, boxWidth + 28)), 130, Math.min(260, Math.max(130, window.innerWidth - 24)));
    let left = Math.round(layout.align === 'right' ? boxLeft + boxWidth - width : boxLeft);
    let top = Math.round(boxTop - 2);
    left = clamp(left, 8, Math.max(8, window.innerWidth - width - 8));
    top = clamp(top, 8, Math.max(8, window.innerHeight - (fontPx * 1.6 + 12)));
    labelDraft = { annotation };
    textDraft = null;
    textInputEl.value = '';
    textInputEl.placeholder = 'Optional label…';
    textInputEl.hidden = false;
    textInputEl.style.left = `${left}px`;
    textInputEl.style.top = `${top}px`;
    textInputEl.style.width = `${width}px`;
    textInputEl.style.fontSize = `${fontPx}px`;
    textInputEl.style.color = annotation.color;
    textInputEl.style.background = annotation.color.toLowerCase() === '#0b0d12' ? 'rgba(255, 255, 255, 0.86)' : 'rgba(8, 10, 16, 0.78)';
    updateUndoState();
    requestAnimationFrame(() => {
      if (!labelDraft) return;
      textInputEl.focus({ preventScroll: true });
      const end = textInputEl.value.length;
      textInputEl.setSelectionRange(end, end);
    });
  }

  function finishText(commit) {
    if (textInputEl.hidden) {
      textDraft = null;
      labelDraft = null;
      return;
    }
    const value = textInputEl.value.trim();
    const current = textDraft;
    const labelCurrent = labelDraft;
    textInputEl.hidden = true;
    textInputEl.value = '';
    textInputEl.placeholder = 'Type a label…';
    textDraft = null;
    labelDraft = null;
    if (labelCurrent) {
      // The callout already exists; the label is an optional addition to it.
      const target = labelCurrent.annotation;
      if (commit && value && annotations.includes(target)) {
        annotations = annotations.map((entry) => (entry === target ? { ...entry, label: value } : entry));
      }
      if (state === 'editing') updateUndoState();
      render();
      return;
    }
    if (commit && value && current) {
      pushUndoSnapshot(annotations.slice());
      annotations.push({
        type: 'text',
        x: current.x,
        y: current.y,
        text: value,
        color: current.color,
        size: current.size,
        style: Annot.normalizeStyle(style)
      });
    }
    if (state === 'editing') updateUndoState();
    render();
  }

  function onTextKeyDown(event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      finishText(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finishText(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Export, copy, save, pin
  // ---------------------------------------------------------------------------

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunk = 0x8000;
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + chunk));
    }
    return btoa(binary);
  }

  function buildOutputCanvas() {
    const out = document.createElement('canvas');
    out.width = canvasW;
    out.height = canvasH;
    const outCtx = out.getContext('2d');
    outCtx.drawImage(baseCanvas, 0, 0);
    const scale = uiScale();
    for (const annotation of annotations) drawAnnotation(outCtx, annotation, scale);
    return out;
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error(`The image could not be encoded as ${mime.split('/')[1].toUpperCase()}.`));
      }, mime, quality);
    });
  }

  async function encodeCanvas(canvas, format) {
    if (format === 'gif') {
      if (!Gif || typeof Gif.encodeGif !== 'function') throw new Error('GIF encoding is not available.');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const bytes = Gif.encodeGif(pixels, canvas.width, canvas.height, { dither: true });
      return arrayBufferToBase64(bytes.buffer);
    }
    const mime = format === 'jpg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
    const quality = format === 'png' ? undefined : 0.92;
    const blob = await canvasToBlob(canvas, mime, quality);
    return arrayBufferToBase64(await blob.arrayBuffer());
  }

  function normalizeFormat(value) {
    const key = String(value || 'png').toLowerCase();
    return key === 'jpg' || key === 'webp' || key === 'gif' ? key : 'png';
  }

  async function commitAction(action) {
    if (state === 'refining') finishRefine();
    if (state !== 'editing' || busy || done || !sel) return;
    closeFormatMenu();
    finishText(true);
    if (drawing) finishStroke(null);
    const format = normalizeFormat(saveFormat);
    busy = true;
    setControlsDisabled(true);
    try {
      const output = buildOutputCanvas();
      const pngBase64 = await encodeCanvas(output, 'png');
      let saveBase64 = null;
      if (action === 'save' && format !== 'png') {
        saveBase64 = await encodeCanvas(output, format);
      }
      const result = await api.commit({
        captureId: capture.captureId,
        action,
        pngBase64,
        saveFormat: format,
        saveBase64,
        selection: { x: sel.x, y: sel.y, width: sel.width, height: sel.height }
      });
      if (result && result.ok) {
        state = 'done';
        done = true;
        if (result.warning) {
          showToast(result.warning, 'warn', 2600);
          setTimeout(() => { try { api.done(capture.captureId); } catch { /* ignore */ } }, 1500);
        } else {
          try { api.done(capture.captureId); } catch (error) { console.error(error); }
        }
        return;
      }
      if (result && result.canceled) {
        showToast('Save canceled.', 'info', 1600);
      } else {
        showToast((result && result.error) || 'Something went wrong. Try again.', 'error', 4600);
      }
    } catch (error) {
      console.error(error);
      showToast(`Could not finish the capture: ${error.message}`, 'error', 4600);
    } finally {
      if (state !== 'done') {
        busy = false;
        setControlsDisabled(false);
      }
    }
  }

  function showToast(message, kind = 'info', duration = 3200) {
    clearTimeout(toastTimer);
    toastEl.hidden = false;
    toastEl.textContent = message;
    toastEl.className = `toast${kind === 'error' ? ' is-error' : kind === 'warn' ? ' is-warn' : ''}`;
    if (duration > 0) {
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, duration);
    }
  }

  // ---------------------------------------------------------------------------
  // Keyboard and events
  // ---------------------------------------------------------------------------

  function onKeyDown(event) {
    if (!textInputEl.hidden) return;
    const activeTag = event.target && event.target.tagName;
    const isFormControl = activeTag === 'SELECT' || activeTag === 'INPUT';
    if (event.target === presetNameEl && event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      savePresetFromCurrent();
      return;
    }
    if (formatMenuOpen && event.key === 'Escape') {
      event.preventDefault();
      closeFormatMenu();
      formatBtn.focus();
      return;
    }
    if (stylePanelOpen && event.key === 'Escape') {
      event.preventDefault();
      if (isFormControl) event.target.blur();
      closeStylePanel();
      return;
    }
    if (isFormControl) {
      if (event.key === 'Escape') event.target.blur();
      return;
    }

    if (event.key === 'Escape') {
      if (state === 'cancelled' || state === 'done') return;
      if ((state === 'editing' || state === 'refining') && busy) return;
      event.preventDefault();
      if (state === 'refining') { finishRefine(); return; }
      if (drawing) {
        if (eraserSession) { annotations = eraserSession.before; eraserSession = null; }
        drawing = false; draft = null; strokePointerId = null;
        updateUndoState(); render();
        return;
      }
      state = 'cancelled';
      try { api.cancel(); } catch (error) { console.error(error); }
      return;
    }

    if (state === 'refining') {
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (modifier && !event.altKey && !event.shiftKey && (key === 'c' || key === 's' || key === 'p')) {
        event.preventDefault();
        commitAction(key === 'c' ? 'copy' : key === 's' ? 'save' : 'pin');
        return;
      }
      handleRefineKey(event);
      return;
    }

    if (state === 'selecting') {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const selectKey = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (event.key === '[' || event.key === 'PageUp') {
        event.preventDefault();
        cycleFrame(-1);
        return;
      }
      if (event.key === ']' || event.key === 'PageDown') {
        event.preventDefault();
        cycleFrame(1);
        return;
      }
      if (selectKey === 'c') {
        event.preventDefault();
        if (event.shiftKey) cycleColorFormat();
        else copyPickedColor();
        return;
      }
      if (selectKey === 's') {
        event.preventDefault();
        toggleSnap();
        return;
      }
      if (selectKey === 'm') {
        event.preventDefault();
        toggleLoupe();
      }
      return;
    }

    if (state !== 'editing' || done) return;
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

    if (modifier && !event.altKey) {
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redoLast();
        else undoLast();
        return;
      }
      if (key === 'y') {
        event.preventDefault();
        redoLast();
        return;
      }
      if (event.shiftKey) return;
      if (key === 'c') { event.preventDefault(); commitAction('copy'); }
      else if (key === 's') { event.preventDefault(); commitAction('save'); }
      else if (key === 'p') { event.preventDefault(); commitAction('pin'); }
      return;
    }
    if (modifier || event.altKey) return;

    if (event.key === 'Enter') {
      // Let focused buttons/options activate normally; Enter only means
      // Copy when focus is on the canvas/body.
      if (event.target && event.target.closest && event.target.closest('button, input, select, textarea, [contenteditable]')) return;
      event.preventDefault();
      commitAction('copy');
      return;
    }
    if (event.shiftKey) return;
    if (key === 'g') {
      event.preventDefault();
      beginRefine();
      return;
    }
    if (key === 's') {
      event.preventDefault();
      toggleSnap();
      return;
    }
    const nextTool = TOOL_SHORTCUTS[key];
    if (nextTool) {
      event.preventDefault();
      setTool(nextTool);
    }
  }

  function onWindowBlur() {
    hideEraserRing();
    refineDrag = null;
    overlayEl.style.cursor = '';
    if (drawing) {
      if (eraserSession) {
        annotations = eraserSession.before;
        eraserSession = null;
      }
      drawing = false;
      draft = null;
      strokePointerId = null;
      updateUndoState();
      render();
    }
    if (state === 'selecting' && selectionDrag) {
      selectionDrag = null;
      clickSnapBox = null;
      resetSelectionVisual();
      hideHoverAssist();
    }
  }

  function onOverlayHover(event) {
    if (state !== 'selecting' || event.pointerType === 'touch' || selectionDrag) return;
    if (frameLoading) {
      hideHoverAssist();
      return;
    }
    if (event.target.closest('.frame-nav, .pick-hud, .refine-hud, .toolbar, .style-panel, .toast, .text-input, button, label')) {
      lastHover = null;
      hideHoverAssist();
      return;
    }
    const display = frameDisplayRect();
    const inside = event.clientX >= display.x && event.clientX <= display.x + display.width
      && event.clientY >= display.y && event.clientY <= display.y + display.height;
    if (!inside) {
      lastHover = null;
      hideHoverAssist();
      updatePickerReadout();
      return;
    }
    lastHover = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey };
    updateLoupeAt(event.clientX, event.clientY);
    updateSnapHoverAt(event.clientX, event.clientY, event.altKey);
  }

  function onOverlayPointerLeave() {
    if (selectionDrag) return;
    lastHover = null;
    hideHoverAssist();
  }

  function bindEvents() {
    overlayEl.addEventListener('pointerdown', onOverlayPointerDown);
    overlayEl.addEventListener('pointermove', onOverlayHover);
    overlayEl.addEventListener('pointerleave', onOverlayPointerLeave);
    window.addEventListener('pointermove', onSelectionMove);
    window.addEventListener('pointerup', onSelectionEnd);
    window.addEventListener('pointercancel', onSelectionEnd);

    canvasEl.addEventListener('pointerdown', onCanvasPointerDown);
    canvasEl.addEventListener('pointermove', onCanvasPointerMove);
    canvasEl.addEventListener('pointerup', finishStroke);
    canvasEl.addEventListener('pointercancel', finishStroke);
    canvasEl.addEventListener('pointerleave', hideEraserRing);
    canvasEl.addEventListener('lostpointercapture', (event) => {
      if (drawing && event.pointerId === strokePointerId) finishStroke(null);
    });

    toolbarEl.addEventListener('click', onToolbarClick);
    stylePanelEl.addEventListener('click', onStylePanelClick);
    window.addEventListener('pointerdown', (event) => {
      if (!stylePanelOpen) return;
      if (event.target.closest('#stylePanel, #styleBtn')) return;
      closeStylePanel();
    }, true);
    sizeRangeEl.addEventListener('input', () => setSize(sizeRangeEl.value));

    framePrevBtn.addEventListener('click', () => cycleFrame(-1));
    frameNextBtn.addEventListener('click', () => cycleFrame(1));
    colorCopyBtn.addEventListener('click', copyPickedColor);
    colorFormatBtn.addEventListener('click', cycleColorFormat);
    snapToggleBtn.addEventListener('click', toggleSnap);
    loupeToggleBtn.addEventListener('click', toggleLoupe);
    refineDoneBtn.addEventListener('click', finishRefine);
    formatBtn.addEventListener('click', () => {
      if (formatMenuOpen) closeFormatMenu();
      else openFormatMenu();
    });
    formatBtn.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        openFormatMenu();
      }
    });
    formatMenuEl.addEventListener('click', (event) => {
      const option = event.target.closest('[data-format]');
      if (option) setSaveFormat(option.dataset.format);
    });
    formatMenuEl.addEventListener('keydown', onFormatMenuKeyDown);
    window.addEventListener('pointerdown', (event) => {
      if (!formatMenuOpen) return;
      if (event.target.closest('.format-control')) return;
      closeFormatMenu();
    }, true);
    overlayEl.addEventListener('pointerdown', onRefinePointerDown);
    window.addEventListener('pointermove', onRefinePointerMove);
    window.addEventListener('pointerup', onRefinePointerEnd);
    window.addEventListener('pointercancel', onRefinePointerEnd);
    syncSnapUi();
    syncLoupeUi();
    syncFormatUi();

    customColorEl.addEventListener('input', onCustomColorInput);
    customColorEl.addEventListener('change', onCustomColorInput);
    customColorHexEl.addEventListener('input', onCustomColorHexInput);
    customColorHexEl.addEventListener('change', onCustomColorHexCommit);
    customColorHexEl.addEventListener('blur', onCustomColorHexCommit);
    customColorHexEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        onCustomColorHexCommit();
        customColorHexEl.blur();
      }
    });
    presetSaveBtn.addEventListener('click', (event) => {
      event.preventDefault();
      savePresetFromCurrent();
    });
    presetNameEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        savePresetFromCurrent();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        presetNameEl.value = '';
        presetNameEl.blur();
      }
    });

    textInputEl.addEventListener('keydown', onTextKeyDown);
    textInputEl.addEventListener('blur', () => finishText(true));

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onWindowBlur);
  }
})();
