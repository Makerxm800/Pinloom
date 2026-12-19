'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Detect = require('../src/shared/ui-detect');

function makeImage(width, height, background = [11, 16, 32]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = background[0];
    data[i * 4 + 1] = background[1];
    data[i * 4 + 2] = background[2];
    data[i * 4 + 3] = 255;
  }
  return data;
}

function fillRect(data, width, x, y, w, h, color) {
  for (let yy = y; yy < y + h; yy += 1) {
    for (let xx = x; xx < x + w; xx += 1) {
      const i = (yy * width + xx) * 4;
      data[i] = color[0];
      data[i + 1] = color[1];
      data[i + 2] = color[2];
      data[i + 3] = 255;
    }
  }
}

function drawBar(data, width, x, y, w, h, color = [245, 247, 255]) {
  fillRect(data, width, x, y, w, h, color);
}

function near(actual, expected, tolerance = 3) {
  return Math.abs(actual - expected) <= tolerance;
}

function findBox(boxes, expected, tolerance = 3) {
  return boxes.find((box) => near(box.x, expected.x, tolerance)
    && near(box.y, expected.y, tolerance)
    && near(box.width, expected.width, tolerance)
    && near(box.height, expected.height, tolerance));
}

function makeUiImage() {
  const width = 420;
  const height = 280;
  const data = makeImage(width, height);
  // Window panel.
  fillRect(data, width, 20, 20, 380, 240, [21, 27, 43]);
  // Title bar.
  fillRect(data, width, 20, 20, 380, 32, [30, 38, 60]);
  drawBar(data, width, 34, 32, 80, 8);
  // Primary button with text bars.
  fillRect(data, width, 40, 70, 124, 42, [43, 92, 255]);
  drawBar(data, width, 54, 86, 42, 9);
  drawBar(data, width, 104, 86, 44, 9);
  // Secondary button.
  fillRect(data, width, 184, 70, 96, 42, [35, 44, 64]);
  drawBar(data, width, 198, 86, 66, 9);
  // Card with two inner controls.
  fillRect(data, width, 40, 134, 200, 104, [27, 35, 53]);
  fillRect(data, width, 56, 150, 78, 30, [43, 92, 255]);
  drawBar(data, width, 68, 161, 52, 8);
  fillRect(data, width, 146, 150, 78, 30, [35, 44, 64]);
  drawBar(data, width, 158, 161, 52, 8);
  // Photo area with varied colours.
  for (let y = 134; y < 238; y += 1) {
    for (let x = 264; x < 364; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = (x * 7 + y * 3) % 256;
      data[i + 1] = (x * 2 + y * 9) % 256;
      data[i + 2] = (x * 5 + y * 5) % 256;
    }
  }
  return { data, width, height };
}

test('detectBoxes finds buttons, cards and the window pane in a UI image', () => {
  const { data, width, height } = makeUiImage();
  const boxes = Detect.detectBoxes(data, width, height);
  assert.ok(boxes.length >= 5, `expected several boxes, got ${boxes.length}`);

  assert.ok(findBox(boxes, { x: 40, y: 70, width: 124, height: 42 }), 'primary button should be detected');
  assert.ok(findBox(boxes, { x: 184, y: 70, width: 96, height: 42 }), 'secondary button should be detected');
  assert.ok(findBox(boxes, { x: 56, y: 150, width: 78, height: 30 }), 'small card button should be detected');
  assert.ok(findBox(boxes, { x: 40, y: 134, width: 200, height: 104 }), 'card pane should be detected');
  assert.ok(findBox(boxes, { x: 20, y: 20, width: 380, height: 240 }, 5), 'window pane should be detected');
});

test('detectBoxes returns inner controls before outer panes', () => {
  const { data, width, height } = makeUiImage();
  const boxes = Detect.detectBoxes(data, width, height);
  const small = boxes.findIndex((box) => box.width === 78 && box.height === 30);
  const card = boxes.findIndex((box) => box.width === 200 && box.height === 104);
  const windowBox = boxes.findIndex((box) => box.width === 380 && box.height === 240);
  assert.ok(small < card && card < windowBox, 'boxes should be sorted smallest area first');
  for (let i = 1; i < boxes.length; i += 1) {
    assert.ok(boxes[i - 1].area <= boxes[i].area);
  }
});

test('detectBoxes does not return glyph-sized noise or the full flat frame', () => {
  const { data, width, height } = makeUiImage();
  const boxes = Detect.detectBoxes(data, width, height);
  for (const box of boxes) {
    assert.ok(box.width >= 10 && box.height >= 8);
    assert.ok(box.width * box.height <= width * height * 0.9);
  }
  const flat = makeImage(200, 150, [40, 90, 140]);
  assert.deepEqual(Detect.detectBoxes(flat, 200, 150), []);
});

test('detectBoxes handles small and invalid inputs safely', () => {
  assert.deepEqual(Detect.detectBoxes(null, 100, 100), []);
  assert.deepEqual(Detect.detectBoxes(new Uint8Array(16), 2, 2), []);
  assert.deepEqual(Detect.detectBoxes(new Uint8Array(10), 100, 100), []);
});

test('pickSmallestBoxAt picks the most specific control under the pointer', () => {
  const boxes = [
    { x: 20, y: 20, width: 380, height: 240 },
    { x: 40, y: 70, width: 124, height: 42 },
    { x: 56, y: 150, width: 78, height: 30 }
  ];
  assert.equal(Detect.pickSmallestBoxAt(boxes, 70, 80).width, 124);
  assert.equal(Detect.pickSmallestBoxAt(boxes, 60, 155).width, 78);
  assert.equal(Detect.pickSmallestBoxAt(boxes, 300, 100).width, 380);
  assert.equal(Detect.pickSmallestBoxAt(boxes, 500, 100), null);
});

test('snapSelectionToBoxes snaps only when all four edges are close', () => {
  const box = { x: 40, y: 70, width: 124, height: 42 };
  const nearSelection = { x: 44, y: 67, width: 125, height: 47 };
  const snapped = Detect.snapSelectionToBoxes(nearSelection, [box], 8);
  assert.deepEqual({ x: snapped.x, y: snapped.y, width: snapped.width, height: snapped.height }, box);

  const farSelection = { x: 60, y: 70, width: 104, height: 42 };
  assert.equal(Detect.snapSelectionToBoxes(farSelection, [box], 8), null);
  assert.equal(Detect.snapSelectionToBoxes(nearSelection, [], 8), null);
  assert.equal(Detect.snapSelectionToBoxes(nearSelection, [box], -1), null);
});

test('snapSelectionToBoxes chooses the box with the smallest edge error', () => {
  const a = { x: 10, y: 10, width: 100, height: 60 };
  const b = { x: 12, y: 10, width: 100, height: 60 };
  const selection = { x: 12, y: 10, width: 100, height: 60 };
  assert.equal(Detect.snapSelectionToBoxes(selection, [a, b], 5).box, b);
});

test('scaleBoxes scales image-space boxes to screen-space boxes', () => {
  const scaled = Detect.scaleBoxes([{ x: 10, y: 20, width: 100, height: 50 }], 1.5, 2);
  assert.deepEqual(scaled[0], { x: 15, y: 40, width: 150, height: 100, area: 15000 });
  assert.deepEqual(Detect.scaleBoxes(null, 2, 2), []);
  assert.deepEqual(Detect.scaleBoxes([{ x: 0, y: 0, width: 1, height: 1 }], NaN, 2), []);
});
