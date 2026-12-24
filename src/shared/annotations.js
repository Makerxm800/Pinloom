/* Pinloom annotation helpers: tools, styles, callout numbering, bounds and
 * eraser hit-testing. Shared by the capture overlay and unit tests. */
(function initPinloomAnnotations(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PinloomAnnotations = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPinloomAnnotations() {
  'use strict';

  const TOOL_SHORTCUTS = Object.freeze({
    r: 'rect',
    o: 'ellipse',
    l: 'line',
    a: 'arrow',
    p: 'pen',
    t: 'text',
    n: 'callout',
    h: 'highlighter',
    m: 'mosaic',
    b: 'blur',
    e: 'eraser'
  });
  const TOOLS = Object.freeze(Object.values(TOOL_SHORTCUTS));
  const LINE_STYLES = Object.freeze(['solid', 'dashed', 'dotted']);
  const FILL_STYLES = Object.freeze(['none', 'soft', 'solid']);
  const DEFAULT_STYLE = Object.freeze({ line: 'solid', fill: 'none', shadow: false });

  function normalizeStyle(style) {
    const source = style && typeof style === 'object' ? style : {};
    return {
      line: LINE_STYLES.includes(source.line) ? source.line : DEFAULT_STYLE.line,
      fill: FILL_STYLES.includes(source.fill) ? source.fill : DEFAULT_STYLE.fill,
      shadow: Boolean(source.shadow)
    };
  }

  function cycleLineStyle(current) {
    const value = normalizeStyle({ line: current }).line;
    return LINE_STYLES[(LINE_STYLES.indexOf(value) + 1) % LINE_STYLES.length];
  }

  function cycleFillStyle(current) {
    const value = normalizeStyle({ fill: current }).fill;
    return FILL_STYLES[(FILL_STYLES.indexOf(value) + 1) % FILL_STYLES.length];
  }

  /** Canvas setLineDash pattern for a line style. Dotted uses round caps. */
  function dashPattern(lineStyle, lineWidth, scale = 1) {
    const width = Math.max(1, Number(lineWidth) || 1);
    const unit = Math.max(0.01, Number(scale) || 1);
    const style = normalizeStyle({ line: lineStyle }).line;
    if (style === 'dashed') {
      return [Math.max(5 * unit, width * 2.6), Math.max(4 * unit, width * 1.9)];
    }
    if (style === 'dotted') {
      return [Math.max(0.01, width * 0.05), Math.max(3 * unit, width * 2.1)];
    }
    return [];
  }

  function fillAlpha(fillStyle) {
    const fill = normalizeStyle({ fill: fillStyle }).fill;
    if (fill === 'soft') return 0.26;
    if (fill === 'solid') return 1;
    return 0;
  }

  /** Next number for a numbered callout: one more than the highest in use. */
  function nextCalloutNumber(annotations) {
    let highest = 0;
    for (const annotation of Array.isArray(annotations) ? annotations : []) {
      if (!annotation || annotation.type !== 'callout') continue;
      const value = Number(annotation.number);
      if (Number.isFinite(value) && value > highest) highest = Math.floor(value);
    }
    return highest + 1;
  }

  function calloutRadius(size, scale = 1) {
    const value = Math.max(1, Number(size) || 1);
    const unit = Math.max(0.01, Number(scale) || 1);
    return Math.max(10 * unit, (11 + value * 1.4) * unit);
  }

  /** Leader line of a callout: from the circle centre to the drag end, or null. */
  function calloutLeader(annotation) {
    if (!annotation || annotation.type !== 'callout' || !annotation.leader) return null;
    const x1 = Number(annotation.x);
    const y1 = Number(annotation.y);
    const x2 = Number(annotation.leader.x);
    const y2 = Number(annotation.leader.y);
    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    if (Math.hypot(x2 - x1, y2 - y1) < 1) return null;
    return { x1, y1, x2, y2 };
  }

  function calloutLabelFont(size, scale = 1) {
    const value = Math.max(1, Number(size) || 1);
    const unit = Math.max(0.01, Number(scale) || 1);
    return Math.max(8, (13 + value * 3) * unit);
  }

  /**
   * Text label layout for a callout with a leader line. The label sits just past
   * the leader end, away from the circle, and aligns outwards.
   */
  function calloutLabelLayout(annotation, scale = 1) {
    if (!annotation || annotation.type !== 'callout') return null;
    const text = String(annotation.label || '').replace(/\s+/g, ' ').trim();
    const leader = calloutLeader(annotation);
    if (!text || !leader) return null;
    const unit = Math.max(0.01, Number(scale) || 1);
    const fontPx = calloutLabelFont(annotation.size, unit);
    const dx = leader.x2 - leader.x1;
    const dy = leader.y2 - leader.y1;
    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;
    const gap = Math.max(4 * unit, fontPx * 0.42);
    const align = ux > 0.35 ? 'left' : ux < -0.35 ? 'right' : 'center';
    const baseline = uy > 0.6 ? 'top' : uy < -0.6 ? 'bottom' : 'middle';
    const width = Math.max(fontPx * 0.6, text.length * fontPx * 0.58);
    const height = fontPx * 1.25;
    const anchorX = leader.x2 + ux * gap;
    const anchorY = leader.y2 + uy * gap;
    const left = align === 'left' ? anchorX : align === 'right' ? anchorX - width : anchorX - width / 2;
    const top = baseline === 'top' ? anchorY : baseline === 'bottom' ? anchorY - height : anchorY - height / 2;
    return { text, x: anchorX, y: anchorY, align, baseline, fontPx, box: { x: left, y: top, width, height } };
  }

  /**
   * Renumber callouts in reading order (top-to-bottom rows, then left-to-right)
   * starting at 1. Returns a new list; non-callouts are kept as they are.
   */
  function renumberCallouts(annotations, scale = 1) {
    const list = Array.isArray(annotations) ? annotations : [];
    const unit = Math.max(0.01, Number(scale) || 1);
    const rowTolerance = 12 * unit;
    const entries = [];
    list.forEach((annotation, index) => {
      if (annotation && annotation.type === 'callout') {
        entries.push({ annotation, index, x: Number(annotation.x) || 0, y: Number(annotation.y) || 0 });
      }
    });
    entries.sort((a, b) => a.y - b.y || a.x - b.x || a.index - b.index);
    const rows = [];
    for (const entry of entries) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && entry.y - lastRow.y <= rowTolerance) lastRow.items.push(entry);
      else rows.push({ y: entry.y, items: [entry] });
    }
    const numbers = new Map();
    let next = 1;
    for (const row of rows) {
      row.items.sort((a, b) => a.x - b.x || a.index - b.index);
      for (const item of row.items) numbers.set(item.index, next++);
    }
    let changed = false;
    const result = list.map((annotation, index) => {
      if (!annotation || annotation.type !== 'callout' || !numbers.has(index)) return annotation;
      const wanted = numbers.get(index);
      if (annotation.number === wanted) return annotation;
      changed = true;
      return { ...annotation, number: wanted };
    });
    return { annotations: result, changed };
  }

  const PRESET_LIMIT = 12;
  const PRESET_NAME_MAX = 24;

  function normalizeHexColor(value) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
  }

  /** Clean one saved style preset, or return null when it cannot be used. */
  function normalizePreset(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = String(raw.name == null ? '' : raw.name).replace(/\s+/g, ' ').trim().slice(0, PRESET_NAME_MAX);
    const color = normalizeHexColor(raw.color);
    if (!name || !color) return null;
    const numericSize = Number(raw.size);
    const size = Number.isFinite(numericSize) ? Math.min(10, Math.max(1, Math.round(numericSize))) : 3;
    const style = normalizeStyle(raw);
    return { name, color, size, line: style.line, fill: style.fill, shadow: style.shadow };
  }

  /** Clean a stored preset list (JSON text or array); corrupt data becomes []. */
  function normalizePresets(raw) {
    let source = raw;
    if (typeof raw === 'string') {
      if (!raw.trim()) return [];
      try {
        source = JSON.parse(raw);
      } catch {
        return [];
      }
    }
    if (!Array.isArray(source)) return [];
    const result = [];
    for (const item of source) {
      const preset = normalizePreset(item);
      if (!preset) continue;
      const existing = result.findIndex((entry) => entry.name.toLowerCase() === preset.name.toLowerCase());
      if (existing >= 0) result.splice(existing, 1, preset);
      else result.push(preset);
    }
    return result.slice(0, PRESET_LIMIT);
  }

  /** Add a preset (same name replaces the old one) and keep the newest first. */
  function addPreset(list, rawPreset) {
    const preset = normalizePreset(rawPreset);
    const current = normalizePresets(list);
    if (!preset) return current;
    const others = current.filter((entry) => entry.name.toLowerCase() !== preset.name.toLowerCase());
    return [preset, ...others].slice(0, PRESET_LIMIT);
  }

  function removePreset(list, name) {
    const wanted = String(name || '').toLowerCase();
    return normalizePresets(list).filter((entry) => entry.name.toLowerCase() !== wanted);
  }

  function distanceToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq === 0) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / lengthSq;
    t = Math.min(1, Math.max(0, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function pointInEllipse(px, py, cx, cy, rx, ry) {
    if (rx <= 0 || ry <= 0) return false;
    const dx = (px - cx) / rx;
    const dy = (py - cy) / ry;
    return dx * dx + dy * dy <= 1;
  }

  function annotationBounds(annotation, scale = 1) {
    if (!annotation) return null;
    const unit = Math.max(0.01, Number(scale) || 1);
    const size = Number(annotation.size) || 1;
    const lineWidth = Math.max(1, size * unit);
    const type = annotation.type;

    if (type === 'rect' || type === 'ellipse' || type === 'mosaic' || type === 'blur') {
      const x = Math.min(annotation.x1, annotation.x2);
      const y = Math.min(annotation.y1, annotation.y2);
      const width = Math.abs(annotation.x2 - annotation.x1);
      const height = Math.abs(annotation.y2 - annotation.y1);
      const pad = type === 'rect' || type === 'ellipse' ? lineWidth / 2 : 0;
      return { x: x - pad, y: y - pad, width: width + pad * 2, height: height + pad * 2 };
    }
    if (type === 'line' || type === 'arrow') {
      const pad = Math.max(lineWidth / 2, 4 * unit);
      const x = Math.min(annotation.x1, annotation.x2);
      const y = Math.min(annotation.y1, annotation.y2);
      return {
        x: x - pad,
        y: y - pad,
        width: Math.abs(annotation.x2 - annotation.x1) + pad * 2,
        height: Math.abs(annotation.y2 - annotation.y1) + pad * 2
      };
    }
    if (type === 'pen' || type === 'highlighter') {
      const points = Array.isArray(annotation.points) ? annotation.points : [];
      if (!points.length) return null;
      const pad = type === 'highlighter'
        ? Math.max(2, (size * 4 + 8) * unit) / 2
        : lineWidth / 2;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const point of points) {
        if (!point) continue;
        minX = Math.min(minX, point.x);
        minY = Math.min(minY, point.y);
        maxX = Math.max(maxX, point.x);
        maxY = Math.max(maxY, point.y);
      }
      if (!Number.isFinite(minX)) return null;
      return { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
    }
    if (type === 'text') {
      const fontPx = Math.max(8, (13 + size * 3) * unit);
      const text = String(annotation.text || '');
      return {
        x: annotation.x,
        y: annotation.y,
        width: Math.max(fontPx * 0.6, text.length * fontPx * 0.58),
        height: fontPx * 1.25
      };
    }
    if (type === 'callout') {
      const radius = calloutRadius(size, unit);
      const leader = calloutLeader(annotation);
      const layout = calloutLabelLayout(annotation, unit);
      if (!leader && !(layout && layout.box)) {
        return { x: annotation.x - radius, y: annotation.y - radius, width: radius * 2, height: radius * 2 };
      }
      let minX = annotation.x - radius;
      let minY = annotation.y - radius;
      let maxX = annotation.x + radius;
      let maxY = annotation.y + radius;
      if (leader) {
        const pad = Math.max(lineWidth / 2, 4 * unit);
        minX = Math.min(minX, leader.x2 - pad);
        minY = Math.min(minY, leader.y2 - pad);
        maxX = Math.max(maxX, leader.x2 + pad);
        maxY = Math.max(maxY, leader.y2 + pad);
      }
      if (layout && layout.box) {
        minX = Math.min(minX, layout.box.x);
        minY = Math.min(minY, layout.box.y);
        maxX = Math.max(maxX, layout.box.x + layout.box.width);
        maxY = Math.max(maxY, layout.box.y + layout.box.height);
      }
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }
    return null;
  }

  /** True when a point (with optional tolerance in canvas pixels) touches an annotation. */
  function hitTestAnnotation(annotation, point, tolerance = 0, scale = 1) {
    if (!annotation || !point) return false;
    const px = Number(point.x);
    const py = Number(point.y);
    if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
    const unit = Math.max(0.01, Number(scale) || 1);
    const tol = Math.max(0, Number(tolerance) || 0);
    const size = Number(annotation.size) || 1;
    const lineWidth = Math.max(1, size * unit);
    const style = normalizeStyle(annotation.style);
    const type = annotation.type;

    if (type === 'rect') {
      const x = Math.min(annotation.x1, annotation.x2);
      const y = Math.min(annotation.y1, annotation.y2);
      const width = Math.abs(annotation.x2 - annotation.x1);
      const height = Math.abs(annotation.y2 - annotation.y1);
      const pad = lineWidth / 2 + tol;
      if (px < x - pad || px > x + width + pad || py < y - pad || py > y + height + pad) return false;
      if (style.fill !== 'none') return true;
      return Math.abs(px - x) <= pad || Math.abs(px - (x + width)) <= pad
        || Math.abs(py - y) <= pad || Math.abs(py - (y + height)) <= pad;
    }
    if (type === 'ellipse') {
      const cx = (annotation.x1 + annotation.x2) / 2;
      const cy = (annotation.y1 + annotation.y2) / 2;
      const rx = Math.abs(annotation.x2 - annotation.x1) / 2;
      const ry = Math.abs(annotation.y2 - annotation.y1) / 2;
      if (rx <= 0 || ry <= 0) return false;
      if (style.fill !== 'none') return pointInEllipse(px, py, cx, cy, rx + tol, ry + tol);
      const dx = (px - cx) / rx;
      const dy = (py - cy) / ry;
      const normalized = Math.sqrt(dx * dx + dy * dy);
      const edgeDistance = Math.abs(normalized - 1) * Math.hypot((px - cx) / normalized, (py - cy) / normalized);
      return edgeDistance <= lineWidth / 2 + tol;
    }
    if (type === 'line' || type === 'arrow') {
      const pad = Math.max(lineWidth / 2, 4 * unit) + tol;
      return distanceToSegment(px, py, annotation.x1, annotation.y1, annotation.x2, annotation.y2) <= pad;
    }
    if (type === 'pen' || type === 'highlighter') {
      const points = Array.isArray(annotation.points) ? annotation.points : [];
      if (!points.length) return false;
      const pad = (type === 'highlighter' ? Math.max(2, (size * 4 + 8) * unit) / 2 : lineWidth / 2) + tol;
      if (points.length === 1) return Math.hypot(px - points[0].x, py - points[0].y) <= pad;
      for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1];
        const b = points[index];
        if (distanceToSegment(px, py, a.x, a.y, b.x, b.y) <= pad) return true;
      }
      return false;
    }
    if (type === 'text' || type === 'mosaic' || type === 'blur') {
      const bounds = annotationBounds(annotation, unit);
      if (!bounds) return false;
      const pad = type === 'text' ? tol : tol;
      return px >= bounds.x - pad && px <= bounds.x + bounds.width + pad
        && py >= bounds.y - pad && py <= bounds.y + bounds.height + pad;
    }
    if (type === 'callout') {
      const radius = calloutRadius(size, unit) + tol;
      if (Math.hypot(px - annotation.x, py - annotation.y) <= radius) return true;
      const leader = calloutLeader(annotation);
      if (leader) {
        const pad = Math.max(lineWidth / 2, 4 * unit) + tol;
        if (distanceToSegment(px, py, leader.x1, leader.y1, leader.x2, leader.y2) <= pad) return true;
      }
      const layout = calloutLabelLayout(annotation, unit);
      if (layout && layout.box) {
        return px >= layout.box.x - tol && px <= layout.box.x + layout.box.width + tol
          && py >= layout.box.y - tol && py <= layout.box.y + layout.box.height + tol;
      }
      return false;
    }
    return false;
  }

  /** Remove the topmost annotation touched by the eraser at a point. */
  function eraseAt(annotations, point, tolerance = 0, scale = 1) {
    const list = Array.isArray(annotations) ? annotations : [];
    for (let index = list.length - 1; index >= 0; index -= 1) {
      if (hitTestAnnotation(list[index], point, tolerance, scale)) {
        return { remaining: list.filter((_, i) => i !== index), removed: 1 };
      }
    }
    return { remaining: list.slice(), removed: 0 };
  }

  return {
    TOOL_SHORTCUTS,
    TOOLS,
    LINE_STYLES,
    FILL_STYLES,
    DEFAULT_STYLE,
    normalizeStyle,
    cycleLineStyle,
    cycleFillStyle,
    dashPattern,
    fillAlpha,
    nextCalloutNumber,
    calloutRadius,
    calloutLeader,
    calloutLabelFont,
    calloutLabelLayout,
    renumberCallouts,
    PRESET_LIMIT,
    PRESET_NAME_MAX,
    normalizeHexColor,
    normalizePreset,
    normalizePresets,
    addPreset,
    removePreset,
    distanceToSegment,
    annotationBounds,
    hitTestAnnotation,
    eraseAt
  };
});
