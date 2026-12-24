/* Pure pin geometry helpers shared by the main process, tests and renderer. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PinloomGeometry = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MIN_PIN_WIDTH = 120;
  const MIN_PIN_HEIGHT = 48;
  const MAX_PIN_WIDTH = 6000;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function boundsFromPoints(x1, y1, x2, y2) {
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1)
    };
  }

  function minWidthForAspect(aspect, minWidth, minHeight) {
    return Math.max(minWidth, Math.ceil(minHeight * aspect));
  }

  function maxWidthForAspect(aspect, maxWidth, maxHeight) {
    if (!isFiniteNumber(maxHeight) || maxHeight <= 0) return maxWidth;
    return Math.max(1, Math.min(maxWidth, Math.floor(maxHeight * aspect)));
  }

  /**
   * Place a new pin. `desired` may be the captured region in screen
   * coordinates. If it is missing or outside the work area, center the pin
   * on the work area with a small cascade offset.
   */
  function placePin({ desired, workArea, aspect, minWidth = MIN_PIN_WIDTH, minHeight = MIN_PIN_HEIGHT, maxWidth = MAX_PIN_WIDTH, cascadeIndex = 0 }) {
    const safeAspect = isFiniteNumber(aspect) && aspect > 0 ? aspect : 1;
    const area = {
      x: Math.round(workArea.x),
      y: Math.round(workArea.y),
      width: Math.max(1, Math.round(workArea.width)),
      height: Math.max(1, Math.round(workArea.height))
    };
    const fitWidth = Math.max(1, Math.min(area.width - 16, Math.floor((area.height - 16) * safeAspect)));
    const minimum = Math.min(minWidthForAspect(safeAspect, minWidth, minHeight), fitWidth);
    const areaMax = Math.min(maxWidth, fitWidth);
    const upper = Math.max(minimum, areaMax);

    let width;
    let useDesired = false;
    if (desired && isFiniteNumber(desired.x) && isFiniteNumber(desired.y) && isFiniteNumber(desired.width) && isFiniteNumber(desired.height) && desired.width > 0 && desired.height > 0) {
      const centerX = desired.x + desired.width / 2;
      const centerY = desired.y + desired.height / 2;
      useDesired = centerX >= area.x && centerX <= area.x + area.width && centerY >= area.y && centerY <= area.y + area.height;
      width = desired.width;
    }
    if (!useDesired) {
      const cascade = (Math.max(0, Math.round(cascadeIndex)) % 8) * 24;
      width = Math.min(area.width * 0.55, 720) - cascade;
    }

    width = clamp(Math.round(width), minimum, upper);
    let height = Math.max(1, Math.round(width / safeAspect));
    // If the minimum width makes the pin too tall for this work area, allow it
    // to be taller than the area only when no smaller valid size exists.
    if (height > area.height - 16 || width > area.width - 16) {
      width = clamp(fitWidth, 1, Math.max(1, areaMax));
      height = Math.max(1, Math.round(width / safeAspect));
    }

    let x;
    let y;
    if (useDesired) {
      x = Math.round(desired.x);
      y = Math.round(desired.y);
    } else {
      const cascade = (Math.max(0, Math.round(cascadeIndex)) % 8) * 24;
      x = Math.round(area.x + (area.width - width) / 2 + cascade);
      y = Math.round(area.y + (area.height - height) / 2 + cascade);
    }
    x = clamp(x, area.x + 8, Math.max(area.x + 8, area.x + area.width - width - 8));
    y = clamp(y, area.y + 8, Math.max(area.y + 8, area.y + area.height - height - 8));

    return { x, y, width, height };
  }

  /**
   * Resize from a corner while keeping the image aspect ratio. The opposite
   * corner stays fixed. Deltas are measured from the pointer position at the
   * start of the drag, so repeated calls do not accumulate rounding errors.
   */
  function resizePinBounds({ bounds, direction, startCursor, cursor, aspect, minWidth = MIN_PIN_WIDTH, minHeight = MIN_PIN_HEIGHT, maxWidth = MAX_PIN_WIDTH }) {
    const safeAspect = isFiniteNumber(aspect) && aspect > 0 ? aspect : 1;
    const start = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(1, Math.round(bounds.width)),
      height: Math.max(1, Math.round(bounds.height))
    };
    const dx = cursor.x - startCursor.x;
    const dy = cursor.y - startCursor.y;
    const minimum = minWidthForAspect(safeAspect, minWidth, minHeight);
    const vertical = ['nw', 'ne', 'sw', 'se'].includes(direction);
    if (!vertical) return { x: start.x, y: start.y, width: start.width, height: start.height };

    const west = direction === 'nw' || direction === 'sw';
    const north = direction === 'nw' || direction === 'ne';

    // Width implied by horizontal and vertical pointer movement.
    const widthFromX = start.width + (west ? -dx : dx);
    const widthFromY = (start.height + (north ? -dy : dy)) * safeAspect;
    const horizontalDominant = Math.abs(dx) >= Math.abs(dy) * safeAspect;
    let width = horizontalDominant ? widthFromX : widthFromY;
    width = clamp(Math.round(width), minimum, Math.max(minimum, maxWidth));
    const height = Math.max(1, Math.round(width / safeAspect));

    const anchorRight = start.x + start.width;
    const anchorBottom = start.y + start.height;
    return {
      x: west ? anchorRight - width : start.x,
      y: north ? anchorBottom - height : start.y,
      width,
      height
    };
  }

  /**
   * Zoom with the mouse wheel while keeping the image point under the cursor
   * in the same place on screen.
   */
  function zoomPinBounds({ bounds, cursor, deltaY, aspect, minWidth = MIN_PIN_WIDTH, minHeight = MIN_PIN_HEIGHT, maxWidth = MAX_PIN_WIDTH }) {
    const safeAspect = isFiniteNumber(aspect) && aspect > 0 ? aspect : 1;
    const start = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(1, Math.round(bounds.width)),
      height: Math.max(1, Math.round(bounds.height))
    };
    const minimum = minWidthForAspect(safeAspect, minWidth, minHeight);
    const rawFactor = Math.exp(-Number(deltaY || 0) * 0.0015);
    const factor = clamp(Number.isFinite(rawFactor) ? rawFactor : 1, 0.8, 1.25);
    const width = clamp(Math.round(start.width * factor), minimum, Math.max(minimum, maxWidth));
    if (width === start.width) {
      return { x: start.x, y: start.y, width: start.width, height: start.height };
    }
    const height = Math.max(1, Math.round(width / safeAspect));
    const anchorX = clamp((cursor.x - start.x) / start.width, 0, 1);
    const anchorY = clamp((cursor.y - start.y) / start.height, 0, 1);
    return {
      x: Math.round(cursor.x - anchorX * width),
      y: Math.round(cursor.y - anchorY * height),
      width,
      height
    };
  }

  function normalizeRotation(rotation) {
    const numeric = Number(rotation);
    if (!Number.isFinite(numeric)) return 0;
    return ((Math.round(numeric / 90) * 90) % 360 + 360) % 360;
  }

  function nextRotation(rotation, step = 1) {
    return normalizeRotation(normalizeRotation(rotation) + (Number(step) || 0) * 90);
  }

  /** Content aspect after rotating the pin window by 90, 180 or 270 degrees. */
  function rotatedAspect(aspect, rotation) {
    const safeAspect = isFiniteNumber(aspect) && aspect > 0 ? aspect : 1;
    const normalized = normalizeRotation(rotation);
    return normalized === 90 || normalized === 270 ? 1 / safeAspect : safeAspect;
  }

  /**
   * Rotate a pin by a quarter turn: swap width and height for 90/270 and
   * keep the centre point fixed. Optional workArea keeps the new bounds on
   * the display with an 8 px margin.
   */
  function rotatePinBounds({ bounds, rotation, workArea = null, margin = 8 }) {
    const start = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(1, Math.round(bounds.width)),
      height: Math.max(1, Math.round(bounds.height))
    };
    const normalized = normalizeRotation(rotation);
    const quarterTurn = normalized === 90 || normalized === 270;
    const width = quarterTurn ? start.height : start.width;
    const height = quarterTurn ? start.width : start.height;
    const centerX = start.x + start.width / 2;
    const centerY = start.y + start.height / 2;
    let x = Math.round(centerX - width / 2);
    let y = Math.round(centerY - height / 2);
    if (workArea && isFiniteNumber(workArea.x) && isFiniteNumber(workArea.y) && isFiniteNumber(workArea.width) && isFiniteNumber(workArea.height)) {
      const areaX = Math.round(workArea.x);
      const areaY = Math.round(workArea.y);
      const areaWidth = Math.max(1, Math.round(workArea.width));
      const areaHeight = Math.max(1, Math.round(workArea.height));
      const safeMargin = Math.max(0, Number(margin) || 0);
      x = clamp(x, areaX + safeMargin, Math.max(areaX + safeMargin, areaX + areaWidth - width - safeMargin));
      y = clamp(y, areaY + safeMargin, Math.max(areaY + safeMargin, areaY + areaHeight - height - safeMargin));
    }
    return { x, y, width, height };
  }

  /** Toggle a horizontal or vertical flip flag. */
  function flipAxis(flips, axis) {
    const current = flips && typeof flips === 'object' ? flips : {};
    const flipH = Boolean(current.flipH);
    const flipV = Boolean(current.flipV);
    if (axis === 'h') return { flipH: !flipH, flipV };
    if (axis === 'v') return { flipH, flipV: !flipV };
    return { flipH, flipV };
  }

  function translateBounds(bounds, dx, dy) {
    return {
      x: Math.round(bounds.x + (Number(dx) || 0)),
      y: Math.round(bounds.y + (Number(dy) || 0)),
      width: Math.max(1, Math.round(bounds.width)),
      height: Math.max(1, Math.round(bounds.height))
    };
  }

  return {
    MIN_PIN_WIDTH,
    MIN_PIN_HEIGHT,
    MAX_PIN_WIDTH,
    clamp,
    boundsFromPoints,
    minWidthForAspect,
    maxWidthForAspect,
    placePin,
    resizePinBounds,
    zoomPinBounds,
    normalizeRotation,
    nextRotation,
    rotatedAspect,
    rotatePinBounds,
    flipAxis,
    translateBounds
  };
});
