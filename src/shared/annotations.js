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
      return { x: annotation.x - radius, y: annotation.y - radius, width: radius * 2, height: radius * 2 };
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
      const edgeDistance = Math.abs(normalized - 1) * Math.min(rx, ry);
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
      return Math.hypot(px - annotation.x, py - annotation.y) <= radius;
    }
    return false;
  }

  /** Remove every annotation touched by the eraser at a point. */
  function eraseAt(annotations, point, tolerance = 0, scale = 1) {
    const list = Array.isArray(annotations) ? annotations : [];
    const remaining = [];
    let removed = 0;
    for (const annotation of list) {
      if (hitTestAnnotation(annotation, point, tolerance, scale)) removed += 1;
      else remaining.push(annotation);
    }
    return { remaining, removed };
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
    distanceToSegment,
    annotationBounds,
    hitTestAnnotation,
    eraseAt
  };
});
