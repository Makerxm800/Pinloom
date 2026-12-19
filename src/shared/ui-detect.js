/* Pinloom UI region detector.
 *
 * This is a visual detector: it finds flat rectangular regions that are
 * separated from their neighbours by colour edges. On a UI screenshot those
 * regions usually match windows, panes, buttons, fields and cards. It needs no
 * OS accessibility permission and works the same on every platform.
 */
(function initPinloomUIDetect(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PinloomUIDetect = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPinloomUIDetect() {
  'use strict';

  const DEFAULTS = Object.freeze({
    threshold: 8,
    minWidth: 10,
    minHeight: 8,
    minArea: 120,
    minFill: 0.35,
    maxAreaRatio: 0.9,
    minAspect: 0.06,
    maxAspect: 18,
    maxBoxes: 80,
    mergeOverlap: 0.93
  });

  function numberOption(value, fallback) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
  }

  function boxArea(box) {
    return Math.max(0, box.width) * Math.max(0, box.height);
  }

  function intersectionArea(a, b) {
    const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return width > 0 && height > 0 ? width * height : 0;
  }

  function overlapRatio(a, b) {
    const areaA = boxArea(a);
    const areaB = boxArea(b);
    if (!areaA || !areaB) return 0;
    // Intersection over union. Nested boxes (a button inside a pane) stay
    // separate; only boxes that cover almost the same pixels are duplicates.
    const intersection = intersectionArea(a, b);
    return intersection / (areaA + areaB - intersection);
  }

  /**
   * Find rectangular UI regions in an RGBA pixel buffer.
   * Boxes are returned in the same pixel space as the input, sorted from the
   * smallest inner control to the largest outer pane.
   */
  function detectBoxes(rgba, width, height, options) {
    if (!rgba || !width || !height || width < 4 || height < 4) return [];
    if (rgba.length < width * height * 4) return [];
    const opts = Object.assign({}, DEFAULTS, options || {});
    const threshold = numberOption(opts.threshold, DEFAULTS.threshold);
    const minWidth = numberOption(opts.minWidth, DEFAULTS.minWidth);
    const minHeight = numberOption(opts.minHeight, DEFAULTS.minHeight);
    const minArea = numberOption(opts.minArea, DEFAULTS.minArea);
    const minFill = numberOption(opts.minFill, DEFAULTS.minFill);
    const maxAreaRatio = numberOption(opts.maxAreaRatio, DEFAULTS.maxAreaRatio);
    const minAspect = numberOption(opts.minAspect, DEFAULTS.minAspect);
    const maxAspect = numberOption(opts.maxAspect, DEFAULTS.maxAspect);
    const maxBoxes = Math.max(1, Math.floor(numberOption(opts.maxBoxes, DEFAULTS.maxBoxes)));
    const mergeOverlap = numberOption(opts.mergeOverlap, DEFAULTS.mergeOverlap);

    const total = width * height;
    const edgeRight = new Uint8Array(total);
    const edgeDown = new Uint8Array(total);

    // Colour difference to the right neighbour.
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width - 1; x += 1) {
        const i = (row + x) * 4;
        const j = i + 4;
        const dr = Math.abs(rgba[i] - rgba[j]);
        const dg = Math.abs(rgba[i + 1] - rgba[j + 1]);
        const db = Math.abs(rgba[i + 2] - rgba[j + 2]);
        if (dr > threshold || dg > threshold || db > threshold) edgeRight[row + x] = 1;
      }
    }
    // Colour difference to the lower neighbour.
    for (let y = 0; y < height - 1; y += 1) {
      const row = y * width;
      const nextRow = row + width;
      for (let x = 0; x < width; x += 1) {
        const i = (row + x) * 4;
        const j = (nextRow + x) * 4;
        const dr = Math.abs(rgba[i] - rgba[j]);
        const dg = Math.abs(rgba[i + 1] - rgba[j + 1]);
        const db = Math.abs(rgba[i + 2] - rgba[j + 2]);
        if (dr > threshold || dg > threshold || db > threshold) edgeDown[row + x] = 1;
      }
    }

    // A pixel is on an edge when it touches a colour boundary in any direction.
    const blocked = new Uint8Array(total);
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const index = row + x;
        const b = edgeRight[index]
          || (x > 0 && edgeRight[index - 1])
          || edgeDown[index]
          || (y > 0 && edgeDown[index - width]);
        blocked[index] = b ? 1 : 0;
      }
    }

    // Connected flat components. A component's bounding box is the region
    // interior; child controls and text become holes, not separate boxes.
    const visited = new Uint8Array(total);
    const stack = new Int32Array(total);
    const candidates = [];
    const maxBoxArea = maxAreaRatio * total;

    for (let start = 0; start < total; start += 1) {
      if (blocked[start] || visited[start]) continue;
      let top = 0;
      stack[top++] = start;
      visited[start] = 1;
      let pixels = 0;
      let minX = width;
      let minY = height;
      let maxX = 0;
      let maxY = 0;

      while (top > 0) {
        const index = stack[--top];
        const x = index % width;
        const y = (index - x) / width;
        pixels += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;

        if (x > 0 && !blocked[index - 1] && !visited[index - 1]) {
          visited[index - 1] = 1;
          stack[top++] = index - 1;
        }
        if (x < width - 1 && !blocked[index + 1] && !visited[index + 1]) {
          visited[index + 1] = 1;
          stack[top++] = index + 1;
        }
        if (y > 0 && !blocked[index - width] && !visited[index - width]) {
          visited[index - width] = 1;
          stack[top++] = index - width;
        }
        if (y < height - 1 && !blocked[index + width] && !visited[index + width]) {
          visited[index + width] = 1;
          stack[top++] = index + width;
        }
      }

      // Grow by one pixel: flat pixels stop just inside the visible border.
      const x0 = Math.max(0, minX - 1);
      const y0 = Math.max(0, minY - 1);
      const x1 = Math.min(width - 1, maxX + 1);
      const y1 = Math.min(height - 1, maxY + 1);
      const boxWidth = x1 - x0 + 1;
      const boxHeight = y1 - y0 + 1;
      const area = boxWidth * boxHeight;

      if (boxWidth < minWidth || boxHeight < minHeight) continue;
      if (area < minArea || area > maxBoxArea) continue;
      if (pixels / area < minFill) continue;
      const aspect = boxWidth / boxHeight;
      if (aspect < minAspect || aspect > maxAspect) continue;

      candidates.push({
        x: x0,
        y: y0,
        width: boxWidth,
        height: boxHeight,
        area,
        pixels,
        fill: pixels / area
      });
    }

    // Remove nearly identical boxes, keeping the one with more flat pixels.
    candidates.sort((a, b) => b.pixels - a.pixels || b.area - a.area);
    const kept = [];
    for (const candidate of candidates) {
      let duplicate = false;
      for (const existing of kept) {
        if (overlapRatio(candidate, existing) >= mergeOverlap) {
          duplicate = true;
          break;
        }
      }
      if (!duplicate) kept.push(candidate);
    }

    // Re-join aligned neighbours. A window frame is often split into a title
    // bar region and a content region; their union is a useful snap target.
    const unions = [];
    for (let i = 0; i < kept.length; i += 1) {
      for (let j = i + 1; j < kept.length; j += 1) {
        const a = kept[i];
        const b = kept[j];
        const alignedColumns = Math.abs(a.x - b.x) <= 1 && Math.abs(a.width - b.width) <= 2;
        const alignedRows = Math.abs(a.y - b.y) <= 1 && Math.abs(a.height - b.height) <= 2;
        let union = null;
        if (alignedColumns) {
          const upper = a.y <= b.y ? a : b;
          const lower = upper === a ? b : a;
          const gap = lower.y - (upper.y + upper.height);
          if (gap >= -1 && gap <= 2) {
            const x = Math.min(a.x, b.x);
            union = {
              x,
              y: upper.y,
              width: Math.max(a.x + a.width, b.x + b.width) - x,
              height: lower.y + lower.height - upper.y
            };
          }
        } else if (alignedRows) {
          const left = a.x <= b.x ? a : b;
          const right = left === a ? b : a;
          const gap = right.x - (left.x + left.width);
          if (gap >= -1 && gap <= 2) {
            const y = Math.min(a.y, b.y);
            union = {
              x: left.x,
              y,
              width: right.x + right.width - left.x,
              height: Math.max(a.y + a.height, b.y + b.height) - y
            };
          }
        }
        if (!union) continue;
        const unionArea = union.width * union.height;
        if (union.width < minWidth || union.height < minHeight) continue;
        if (unionArea < minArea || unionArea > maxBoxArea) continue;
        const aspect = union.width / union.height;
        if (aspect < minAspect || aspect > maxAspect) continue;
        union.area = unionArea;
        union.pixels = 0;
        union.fill = 1;
        union.merged = true;
        unions.push(union);
      }
    }
    for (const union of unions) {
      const duplicate = kept.some((box) => overlapRatio(box, union) >= mergeOverlap);
      if (!duplicate) kept.push(union);
    }

    // Smallest controls first, so pickSmallestBoxAt finds the most specific one.
    kept.sort((a, b) => a.area - b.area || a.y - b.y || a.x - b.x);
    return kept.slice(0, maxBoxes);
  }

  /** Return the smallest box that contains a point, or null. */
  function pickSmallestBoxAt(boxes, x, y) {
    if (!Array.isArray(boxes)) return null;
    let best = null;
    let bestArea = Infinity;
    for (const box of boxes) {
      if (x < box.x || y < box.y || x > box.x + box.width || y > box.y + box.height) continue;
      const area = boxArea(box);
      if (area < bestArea) {
        best = box;
        bestArea = area;
      }
    }
    return best;
  }

  /**
   * If all four edges of a selection are within tolerance of a UI box, return
   * that box. Otherwise return null.
   */
  function snapSelectionToBoxes(selection, boxes, tolerance) {
    if (!selection || !Array.isArray(boxes) || !boxes.length) return null;
    const limit = numberOption(tolerance, 8);
    if (limit < 0) return null;
    const left = selection.x;
    const top = selection.y;
    const right = selection.x + selection.width;
    const bottom = selection.y + selection.height;
    let best = null;
    let bestDelta = Infinity;
    for (const box of boxes) {
      const dLeft = Math.abs(left - box.x);
      const dTop = Math.abs(top - box.y);
      const dRight = Math.abs(right - (box.x + box.width));
      const dBottom = Math.abs(bottom - (box.y + box.height));
      if (dLeft > limit || dTop > limit || dRight > limit || dBottom > limit) continue;
      const total = dLeft + dTop + dRight + dBottom;
      if (total < bestDelta) {
        best = box;
        bestDelta = total;
      }
    }
    if (!best) return null;
    return {
      x: best.x,
      y: best.y,
      width: best.width,
      height: best.height,
      box: best
    };
  }

  /** Scale boxes by independent x and y factors. */
  function scaleBoxes(boxes, scaleX, scaleY) {
    if (!Array.isArray(boxes)) return [];
    const sx = Number(scaleX);
    const sy = Number(scaleY);
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return [];
    return boxes.map((box) => ({
      x: box.x * sx,
      y: box.y * sy,
      width: box.width * sx,
      height: box.height * sy,
      area: box.width * sx * box.height * sy
    }));
  }

  return {
    DEFAULTS,
    detectBoxes,
    pickSmallestBoxAt,
    snapSelectionToBoxes,
    scaleBoxes,
    boxArea,
    intersectionArea,
    overlapRatio
  };
});
