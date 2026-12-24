'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Geo = require('../src/shared/geometry');

test('boundsFromPoints normalizes any drag direction', () => {
  assert.deepEqual(Geo.boundsFromPoints(10, 20, 110, 80), { x: 10, y: 20, width: 100, height: 60 });
  assert.deepEqual(Geo.boundsFromPoints(110, 80, 10, 20), { x: 10, y: 20, width: 100, height: 60 });
  assert.deepEqual(Geo.boundsFromPoints(50, 50, 50, 50), { x: 50, y: 50, width: 0, height: 0 });
});

test('placePin keeps a captured region in place when it fits', () => {
  const workArea = { x: 100, y: 50, width: 1000, height: 700 };
  const bounds = Geo.placePin({
    desired: { x: 200, y: 120, width: 300, height: 200 },
    workArea,
    aspect: 1.5
  });
  assert.deepEqual(bounds, { x: 200, y: 120, width: 300, height: 200 });
});

test('placePin enlarges tiny captures to the minimum size and keeps the aspect ratio', () => {
  const bounds = Geo.placePin({
    desired: { x: 200, y: 120, width: 20, height: 10 },
    workArea: { x: 100, y: 50, width: 1000, height: 700 },
    aspect: 2
  });
  assert.deepEqual(bounds, { x: 200, y: 120, width: 120, height: 60 });
});

test('placePin centers a pin when there is no desired rectangle', () => {
  const workArea = { x: 0, y: 0, width: 1280, height: 720 };
  const bounds = Geo.placePin({ workArea, aspect: 16 / 9 });
  assert.equal(bounds.width, 704);
  assert.equal(bounds.height, 396);
  assert.equal(bounds.x, 288);
  assert.equal(bounds.y, 162);
  assert.ok(Math.abs(bounds.width / bounds.height - 16 / 9) < 0.01);
});

test('placePin cascades pins created in the same spot', () => {
  const workArea = { x: 0, y: 0, width: 1280, height: 720 };
  const first = Geo.placePin({ workArea, aspect: 2, cascadeIndex: 0 });
  const second = Geo.placePin({ workArea, aspect: 2, cascadeIndex: 1 });
  const ninth = Geo.placePin({ workArea, aspect: 2, cascadeIndex: 8 });
  assert.ok(second.x > first.x);
  assert.ok(second.y > first.y);
  assert.equal(second.width, first.width - 24);
  assert.deepEqual(ninth, first, 'cascade wraps after eight pins');
  for (const bounds of [first, second]) {
    assert.ok(bounds.x >= 8 && bounds.y >= 8);
    assert.ok(bounds.x + bounds.width <= workArea.width - 8);
    assert.ok(bounds.y + bounds.height <= workArea.height - 8);
  }
});

test('placePin centers a pin when the desired rectangle is on another display', () => {
  const workArea = { x: 0, y: 0, width: 1280, height: 720 };
  const bounds = Geo.placePin({
    desired: { x: 3000, y: 2000, width: 300, height: 150 },
    workArea,
    aspect: 2
  });
  assert.equal(bounds.width, 704);
  assert.equal(bounds.height, 352);
  assert.equal(bounds.x, 288);
  assert.equal(bounds.y, 184);
});

test('placePin clamps oversized captures to the work area', () => {
  const bounds = Geo.placePin({
    desired: { x: 0, y: 0, width: 1000, height: 500 },
    workArea: { x: 0, y: 0, width: 500, height: 300 },
    aspect: 2
  });
  assert.deepEqual(bounds, { x: 8, y: 8, width: 484, height: 242 });
});

test('placePin fits a tall capture inside a short work area', () => {
  const bounds = Geo.placePin({
    desired: { x: 0, y: 0, width: 200, height: 800 },
    workArea: { x: 0, y: 0, width: 800, height: 600 },
    aspect: 0.25
  });
  assert.deepEqual(bounds, { x: 8, y: 8, width: 146, height: 584 });
});

const START = { x: 100, y: 100, width: 400, height: 200 };
const START_CURSOR = { x: 0, y: 0 };

test('resizePinBounds grows from the south-east corner and keeps the aspect ratio', () => {
  const horizontal = Geo.resizePinBounds({
    bounds: START,
    direction: 'se',
    startCursor: START_CURSOR,
    cursor: { x: 50, y: 0 },
    aspect: 2
  });
  assert.deepEqual(horizontal, { x: 100, y: 100, width: 450, height: 225 });

  const vertical = Geo.resizePinBounds({
    bounds: START,
    direction: 'se',
    startCursor: START_CURSOR,
    cursor: { x: 0, y: 50 },
    aspect: 2
  });
  assert.deepEqual(vertical, { x: 100, y: 100, width: 500, height: 250 });

  // Vertical movement dominates because height changes count twice for a 2:1 image.
  const mixed = Geo.resizePinBounds({
    bounds: START,
    direction: 'se',
    startCursor: START_CURSOR,
    cursor: { x: 50, y: 50 },
    aspect: 2
  });
  assert.deepEqual(mixed, { x: 100, y: 100, width: 500, height: 250 });
});

