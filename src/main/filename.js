'use strict';

// Default screenshot file names. Haidar asked for the word
// "screenshot" in the name by default, changeable in Settings.
// Template tokens: {date} -> 2027-01-01, {time} -> 08-30,
// {datetime} -> 2027-01-01 08-30. Everything else is literal text.

const DEFAULT_SCREENSHOT_NAME = 'Pinloom screenshot {date} {time}';
const MAX_NAME_LENGTH = 120;
const IMAGE_EXTENSIONS = Object.freeze(['png', 'jpg', 'jpeg', 'webp', 'gif']);
// Windows reserved device names cannot be a whole file name.
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function sanitizeFileBase(value) {
  if (typeof value !== 'string') return '';
  let name = value
    // Path separators and characters Windows/macOS reject in names.
    .replace(/[<>:\"/\\|?*\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    // A trailing dot/space is silently dropped by Windows; leading
    // dots would make a hidden file on macOS/Linux.
    .replace(/^[. ]+/, '')
    .replace(/[. ]+$/, '');
  // Drop a typed image extension; the real format adds its own.
  const extMatch = name.match(/\.([a-z0-9]{2,5})$/i);
  if (extMatch && IMAGE_EXTENSIONS.includes(extMatch[1].toLowerCase())) {
    name = name.slice(0, -extMatch[0].length).replace(/[. ]+$/, '');
  }
  if (name.length > MAX_NAME_LENGTH) name = name.slice(0, MAX_NAME_LENGTH).replace(/[. ]+$/, '');
  if (RESERVED.test(name)) name = `${name} screenshot`;
  return name;
}

function normalizeScreenshotNameTemplate(value) {
  if (typeof value !== 'string') return DEFAULT_SCREENSHOT_NAME;
  const trimmed = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  // Empty (or only illegal characters) falls back to the default so a
  // save dialog never opens with a blank/nonsense name.
  if (!sanitizeFileBase(trimmed.replace(/\{(date|time|datetime)\}/g, 'x'))) {
    return DEFAULT_SCREENSHOT_NAME;
  }
  return trimmed.slice(0, MAX_NAME_LENGTH);
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function screenshotFileName(template, extension = 'png', date = new Date()) {
  const ext = IMAGE_EXTENSIONS.includes(String(extension).toLowerCase())
    ? String(extension).toLowerCase()
    : 'png';
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}-${pad(date.getMinutes())}`;
  const filled = normalizeScreenshotNameTemplate(template)
    .replace(/\{datetime\}/g, `${day} ${time}`)
    .replace(/\{date\}/g, day)
    .replace(/\{time\}/g, time);
  const base = sanitizeFileBase(filled) || sanitizeFileBase(DEFAULT_SCREENSHOT_NAME.replace('{date}', day).replace('{time}', time));
  return `${base}.${ext}`;
}

module.exports = {
  DEFAULT_SCREENSHOT_NAME,
  MAX_NAME_LENGTH,
  sanitizeFileBase,
  normalizeScreenshotNameTemplate,
  screenshotFileName
};
