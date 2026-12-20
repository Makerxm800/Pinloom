'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Annot = require('../src/shared/annotations');

test('tool shortcuts cover the Phase 2 tools and stay unique', () => {
  assert.equal(Annot.TOOL_SHORTCUTS.o, 'ellipse');
  assert.equal(Annot.TOOL_SHORTCUTS.l, 'line');
  assert.equal(Annot.TOOL_SHORTCUTS.n, 'callout');
  assert.equal(Annot.TOOL_SHORTCUTS.e, 'eraser');
  assert.equal(new Set(Annot.TOOLS).size, Annot.TOOLS.length);
  assert.equal(Annot.TOOLS.length, Object.keys(Annot.TOOL_SHORTCUTS).length);
});

test('normalizeStyle fills defaults and rejects unknown values', () => {
  assert.deepEqual(Annot.normalizeStyle(), { line: 'solid', fill: 'none', shadow: false });
  assert.deepEqual(Annot.normalizeStyle({ line: 'dashed', fill: 'soft', shadow: true }), { line: 'dashed', fill: 'soft', shadow: true });
  assert.deepEqual(Annot.normalizeStyle({ line: 'wavy', fill: 'glass', shadow: 1 }), { line: 'solid', fill: 'none', shadow: true });
  assert.deepEqual(Annot.normalizeStyle(null), { line: 'solid', fill: 'none', shadow: false });
});

test('style cycles wrap around', () => {
  assert.equal(Annot.cycleLineStyle('solid'), 'dashed');
  assert.equal(Annot.cycleLineStyle('dashed'), 'dotted');
  assert.equal(Annot.cycleLineStyle('dotted'), 'solid');
  assert.equal(Annot.cycleFillStyle('none'), 'soft');
  assert.equal(Annot.cycleFillStyle('soft'), 'solid');
  assert.equal(Annot.cycleFillStyle('solid'), 'none');
});

test('dashPattern returns solid, dashed and dotted patterns', () => {
  assert.deepEqual(Annot.dashPattern('solid', 4, 1), []);
  const dashed = Annot.dashPattern('dashed', 4, 1);
  assert.equal(dashed.length, 2);
  assert(dashed[0] > 0 && dashed[1] > 0);
  const dotted = Annot.dashPattern('dotted', 4, 1);
  assert.equal(dotted.length, 2);
  assert(dotted[0] < dotted[1]);
  const thinScaled = Annot.dashPattern('dashed', 2, 1);
  const scaled = Annot.dashPattern('dashed', 4, 2);
  assert(scaled[0] > thinScaled[0], 'patterns scale with stroke width and HiDPI scale');
  assert(Annot.dashPattern('dotted', 2, 4)[0] < Annot.dashPattern('dotted', 2, 1)[0] + 1);
});

test('fillAlpha maps fill styles to opacity', () => {
  assert.equal(Annot.fillAlpha('none'), 0);
  assert.equal(Annot.fillAlpha('soft'), 0.26);
  assert.equal(Annot.fillAlpha('solid'), 1);
  assert.equal(Annot.fillAlpha('unknown'), 0);
});

test('nextCalloutNumber continues from the highest callout number', () => {
  assert.equal(Annot.nextCalloutNumber([]), 1);
  assert.equal(Annot.nextCalloutNumber([{ type: 'rect' }, { type: 'callout', number: 1 }]), 2);
  assert.equal(Annot.nextCalloutNumber([{ type: 'callout', number: 1 }, { type: 'callout', number: 4 }]), 5);
  assert.equal(Annot.nextCalloutNumber([{ type: 'callout', number: 3 }, { type: 'callout', number: 2 }]), 4);
  assert.equal(Annot.nextCalloutNumber(null), 1);
});

test('calloutRadius grows with size and scale', () => {
  assert(Annot.calloutRadius(3, 1) > 10);
  assert(Annot.calloutRadius(8, 1) > Annot.calloutRadius(2, 1));
  assert.equal(Annot.calloutRadius(3, 2), Annot.calloutRadius(3, 1) * 2);
});

test('annotationBounds covers shapes, strokes, text and callouts', () => {
  const rect = Annot.annotationBounds({ type: 'rect', x1: 40, y1: 30, x2: 10, y2: 10, size: 4 }, 1);
  assert.deepEqual(rect, { x: 8, y: 8, width: 34, height: 24 });

  const line = Annot.annotationBounds({ type: 'line', x1: 10, y1: 20, x2: 50, y2: 20, size: 2 }, 1);
  assert.equal(line.x, 6);
  assert.equal(line.width, 48);

  const pen = Annot.annotationBounds({ type: 'pen', points: [{ x: 5, y: 5 }, { x: 25, y: 15 }], size: 2 }, 1);
  assert.equal(pen.x, 4);
  assert.equal(pen.width, 22);

  const text = Annot.annotationBounds({ type: 'text', x: 10, y: 12, text: 'Hello', size: 3 }, 1);
  assert.equal(text.x, 10);
  assert(text.width > 20 && text.height > 10);

  const callout = Annot.annotationBounds({ type: 'callout', x: 50, y: 50, size: 3 }, 1);
  const radius = Annot.calloutRadius(3, 1);
  assert.equal(callout.x, 50 - radius);
  assert.equal(callout.width, radius * 2);
  assert.equal(Annot.annotationBounds({ type: 'unknown' }), null);
});