test('resizePinBounds anchors the opposite corner for every corner', () => {
  const nw = Geo.resizePinBounds({
    bounds: START,
    direction: 'nw',
    startCursor: START_CURSOR,
    cursor: { x: -50, y: 0 },
    aspect: 2
  });
  assert.deepEqual(nw, { x: 50, y: 75, width: 450, height: 225 });
  assert.equal(nw.x + nw.width, 500);
  assert.equal(nw.y + nw.height, 300);

  const ne = Geo.resizePinBounds({
    bounds: START,
    direction: 'ne',
    startCursor: START_CURSOR,
    cursor: { x: 50, y: 0 },
    aspect: 2
  });
  assert.deepEqual(ne, { x: 100, y: 75, width: 450, height: 225 });
  assert.equal(ne.y + ne.height, 300);

  const sw = Geo.resizePinBounds({
    bounds: START,
    direction: 'sw',
    startCursor: START_CURSOR,
    cursor: { x: 0, y: 50 },
    aspect: 2
  });
  assert.deepEqual(sw, { x: 0, y: 100, width: 500, height: 250 });
  assert.equal(sw.x + sw.width, 500);
});

test('resizePinBounds shrinks, clamps to the minimum and maximum, and rejects unknown directions', () => {
  const shrunk = Geo.resizePinBounds({
    bounds: START,
    direction: 'se',
    startCursor: START_CURSOR,
    cursor: { x: -100, y: 0 },
    aspect: 2
  });
  assert.deepEqual(shrunk, { x: 100, y: 100, width: 300, height: 150 });

  const tiny = Geo.resizePinBounds({
    bounds: START,
    direction: 'se',
    startCursor: START_CURSOR,
    cursor: { x: -380, y: -190 },
    aspect: 2
  });
  assert.deepEqual(tiny, { x: 100, y: 100, width: 120, height: 60 });

  const huge = Geo.resizePinBounds({
    bounds: START,
    direction: 'se',
    startCursor: START_CURSOR,
    cursor: { x: 10000, y: 0 },
    aspect: 2
  });
  assert.deepEqual(huge, { x: 100, y: 100, width: 6000, height: 3000 });

  const unknown = Geo.resizePinBounds({
    bounds: START,
    direction: 'center',
    startCursor: START_CURSOR,
    cursor: { x: 100, y: 100 },
    aspect: 2
  });
  assert.deepEqual(unknown, START);
});

test('resizePinBounds does not accumulate rounding errors between calls', () => {
  const args = {
    bounds: { ...START, height: 201 },
    direction: 'se',
    startCursor: START_CURSOR,
    cursor: { x: 37, y: 19 },
    aspect: 401 / 201
  };
  const first = Geo.resizePinBounds(args);
  const second = Geo.resizePinBounds(args);
  assert.deepEqual(first, second);
  assert.equal(first.x, START.x);
  assert.equal(first.y, START.y);
  assert.equal(first.width, 439);
  assert.equal(first.height, 220);
  assert.ok(Math.abs(first.width / first.height - args.aspect) < 0.01);
});

test('zoomPinBounds enlarges around the cursor and keeps the point under it', () => {
  const bounds = { x: 100, y: 100, width: 400, height: 200 };
  const cursor = { x: 300, y: 200 };
  const zoomed = Geo.zoomPinBounds({ bounds, cursor, deltaY: -100, aspect: 2 });
  assert.equal(zoomed.width, 465);
  assert.equal(zoomed.height, 233);
  assert.equal(zoomed.x, 68);
  assert.equal(zoomed.y, 84);
  assert.ok(Math.abs((cursor.x - zoomed.x) / zoomed.width - 0.5) < 0.003);
  assert.ok(Math.abs((cursor.y - zoomed.y) / zoomed.height - 0.5) < 0.003);
});

test('zoomPinBounds shrinks around a corner and clamps the wheel factor', () => {
  const bounds = { x: 100, y: 100, width: 400, height: 200 };
  const cursor = { x: 110, y: 105 };
  const shrunk = Geo.zoomPinBounds({ bounds, cursor, deltaY: 100, aspect: 2 });
  assert.equal(shrunk.width, 344);
  assert.equal(shrunk.height, 172);
  assert.equal(shrunk.x, 101);
  assert.equal(shrunk.y, 101);

  const bigStep = Geo.zoomPinBounds({ bounds, cursor, deltaY: -10000, aspect: 2 });
  assert.deepEqual(bigStep, { x: 98, y: 99, width: 500, height: 250 });

  const smallStep = Geo.zoomPinBounds({ bounds, cursor, deltaY: 10000, aspect: 2 });
  assert.equal(smallStep.width, 320);
  assert.equal(smallStep.height, 160);
});

