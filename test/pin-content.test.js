'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const PinContent = require('../src/shared/pin-content');
const Gif = require('../src/shared/gif');

function solidGif(r, g, b, width = 3, height = 2) {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = 255;
  }
  return Buffer.from(Gif.encodeGif(rgba, width, height, { dither: false }));
}

function makeAnimatedGif(delayCs = 12) {
  const first = solidGif(255, 0, 0);
  const second = solidGif(0, 0, 255);
  const descriptor = first[10] & 0x80 ? 13 + 3 * (1 << ((first[10] & 7) + 1)) : 13;
  const loop = Buffer.from('21FF0B4E45545343415045322E300301000000', 'hex');
  const frameOne = first.subarray(0, first.length - 1);
  const frameTwo = second.subarray(descriptor, second.length - 1);
  const gce = Buffer.from([0x21, 0xf9, 0x04, 0x00, delayCs & 0xff, (delayCs >> 8) & 0xff, 0x00, 0x00]);
  return Buffer.concat([
    frameOne.subarray(0, descriptor),
    loop,
    frameOne.subarray(descriptor),
    gce,
    frameTwo,
    Buffer.from([0x3b])
  ]);
}

test('sanitizeRichText keeps safe formatting and removes active content', () => {
  const dirty = [
    '<h2 class="x" onclick="boom()">Title</h2>',
    '<p style="color:red">Hello <b>bold</b> <i>italic</i><script>window.__xss = 1;</script></p>',
    '<iframe src="https://example.com"></iframe>',
    '<a href="javascript:alert(1)">bad link</a>',
    '<a href="https://example.com/page?a=1&amp;b=2" target="_blank">good link</a>',
    '<img src="https://example.com/track.png" onerror="x()">',
    '<img src="data:image/png;base64,iVBORw0KGgo=" alt="dot" width="12" height="12">',
    '<style>body { display: none }</style>',
    '<svg><script>alert(1)</script></svg>',
    '<table><tr><td colspan="2" onclick="x()">cell</td></tr></table>',
    '<unknown>kept text</unknown>'
  ].join('');
  const clean = PinContent.sanitizeRichText(dirty);
  assert.match(clean, /<h2>Title<\/h2>/);
  assert.match(clean, /<b>bold<\/b>/);
  assert.match(clean, /<i>italic<\/i>/);
  assert.match(clean, /<a href="https:\/\/example\.com\/page\?a=1&amp;b=2" rel="noopener noreferrer nofollow">good link<\/a>/);
  assert.match(clean, /<img src="data:image\/png;base64,iVBORw0KGgo=" alt="dot" width="12" height="12">/);
  assert.match(clean, /<td colspan="2">cell<\/td>/);
  assert.match(clean, /kept text/);
  assert.doesNotMatch(clean, /script/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.doesNotMatch(clean, /onclick|onerror|style=|class=|target=/i);
  assert.doesNotMatch(clean, /example\.com\/track\.png/);
  assert.doesNotMatch(clean, /display:\s*none/);
  assert.doesNotMatch(clean, /<a[^>]*>bad link<\/a>/);
  assert.match(clean, /bad link/);
});

test('sanitizeRichText blocks encoded schemes, stray tags and remote images', () => {
  const encoded = PinContent.sanitizeRichText('<a href="java&#x73;cript:alert(1)">x</a><a href="  JaVaScRiPt:alert(2)">y</a>');
  assert.doesNotMatch(encoded, /href=/i);

  const stray = PinContent.sanitizeRichText('a < b and c > d <scr');
  assert.equal(stray, 'a &lt; b and c > d &lt;scr');

  const nested = PinContent.sanitizeRichText('<script><script>bad()</script>still bad</script>safe');
  assert.equal(nested, 'safe');

  const remote = PinContent.sanitizeRichText('<img src="//example.com/a.png"><img src="data:text/html;base64,PHNjcmlwdD4=">');
  assert.doesNotMatch(remote, /<img/i);
});

test('htmlToText produces readable previews and detects empty rich text', () => {
  const text = PinContent.htmlToText('<h2>Title</h2><p>Hello&nbsp;<b>bold</b> &amp; more</p><ul><li>One</li><li>Two</li></ul>');
  assert.equal(text, 'Title\nHello bold & more\nOne\nTwo');
  assert.equal(PinContent.hasRichTextContent('<p><br></p>'), false);
  assert.equal(PinContent.hasRichTextContent('<script>alert(1)</script>'), false);
  assert.equal(PinContent.hasRichTextContent('<img src="data:image/png;base64,AAAA">'), true);
  assert.equal(PinContent.hasRichTextContent('<p>Hi</p>'), true);
});

test('text pins normalize, truncate and size sensibly', () => {
  const normalized = PinContent.normalizeTextPin('  first\r\nsecond\u0000  \r\n');
  assert.equal(normalized, '  first\nsecond');
  const long = 'x'.repeat(PinContent.MAX_TEXT + 50);
  const cut = PinContent.normalizeTextPin(long);
  assert.equal(cut.length, PinContent.MAX_TEXT + 1);
  assert.ok(cut.endsWith('…'));

  const short = PinContent.estimateTextPinSize('Hello', 'text');
  const wide = PinContent.estimateTextPinSize('A much longer line of pasted text that keeps going', 'text');
  assert.ok(short.width >= 180 && short.width <= 460);
  assert.ok(wide.width >= short.width);
  assert.ok(short.height >= 84 && short.height <= 520);
  assert.ok(wide.height <= 520);
  assert.ok(Math.abs(short.aspect - short.width / short.height) < 1e-9);
  const html = PinContent.estimateTextPinSize('Title\nBody', 'html');
  assert.ok(html.width >= 220);
  assert.equal(PinContent.makePinTitle('text', '  first   line\nsecond'), 'Pinloom — first line second');
  assert.equal(PinContent.makePinTitle('gif', ''), 'Pinloom — GIF pin');
  assert.equal(PinContent.textPreview('abcdef', 4), 'abc…');
});

test('parseGifInfo reads static and animated GIF headers and frame counts', () => {
  const still = PinContent.parseGifInfo(solidGif(255, 0, 0, 3, 2));
  assert.deepEqual({ width: still.width, height: still.height, frames: still.frames, animated: still.animated }, { width: 3, height: 2, frames: 1, animated: false });
  assert.equal(still.version, 'GIF89a');

  const animated = PinContent.parseGifInfo(makeAnimatedGif());
  assert.deepEqual({ width: animated.width, height: animated.height, frames: animated.frames, animated: animated.animated }, { width: 3, height: 2, frames: 2, animated: true });

  assert.equal(PinContent.parseGifInfo(Buffer.from('not a gif at all')), null);
  assert.equal(PinContent.parseGifInfo(Buffer.from('GIF89a')), null);
  assert.equal(PinContent.parseGifInfo(null), null);
});

test('parseFilePathInput accepts local image paths and file URIs only', () => {
  assert.equal(PinContent.parseFilePathInput('/tmp/shot.png'), '/tmp/shot.png');
  assert.equal(PinContent.parseFilePathInput('  C:\\Users\\me\\clip.GIF  '), 'C:\\Users\\me\\clip.GIF');
  assert.equal(PinContent.parseFilePathInput('file:///tmp/anim.gif'), '/tmp/anim.gif');
  assert.equal(PinContent.parseFilePathInput('file:///C:/tmp/anim.gif'), 'C:/tmp/anim.gif');
  assert.equal(PinContent.parseFilePathInput('file:///tmp/my%20clip%20shot.webp'), '/tmp/my clip shot.webp');
  assert.equal(PinContent.parseFilePathInput('https://example.com/cat.gif'), null);
  assert.equal(PinContent.parseFilePathInput('/tmp/notes.txt'), null);
  assert.equal(PinContent.parseFilePathInput('/tmp/one.png\n/tmp/two.png'), null);
  assert.equal(PinContent.parseFilePathInput(''), null);
});

test('planPaste uses a stable priority order', () => {
  assert.equal(PinContent.planPaste({ hasGif: true, hasImage: true, isColor: true, isImagePath: true, hasRichText: true, hasText: true }), 'gif');
  assert.equal(PinContent.planPaste({ hasImage: true, isColor: true, isImagePath: true, hasRichText: true, hasText: true }), 'image');
  assert.equal(PinContent.planPaste({ isColor: true, isImagePath: true, hasRichText: true, hasText: true }), 'color');
  assert.equal(PinContent.planPaste({ isImagePath: true, hasRichText: true, hasText: true }), 'path');
  assert.equal(PinContent.planPaste({ hasRichText: true, hasText: true }), 'html');
  assert.equal(PinContent.planPaste({ hasText: true }), 'text');
  assert.equal(PinContent.planPaste({}), 'none');
});

test('sanitizeRichText closes self-closed anchors, first href wins, cap holds', () => {
  assert.equal(PinContent.sanitizeRichText('<a href="https://example.com"/>after'), '<a href="https://example.com" rel="noopener noreferrer nofollow"></a>after');
  assert.ok(!PinContent.sanitizeRichText('<a href="javascript:alert(1)" href="https://example.com">x</a>').includes('href='));
  assert.ok(PinContent.sanitizeRichText('x'.repeat(130000)).length <= 120000);
  assert.equal(PinContent.parseFilePathInput('"C:\\Users\\me\\clip.png"'), 'C:\\Users\\me\\clip.png');
  assert.equal(PinContent.parseFilePathInput('file://server/share/a.png'), null);
});
