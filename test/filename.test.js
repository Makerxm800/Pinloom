'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_SCREENSHOT_NAME,
  sanitizeFileBase,
  normalizeScreenshotNameTemplate,
  screenshotFileName
} = require('../src/main/filename');
const { normalizeSettings } = require('../src/main/settings');

const WHEN = new Date(2027, 0, 1, 8, 30, 5);

test('default screenshot name contains "screenshot" with date and time', () => {
  assert.equal(screenshotFileName(undefined, 'png', WHEN), 'Pinloom screenshot 2027-01-01 08-30.png');
  assert.equal(screenshotFileName(DEFAULT_SCREENSHOT_NAME, 'jpg', WHEN), 'Pinloom screenshot 2027-01-01 08-30.jpg');
  assert.match(screenshotFileName('', 'webp', WHEN), /screenshot.*\.webp$/);
});

test('custom template text and tokens are honored', () => {
  assert.equal(screenshotFileName('My shot {datetime}', 'png', WHEN), 'My shot 2027-01-01 08-30.png');
  assert.equal(screenshotFileName('screenshot', 'gif', WHEN), 'screenshot.gif');
  assert.equal(screenshotFileName('Work {date}', 'jpeg', WHEN), 'Work 2027-01-01.jpeg');
});

test('illegal characters, paths and typed extensions are sanitized', () => {
  assert.equal(sanitizeFileBase('a/b\\c:d*e?f"g<h>i|j'), 'a b c d e f g h i j');
  assert.equal(screenshotFileName('../../etc/passwd', 'png', WHEN), 'etc passwd.png');
  assert.equal(screenshotFileName('shot.png', 'jpg', WHEN), 'shot.jpg');
  assert.equal(sanitizeFileBase('...hidden...'), 'hidden');
  assert.equal(sanitizeFileBase('CON'), 'CON screenshot');
  assert.equal(sanitizeFileBase('x'.repeat(200)).length, 120);
});

test('empty or nonsense templates fall back to the default', () => {
  assert.equal(normalizeScreenshotNameTemplate(''), DEFAULT_SCREENSHOT_NAME);
  assert.equal(normalizeScreenshotNameTemplate('   '), DEFAULT_SCREENSHOT_NAME);
  assert.equal(normalizeScreenshotNameTemplate('///'), DEFAULT_SCREENSHOT_NAME);
  assert.equal(normalizeScreenshotNameTemplate(null), DEFAULT_SCREENSHOT_NAME);
  assert.equal(normalizeScreenshotNameTemplate('  My   screenshot  '), 'My screenshot');
});

test('settings normalize screenshot name and interface size', () => {
  const defaults = normalizeSettings({});
  assert.equal(defaults.screenshotNameTemplate, DEFAULT_SCREENSHOT_NAME);
  assert.equal(defaults.interfaceSize, 'normal');
  assert.equal(normalizeSettings({ interfaceSize: 'large' }).interfaceSize, 'large');
  assert.equal(normalizeSettings({ interfaceSize: 'compact' }).interfaceSize, 'compact');
  assert.equal(normalizeSettings({ interfaceSize: 'huge' }).interfaceSize, 'normal');
  assert.equal(normalizeSettings({ screenshotNameTemplate: '' }).screenshotNameTemplate, DEFAULT_SCREENSHOT_NAME);
});