test('zoomPinBounds stops at the minimum size and ignores zero deltas', () => {
  const bounds = { x: 100, y: 100, width: 120, height: 60 };
  const cursor = { x: 150, y: 130 };
  const result = Geo.zoomPinBounds({ bounds, cursor, deltaY: 1000, aspect: 2 });
  assert.deepEqual(result, bounds);

  const big = { x: 100, y: 100, width: 500, height: 250 };
  assert.deepEqual(Geo.zoomPinBounds({ bounds: big, cursor, deltaY: 0, aspect: 2 }), big);
});

test('helpers clamp and report the minimum width for tall images', () => {
  assert.equal(Geo.clamp(5, 0, 10), 5);
  assert.equal(Geo.clamp(-5, 0, 10), 0);
  assert.equal(Geo.clamp(50, 0, 10), 10);
  assert.equal(Geo.minWidthForAspect(2, 120, 60), 120);
  assert.equal(Geo.minWidthForAspect(0.25, 120, 60), 120);
  assert.equal(Geo.minWidthForAspect(0.25, 80, 600), 150);
});

test('rotation helpers normalize angles and swap the aspect for quarter turns', () => {
  assert.equal(Geo.normalizeRotation(90), 90);
  assert.equal(Geo.normalizeRotation(-90), 270);
  assert.equal(Geo.normalizeRotation(450), 90);
  assert.equal(Geo.normalizeRotation('nope'), 0);
  assert.equal(Geo.nextRotation(0), 90);
  assert.equal(Geo.nextRotation(270), 0);
  assert.equal(Geo.nextRotation(0, -1), 270);
  assert.equal(Geo.rotatedAspect(2, 0), 2);
  assert.equal(Geo.rotatedAspect(2, 90), 0.5);
  assert.equal(Geo.rotatedAspect(2, 180), 2);
  assert.equal(Geo.rotatedAspect(2, 270), 0.5);
});

test('rotatePinBounds swaps width and height around the same centre', () => {
  const bounds = { x: 100, y: 100, width: 400, height: 200 };
  assert.deepEqual(Geo.rotatePinBounds({ bounds, rotation: 0 }), bounds);
  assert.deepEqual(Geo.rotatePinBounds({ bounds, rotation: 180 }), bounds);
  assert.deepEqual(Geo.rotatePinBounds({ bounds, rotation: 90 }), { x: 200, y: 0, width: 200, height: 400 });
  assert.deepEqual(Geo.rotatePinBounds({ bounds, rotation: 270 }), { x: 200, y: 0, width: 200, height: 400 });
});

test('rotatePinBounds clamps the rotated pin into the work area', () => {
  const bounds = { x: 0, y: 0, width: 200, height: 400 };
  const workArea = { x: 0, y: 0, width: 500, height: 300 };
  const rotated = Geo.rotatePinBounds({ bounds, rotation: 90, workArea });
  assert.deepEqual(rotated, { x: 8, y: 92, width: 400, height: 200 });
  const tall = { x: 0, y: 0, width: 400, height: 200 };
  assert.deepEqual(Geo.rotatePinBounds({ bounds: tall, rotation: 90, workArea }), { x: 100, y: 8, width: 200, height: 400 });
});

test('flipAxis toggles one axis and translateBounds moves a pin', () => {
  assert.deepEqual(Geo.flipAxis({ flipH: false, flipV: false }, 'h'), { flipH: true, flipV: false });
  assert.deepEqual(Geo.flipAxis({ flipH: true, flipV: false }, 'v'), { flipH: true, flipV: true });
  assert.deepEqual(Geo.flipAxis({ flipH: true, flipV: true }, 'h'), { flipH: false, flipV: true });
  assert.deepEqual(Geo.flipAxis(null, 'v'), { flipH: false, flipV: true });
  assert.deepEqual(Geo.translateBounds({ x: 10, y: 20, width: 100, height: 50 }, 15, -5), { x: 25, y: 15, width: 100, height: 50 });
  assert.deepEqual(Geo.translateBounds({ x: 10, y: 20, width: 100, height: 50 }, 'x', 0), { x: 10, y: 20, width: 100, height: 50 });
});

test('placePin keeps extreme-aspect pins inside the work area', () => {
  const wide = Geo.placePin({ desired: { x: 0, y: 0, width: 3000, height: 1000 }, workArea: { x: 0, y: 0, width: 1920, height: 1080 }, aspect: 3 });
  assert.ok(wide.x + wide.width <= 1912 && wide.y + wide.height <= 1072);
  const tall = Geo.placePin({ desired: { x: 0, y: 0, width: 120, height: 2400 }, workArea: { x: 0, y: 0, width: 1920, height: 1080 }, aspect: 0.05 });
  assert.ok(tall.x + tall.width <= 1912 && tall.y + tall.height <= 1072);
});
