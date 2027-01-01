'use strict';

/**
 * Safe portable/profile mode switching helpers.
 *
 * Rules that keep a switch from losing data:
 * - Destination settings that already exist win key-by-key; current
 *   settings only fill keys the destination never set.
 * - A custom save folder that points outside the destination data
 *   folder is reset to the destination default instead of silently
 *   defeating portable mode (or dragging profile saves back into
 *   Pinloom-data after switching off).
 * - Saved pins merge: destination pins win, source pins are added,
 *   image files are never overwritten (a name clash with different
 *   bytes gets a renamed copy). Any copy failure throws so the
 *   caller can stop before the marker changes.
 * - Destination files are snapshotted before the switch and restored
 *   on failure, so a partial switch leaves the destination as it was.
 */

const fs = require('node:fs');
const path = require('node:path');
const { normalizeSettings } = require('./settings');
const { PinSessionStore, normalizeState } = require('./pin-session');

function isPathInside(child, parent) {
  if (!child || !parent) return false;
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function readJsonIfExists(filePath, fsImpl = fs) {
  try {
    return { exists: true, value: JSON.parse(fsImpl.readFileSync(filePath, 'utf8')) };
  } catch (error) {
    if (error && error.code === 'ENOENT') return { exists: false, value: null };
    throw error;
  }
}

/**
 * Merge settings for a mode switch.
 * destinationRaw is the parsed destination settings.json (or null when
 * the destination has none). Returns { settings, notes }.
 */
function mergeSettingsForSwitch({ current, destinationRaw, destinationDataDir, destinationMode }) {
  const notes = [];
  const destination = destinationRaw && typeof destinationRaw === 'object' ? destinationRaw : null;
  const merged = { ...(current || {}) };
  if (destination) {
    for (const key of Object.keys(destination)) {
      // Keys the destination explicitly saved are that folder's own
      // choices; never overwrite them with the source folder's.
      merged[key] = destination[key];
    }
    notes.push('Kept the settings already saved in the destination folder.');
  }
  const settings = normalizeSettings(merged);
  if (settings.saveFolder && !isPathInside(settings.saveFolder, destinationDataDir)) {
    // An absolute save folder outside the destination would keep
    // writing screenshots there after the switch, which defeats
    // portable mode (or keeps profile mode writing into
    // Pinloom-data). Reset to the destination default and say so.
    notes.push(destinationMode === 'portable'
      ? 'The custom save folder pointed outside Pinloom-data, so saves now use Pinloom-data/saves. Choose a folder again in Settings if you want a different one.'
      : 'The custom save folder pointed inside Pinloom-data, so saves now use the normal Pictures folder. Choose a folder again in Settings if you want a different one.');
    settings.saveFolder = '';
  }
  return { settings, notes };
}

function uniquePinFileName(wanted, taken, fsImpl, destinationDir) {
  const ext = path.extname(wanted);
  const stem = wanted.slice(0, wanted.length - ext.length);
  for (let counter = 2; counter < 1000; counter += 1) {
    const candidate = `${stem}-copy${counter}${ext}`;
    if (!taken.has(candidate) && !fsImpl.existsSync(path.join(destinationDir, candidate))) return candidate;
  }
  throw new Error(`Could not find a free pin image name for ${wanted}.`);
}

/**
 * Merge saved pins from one data folder into another without
 * overwriting anything. Throws on any read/copy failure so the
 * caller stops the switch before the marker changes.
 * Returns { copied, renamed }.
 */
function mergePinSessions(fromDataDir, toDataDir, fsImpl = fs) {
  const fromDir = path.join(fromDataDir, 'pins');
  const toDir = path.join(toDataDir, 'pins');
  if (path.resolve(fromDir) === path.resolve(toDir)) return { copied: 0, renamed: 0 };
  if (!fsImpl.existsSync(fromDir)) return { copied: 0, renamed: 0 };

  const source = new PinSessionStore({ dir: fromDir, fsImpl });
  const destination = new PinSessionStore({ dir: toDir, fsImpl });
  const sourceState = source.load();
  const destinationState = destination.load();
  if (!sourceState.pins.length) return { copied: 0, renamed: 0 };

  const destinationFiles = new Set(destinationState.pins.map((pin) => pin.file).filter(Boolean));
  const takenNames = new Set(destinationFiles);
  try {
    for (const name of fsImpl.readdirSync(toDir)) takenNames.add(name);
  } catch { /* destination pins folder may not exist yet */ }

  const mergedPins = destinationState.pins.slice();
  let copied = 0;
  let renamed = 0;

  for (const pin of sourceState.pins) {
    const record = { ...pin };
    if (record.file) {
      if (destinationFiles.has(record.file)) {
        // Same file already pinned in the destination; keep the
        // destination record, do not duplicate or overwrite.
        continue;
      }
      const sourceFile = path.join(fromDir, record.file);
      const bytes = fsImpl.readFileSync(sourceFile); // throws -> stop switch
      let targetName = record.file;
      const targetFile = path.join(toDir, targetName);
      if (fsImpl.existsSync(targetFile)) {
        const existing = fsImpl.readFileSync(targetFile);
        if (!existing.equals(bytes)) {
          targetName = uniquePinFileName(record.file, takenNames, fsImpl, toDir);
          renamed += 1;
        }
      }
      if (targetName !== record.file || !fsImpl.existsSync(targetFile)) {
        fsImpl.mkdirSync(toDir, { recursive: true });
        fsImpl.writeFileSync(path.join(toDir, targetName), bytes);
      }
      record.file = targetName;
      takenNames.add(targetName);
      destinationFiles.add(targetName);
    } else {
      // Text/html/color pin: skip exact duplicates already present.
      const duplicate = destinationState.pins.some((existing) => (
        existing.kind === record.kind
        && existing.text === record.text
        && existing.html === record.html
        && existing.color === record.color
        && JSON.stringify(existing.bounds) === JSON.stringify(record.bounds)
      ));
      if (duplicate) continue;
    }
    mergedPins.push(record);
    copied += 1;
  }

  if (copied > 0) {
    // prune:false — never delete destination pin images during a switch.
    destination.save({
      version: destinationState.version,
      pins: mergedPins,
      groupCounter: Math.max(destinationState.groupCounter || 0, sourceState.groupCounter || 0)
    }, { prune: false });
  }
  return { copied, renamed };
}

/** Snapshot files so a failed switch can restore the destination. */
function snapshotFiles(filePaths, fsImpl = fs) {
  return filePaths.map((filePath) => {
    try {
      return { filePath, exists: true, bytes: fsImpl.readFileSync(filePath) };
    } catch (error) {
      if (error && error.code === 'ENOENT') return { filePath, exists: false, bytes: null };
      throw error;
    }
  });
}

function restoreSnapshots(snapshots, fsImpl = fs) {
  const errors = [];
  for (const snapshot of snapshots || []) {
    try {
      if (snapshot.exists) {
        fsImpl.mkdirSync(path.dirname(snapshot.filePath), { recursive: true });
        fsImpl.writeFileSync(snapshot.filePath, snapshot.bytes);
      } else {
        fsImpl.rmSync(snapshot.filePath, { force: true });
      }
    } catch (error) {
      errors.push(`${snapshot.filePath}: ${error.message}`);
    }
  }
  return errors;
}

module.exports = {
  isPathInside,
  readJsonIfExists,
  mergeSettingsForSwitch,
  mergePinSessions,
  snapshotFiles,
  restoreSnapshots,
  // Re-exported for tests that build pin state fixtures.
  normalizeState
};
