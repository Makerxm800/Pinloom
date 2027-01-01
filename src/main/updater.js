'use strict';

/**
 * Stable-release updater for Pinloom.
 *
 * Network access happens only when the user presses "Check for updates" or
 * "Download update" in Settings. The release source is the public GitHub
 * Releases API for this repository. This module has no Electron dependency, so
 * the full check/download flow is unit-tested with an injected fetch.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const REPO_OWNER = 'Makerxm800';
const REPO_NAME = 'Pinloom';
const RELEASES_API_URL = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`;
const RELEASES_PAGE_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases`;
const RELEASE_DOWNLOAD_PREFIX = `/${REPO_OWNER}/${REPO_NAME}/releases/download/`;
const CHECK_TIMEOUT_MS = 15000;
const NOTES_LIMIT = 4000;

function normalizeVersion(input) {
  if (typeof input !== 'string') return null;
  const match = input.trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (![major, minor, patch].every(Number.isSafeInteger)) return null;
  return { major, minor, patch, normalized: `${major}.${minor}.${patch}` };
}

function compareVersions(a, b) {
  const left = normalizeVersion(a);
  const right = normalizeVersion(b);
  if (!left || !right) throw new TypeError('compareVersions needs two versions like 1.2.3');
  if (left.major !== right.major) return left.major > right.major ? 1 : -1;
  if (left.minor !== right.minor) return left.minor > right.minor ? 1 : -1;
  if (left.patch !== right.patch) return left.patch > right.patch ? 1 : -1;
  return 0;
}

function isTrustedAssetUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    return parsed.protocol === 'https:'
      && parsed.hostname === 'github.com'
      && parsed.pathname.startsWith(RELEASE_DOWNLOAD_PREFIX);
  } catch {
    return false;
  }
}

function sanitizeFileName(name) {
  if (typeof name !== 'string') return null;
  const base = path.basename(name).replace(/[^A-Za-z0-9._-]+/g, '_');
  if (!base || base === '.' || base === '..' || base.startsWith('.')) return null;
  return base;
}

function sanitizeDigest(digest) {
  if (typeof digest !== 'string') return null;
  const match = digest.trim().match(/^sha256:([0-9a-f]{64})$/i);
  return match ? `sha256:${match[1].toLowerCase()}` : null;
}

function normalizeAsset(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = sanitizeFileName(raw.name);
  const url = typeof raw.browser_download_url === 'string' ? raw.browser_download_url : raw.url;
  if (!name || typeof url !== 'string') return null;
  const size = Number(raw.size);
  return {
    name,
    url,
    size: Number.isFinite(size) && size > 0 ? Math.round(size) : 0,
    digest: sanitizeDigest(raw.digest)
  };
}

function parseRelease(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.draft === true || raw.prerelease === true) return null;
  const version = normalizeVersion(raw.tag_name);
  if (!version) return null;
  const assets = Array.isArray(raw.assets) ? raw.assets.map(normalizeAsset).filter(Boolean) : [];
  const htmlUrl = typeof raw.html_url === 'string' && raw.html_url.startsWith(`${RELEASES_PAGE_URL}/`)
    ? raw.html_url
    : RELEASES_PAGE_URL;
  return {
    tag: String(raw.tag_name),
    version: version.normalized,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `Pinloom ${version.normalized}`,
    notes: typeof raw.body === 'string' ? raw.body.slice(0, NOTES_LIMIT) : '',
    publishedAt: typeof raw.published_at === 'string' ? raw.published_at : null,
    htmlUrl,
    assets
  };
}

function pickAsset(assets, { platform = process.platform, arch = process.arch, portable = false, appImage = false } = {}) {
  const usable = (Array.isArray(assets) ? assets : []).filter((asset) => asset && isTrustedAssetUrl(asset.url));
  const pick = (pattern) => usable.find((asset) => pattern.test(asset.name)) || null;
  const pageHint = `Open ${RELEASES_PAGE_URL} to download a build for this computer manually.`;
  let asset = null;
  let installKind = 'unsupported';
  let reason = null;

  if (platform === 'win32') {
    if (arch !== 'x64') {
      reason = `No update file is published for Windows ${arch}. ${pageHint}`;
    } else {
      const setupPattern = /^Pinloom-Setup-\d+\.\d+\.\d+-x64\.exe$/i;
      const portablePattern = /^Pinloom-Portable-\d+\.\d+\.\d+-x64\.exe$/i;
      // Match the update to how this copy runs, with no silent
      // cross-over: a portable copy is never converted into an
      // installed copy by the Setup installer, and an installed copy
      // is never swapped for the portable exe.
      asset = portable ? pick(portablePattern) : pick(setupPattern);
      if (asset) installKind = portable ? 'portable-relaunch' : 'windows-installer';
      else if (portable) reason = `This is a portable copy, and the release has no Windows x64 portable exe, so Pinloom will not install the Setup build over it. ${pageHint}`;
      else reason = `The release has no Windows x64 installer for this installed copy. ${pageHint}`;
    }
  } else if (platform === 'darwin') {
    if (arch !== 'arm64' && arch !== 'x64') {
      reason = `No update file is published for macOS ${arch}. ${pageHint}`;
    } else {
      asset = pick(new RegExp(`^Pinloom-\\d+\\.\\d+\\.\\d+-mac-${arch}\\.dmg$`, 'i'));
      if (asset) installKind = 'macos-dmg';
      else reason = `The release has no macOS ${arch} disk image. ${pageHint}`;
    }
  } else if (platform === 'linux') {
    if (arch !== 'x64') {
      reason = `No update file is published for Linux ${arch}. ${pageHint}`;
    } else {
      // electron-builder names AppImage files with x86_64 and tar.gz files with x64.
      asset = pick(/^Pinloom-\d+\.\d+\.\d+-linux-(?:x64|x86_64)\.AppImage$/i);
      if (asset) installKind = appImage ? 'appimage-replace' : 'reveal-file';
      else {
        asset = pick(/^Pinloom-\d+\.\d+\.\d+-linux-(?:x64|x86_64)\.tar\.gz$/i);
        if (asset) installKind = 'reveal-file';
        else reason = `The release has no Linux x64 download. ${pageHint}`;
      }
    }
  } else {
    reason = `Pinloom cannot update itself on ${platform}. ${pageHint}`;
  }

  if (!asset) return { asset: null, installKind: 'unsupported', reason };
  return { asset, installKind, reason: null };
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let amount = value;
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) {
    amount /= 1024;
    index += 1;
  }
  const rounded = amount >= 100 || index === 0 ? Math.round(amount) : Math.round(amount * 10) / 10;
  return `${rounded} ${units[index]}`;
}

function publicRelease(release) {
  return {
    tag: release.tag,
    version: release.version,
    name: release.name,
    htmlUrl: release.htmlUrl,
    publishedAt: release.publishedAt
  };
}

class UpdateService {
  constructor({
    currentVersion,
    apiUrl = RELEASES_API_URL,
    platform = process.platform,
    arch = process.arch,
    portable = false,
    appImage = false,
    updatesDir,
    fetchImpl = globalThis.fetch,
    fsImpl = fs,
    onProgress = () => {}
  }) {
    this.currentVersion = normalizeVersion(currentVersion)?.normalized || String(currentVersion);
    this.apiUrl = apiUrl;
    this.platform = platform;
    this.arch = arch;
    this.portable = Boolean(portable);
    this.appImage = Boolean(appImage);
    this.updatesDir = updatesDir;
    this.fetchImpl = fetchImpl;
    this.fs = fsImpl;
    this.onProgress = typeof onProgress === 'function' ? onProgress : () => {};
    this.lastCheck = null;
    this.activeDownload = null;
    this.downloaded = null;
  }

  async check() {
    if (this.activeDownload) return { ok: false, error: 'An update is already downloading. Wait for it to finish or cancel it.' };
    if (typeof this.fetchImpl !== 'function') return { ok: false, error: 'This build cannot check for updates.' };
    // Keep an already-downloaded update if this re-check fails (offline,
    // rate limit, bad reply). It is only cleared below after a successful
    // check proves it is no longer the latest available update.

    let response;
    try {
      const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(CHECK_TIMEOUT_MS)
        : undefined;
      response = await this.fetchImpl(this.apiUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Pinloom/${this.currentVersion}`,
          'Cache-Control': 'no-cache'
        },
        signal
      });
    } catch (error) {
      if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        return { ok: false, error: 'GitHub took too long to answer. Check your connection and try again.' };
      }
      return { ok: false, error: 'Could not reach GitHub. Check your internet connection and try again.' };
    }

    if (response.status === 404) {
      this.lastCheck = null;
      this.downloaded = null;
      return { ok: true, noRelease: true, currentVersion: this.currentVersion, latestVersion: null, updateAvailable: false };
    }
    if (response.status === 403 || response.status === 429) {
      return { ok: false, error: 'GitHub did not allow the update check right now (rate limit). Try again in a few minutes.' };
    }
    if (!response.ok) {
      return { ok: false, error: `GitHub returned HTTP ${response.status} while checking for updates. Try again later.` };
    }

    let raw;
    try {
      raw = await response.json();
    } catch {
      return { ok: false, error: 'GitHub sent a reply Pinloom could not read. Try again later.' };
    }
    const release = parseRelease(raw);
    if (!release) {
      return { ok: false, error: 'The latest GitHub release is not a stable version that Pinloom can use. Try again when a stable release is published.' };
    }

    const updateAvailable = compareVersions(release.version, this.currentVersion) > 0;
    const selection = updateAvailable
      ? pickAsset(release.assets, { platform: this.platform, arch: this.arch, portable: this.portable, appImage: this.appImage })
      : { asset: null, installKind: 'none', reason: null };
    if (!updateAvailable || !this.downloaded || this.downloaded.version !== release.version) {
      this.downloaded = null;
    }
    this.lastCheck = {
      latestVersion: release.version,
      release,
      updateAvailable,
      asset: selection.asset,
      installKind: selection.installKind,
      unsupportedReason: selection.reason
    };

    return {
      ok: true,
      noRelease: false,
      currentVersion: this.currentVersion,
      latestVersion: release.version,
      updateAvailable,
      release: publicRelease(release),
      asset: selection.asset
        ? { name: selection.asset.name, size: selection.asset.size, digest: selection.asset.digest }
        : null,
      installKind: selection.installKind,
      unsupportedReason: selection.reason
    };
  }

  async download() {
    if (this.activeDownload) return { ok: false, error: 'An update is already downloading.' };
    const check = this.lastCheck;
    if (!check || !check.updateAvailable || !check.asset) {
      return { ok: false, error: 'There is no update ready to download. Check for updates first.' };
    }
    const asset = check.asset;
    if (!isTrustedAssetUrl(asset.url)) return { ok: false, error: 'The update file is not hosted on the official Pinloom GitHub release.' };
    const fileName = sanitizeFileName(asset.name);
    if (!fileName) return { ok: false, error: 'The update file has an unsafe name.' };
    if (typeof this.fetchImpl !== 'function') return { ok: false, error: 'This build cannot download updates.' };

    const target = path.join(this.updatesDir, fileName);
    const partial = `${target}.download`;
    try {
      this.fs.mkdirSync(this.updatesDir, { recursive: true });
      this.fs.rmSync(partial, { force: true });
    } catch (error) {
      return { ok: false, error: `Could not open the updates folder: ${error.message}` };
    }

    const controller = new AbortController();
    const activeDownload = { controller, target, partial, fileName };
    this.activeDownload = activeDownload;
    this.downloaded = null;
    const emit = (progress) => {
      try { this.onProgress(progress); } catch { /* progress listeners must not break a download */ }
    };
    emit({ phase: 'downloading', received: 0, total: asset.size || 0, percent: asset.size ? 0 : null, fileName });

    try {
      const response = await this.fetchImpl(asset.url, {
        headers: { Accept: 'application/octet-stream', 'User-Agent': `Pinloom/${this.currentVersion}` },
        redirect: 'follow',
        signal: controller.signal
      });
      if (!response.ok || !response.body) throw new Error(`GitHub returned HTTP ${response.status} for the update file.`);

      const headerTotal = Number(response.headers && typeof response.headers.get === 'function' ? response.headers.get('content-length') : 0);
      const total = asset.size || (Number.isFinite(headerTotal) && headerTotal > 0 ? headerTotal : 0);
      const hash = crypto.createHash('sha256');
      let received = 0;
      let lastProgressAt = 0;
      let lastPercent = -1;
      const counter = new Transform({
        transform(chunk, _encoding, callback) {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          received += buffer.length;
          hash.update(buffer);
          const now = Date.now();
          if (now - lastProgressAt >= 80) {
            lastProgressAt = now;
            const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null;
            if (percent !== lastPercent) {
              lastPercent = percent;
              emit({ phase: 'downloading', received, total, percent, fileName });
            }
          }
          callback(null, buffer);
        }
      });

      await pipeline(Readable.fromWeb(response.body), counter, this.fs.createWriteStream(partial), { signal: controller.signal });

      if (total > 0 && received !== total) {
        throw new Error(`The update download was incomplete (${received} of ${total} bytes).`);
      }
      const digest = hash.digest('hex');
      if (asset.digest) {
        const expected = asset.digest.slice('sha256:'.length).toLowerCase();
        if (digest !== expected) {
          throw new Error('The update file did not match the checksum published on GitHub. The download was deleted.');
        }
      }

      this.fs.rmSync(target, { force: true });
      this.fs.renameSync(partial, target);
      if (this.activeDownload === activeDownload) this.activeDownload = null;
      const downloaded = {
        filePath: target,
        fileName,
        version: check.latestVersion,
        installKind: check.installKind,
        size: received,
        verified: Boolean(asset.digest)
      };
      this.downloaded = downloaded;
      emit({ phase: 'done', received, total: total || received, percent: 100, fileName, verified: downloaded.verified });
      return { ok: true, ...downloaded };
    } catch (error) {
      try { this.fs.rmSync(partial, { force: true }); } catch { /* ignore */ }
      const canceled = controller.signal.aborted
        || Boolean(error && (error.name === 'AbortError' || error.code === 'ABORT_ERR' || error.code === 'ERR_STREAM_PREMATURE_CLOSE'));
      if (this.activeDownload === activeDownload) this.activeDownload = null;
      if (canceled) {
        emit({ phase: 'canceled', fileName });
        return { ok: false, canceled: true };
      }
      emit({ phase: 'error', fileName, message: error.message });
      return { ok: false, error: `Could not download the update: ${error.message}` };
    }
  }

  cancel() {
    if (!this.activeDownload) return false;
    this.activeDownload.controller.abort();
    return true;
  }

  getDownloaded() {
    return this.downloaded ? { ...this.downloaded } : null;
  }
}

module.exports = {
  REPO_OWNER,
  REPO_NAME,
  RELEASES_API_URL,
  RELEASES_PAGE_URL,
  CHECK_TIMEOUT_MS,
  normalizeVersion,
  compareVersions,
  isTrustedAssetUrl,
  sanitizeFileName,
  sanitizeDigest,
  parseRelease,
  pickAsset,
  formatBytes,
  UpdateService
};