test('hitTestAnnotation finds unfilled rect edges but not its empty centre', () => {
  const rect = { type: 'rect', x1: 10, y1: 10, x2: 110, y2: 70, size: 4, style: { fill: 'none' } };
  assert.equal(Annot.hitTestAnnotation(rect, { x: 10, y: 40 }, 2, 1), true);
  assert.equal(Annot.hitTestAnnotation(rect, { x: 60, y: 40 }, 2, 1), false);
  assert.equal(Annot.hitTestAnnotation(rect, { x: 60, y: 40 }, 2, 1), false);
  const filled = { ...rect, style: { fill: 'soft' } };
  assert.equal(Annot.hitTestAnnotation(filled, { x: 60, y: 40 }, 2, 1), true);
});

test('hitTestAnnotation handles ellipse outlines and fills', () => {
  const ellipse = { type: 'ellipse', x1: 0, y1: 0, x2: 100, y2: 60, size: 4, style: { fill: 'none' } };
  assert.equal(Annot.hitTestAnnotation(ellipse, { x: 50, y: 0 }, 2, 1), true);
  assert.equal(Annot.hitTestAnnotation(ellipse, { x: 50, y: 30 }, 2, 1), false);
  const filled = { ...ellipse, style: { fill: 'solid' } };
  assert.equal(Annot.hitTestAnnotation(filled, { x: 50, y: 30 }, 2, 1), true);
});

test('hitTestAnnotation handles lines, arrows, pen and highlighter', () => {
  const line = { type: 'line', x1: 0, y1: 0, x2: 100, y2: 0, size: 3 };
  assert.equal(Annot.hitTestAnnotation(line, { x: 50, y: 2 }, 2, 1), true);
  assert.equal(Annot.hitTestAnnotation(line, { x: 50, y: 20 }, 2, 1), false);
  const arrow = { type: 'arrow', x1: 0, y1: 0, x2: 0, y2: 100, size: 3 };
  assert.equal(Annot.hitTestAnnotation(arrow, { x: 1, y: 50 }, 2, 1), true);
  const pen = { type: 'pen', points: [{ x: 0, y: 0 }, { x: 40, y: 40 }], size: 3 };
  assert.equal(Annot.hitTestAnnotation(pen, { x: 20, y: 20 }, 2, 1), true);
  assert.equal(Annot.hitTestAnnotation(pen, { x: 20, y: 60 }, 2, 1), false);
  const highlighter = { type: 'highlighter', points: [{ x: 0, y: 0 }, { x: 40, y: 0 }], size: 3 };
  assert.equal(Annot.hitTestAnnotation(highlighter, { x: 20, y: 10 }, 2, 1), true);
});

test('hitTestAnnotation handles text, mosaic, blur and callouts', () => {
  const text = { type: 'text', x: 10, y: 10, text: 'Label', size: 3 };
  assert.equal(Annot.hitTestAnnotation(text, { x: 20, y: 20 }, 0, 1), true);
  assert.equal(Annot.hitTestAnnotation(text, { x: 200, y: 200 }, 0, 1), false);
  const mosaic = { type: 'mosaic', x1: 10, y1: 10, x2: 60, y2: 50, size: 3 };
  assert.equal(Annot.hitTestAnnotation(mosaic, { x: 30, y: 30 }, 0, 1), true);
  const blur = { type: 'blur', x1: 10, y1: 10, x2: 60, y2: 50, size: 3 };
  assert.equal(Annot.hitTestAnnotation(blur, { x: 70, y: 30 }, 0, 1), false);
  const callout = { type: 'callout', x: 50, y: 50, number: 1, size: 3 };
  const radius = Annot.calloutRadius(3, 1);
  assert.equal(Annot.hitTestAnnotation(callout, { x: 50 + radius - 1, y: 50 }, 0, 1), true);
  assert.equal(Annot.hitTestAnnotation(callout, { x: 50 + radius + 20, y: 50 }, 0, 1), false);
});

test('eraseAt removes only the annotations touched by the eraser', () => {
  const annotations = [
    { type: 'callout', x: 20, y: 20, number: 1, size: 3 },
    { type: 'callout', x: 120, y: 20, number: 2, size: 3 },
    { type: 'line', x1: 0, y1: 100, x2: 100, y2: 100, size: 3 }
  ];
  const result = Annot.eraseAt(annotations, { x: 20, y: 20 }, 6, 1);
  assert.equal(result.removed, 1);
  assert.equal(result.remaining.length, 2);
  assert.equal(result.remaining[0].number, 2);
  assert.equal(Annot.eraseAt(annotations, { x: 50, y: 300 }, 6, 1).removed, 0);
  assert.equal(Annot.eraseAt(annotations, { x: 50, y: 100 }, 6, 1).removed, 1);
  assert.deepEqual(Annot.eraseAt(null, { x: 0, y: 0 }), { remaining: [], removed: 0 });
});

test('hit-testing scales with HiDPI scale', () => {
  const callout = { type: 'callout', x: 100, y: 100, number: 1, size: 3 };
  assert.equal(Annot.hitTestAnnotation(callout, { x: 100 + 25, y: 100 }, 0, 1), false);
  assert.equal(Annot.hitTestAnnotation(callout, { x: 100 + 25, y: 100 }, 0, 2), true);
});
