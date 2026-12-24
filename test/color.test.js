'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Color = require('../src/shared/color');

test('parseColor reads hex values in short and long forms', () => {
  assert.deepEqual(Color.parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1, hex: '#ffffff' });
  assert.deepEqual(Color.parseColor('#ff5c8a'), { r: 255, g: 92, b: 138, a: 1, hex: '#ff5c8a' });
  assert.equal(Color.parseColor('#0f08').hex, '#00ff00');
  assert.equal(Color.parseColor('#11223380').a, 128 / 255);
  assert.equal(Color.parseColor('  #ABC  ').hex, '#aabbcc');
});

test('parseColor reads rgb, rgba, hsl, hsla and named colors', () => {
  assert.deepEqual(Color.parseColor('rgb(255, 92, 138)'), { r: 255, g: 92, b: 138, a: 1, hex: '#ff5c8a' });
  assert.deepEqual(Color.parseColor('rgb(255 92 138 / 50%)'), { r: 255, g: 92, b: 138, a: 0.5, hex: '#ff5c8a' });
  assert.equal(Color.parseColor('rgba(10, 20, 30, 0.25)').a, 0.25);
  assert.deepEqual(Color.parseColor('hsl(0, 100%, 50%)'), { r: 255, g: 0, b: 0, a: 1, hex: '#ff0000' });
  assert.deepEqual(Color.parseColor('hsl(120deg 100% 25%)'), { r: 0, g: 128, b: 0, a: 1, hex: '#008000' });
  assert.equal(Color.parseColor('hsla(240, 100%, 50%, 40%)').hex, '#0000ff');
  assert.equal(Color.parseColor('red').hex, '#ff0000');
  assert.equal(Color.parseColor('RebeccaPurple'), null);
});

test('parseColor rejects text that is not a single color value', () => {
  for (const value of ['', '   ', null, undefined, 42, '#12', '#gggggg', 'rgb(1,2)', 'rgb(a,b,c)', 'hello', '#ff5c8a extra', 'rgb(1,2,3) trailing']) {
    assert.equal(Color.parseColor(value), null, `should reject ${JSON.stringify(value)}`);
  }
});

test('formatColor switches between HEX, RGB and HSL', () => {
  const rgb = { r: 255, g: 92, b: 138 };
  assert.equal(Color.formatColor(rgb, 'hex'), '#ff5c8a');
  assert.equal(Color.formatColor(rgb, 'rgb'), 'rgb(255, 92, 138)');
  assert.equal(Color.rgbToHsl({ r: 255, g: 0, b: 0 }).h, 0);
  const hsl = Color.rgbToHsl(rgb);
  assert.equal(hsl.h, 343);
  assert.equal(Color.formatColor(rgb, 'hsl'), `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`);
  const roundTrip = Color.hslToRgb(hsl.h, hsl.s / 100, hsl.l / 100);
  assert.ok(Math.abs(roundTrip.r - 255) <= 2 && Math.abs(roundTrip.g - 92) <= 3 && Math.abs(roundTrip.b - 138) <= 3);
});

test('nextColorFormat cycles HEX to RGB to HSL and back', () => {
  assert.equal(Color.nextColorFormat('hex'), 'rgb');
  assert.equal(Color.nextColorFormat('rgb'), 'hsl');
  assert.equal(Color.nextColorFormat('hsl'), 'hex');
  assert.equal(Color.nextColorFormat('unknown'), 'hex');
});

test('textColorFor picks readable dark or light text', () => {
  assert.equal(Color.textColorFor({ r: 255, g: 255, b: 255 }), '#0b0d12');
  assert.equal(Color.textColorFor({ r: 0, g: 0, b: 0 }), '#ffffff');
  assert.equal(Color.textColorFor({ r: 255, g: 220, b: 0 }), '#0b0d12');
  assert.equal(Color.textColorFor({ r: 30, g: 40, b: 120 }), '#ffffff');
});

test('parseColor rejects trailing junk and textColorFor uses contrast ratio', () => {
  assert.equal(Color.parseColor('rgb(12abc, 0, 0)'), null);
  assert.equal(Color.parseColor('hsl(120foo, 50%, 50%)'), null);
  assert.equal(Color.textColorFor({ r: 153, g: 153, b: 153 }), '#0b0d12');
  assert.equal(Color.textColorFor({ r: 10, g: 132, b: 255 }), '#0b0d12');
});
