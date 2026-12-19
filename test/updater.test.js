'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const {
  RELEASES_API_URL,
  normalizeVersion,
  compareVersions,
  isTrustedAssetUrl,
  sanitizeFileName,
  sanitizeDigest,
  parseRelease,
  pickAsset,
  formatBytes,
  UpdateService
} = require('../src/main/updater');

const ASSET_BASE = 'https://github.com/Makerxm800/Pinloom/releases/download/v1.2.0/';
const PAYLOAD = Buffer.from('\x89PNG\r\n\x1a\n this is a fake update payload '.repeat(40));

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function releasePayload(overrides = {}) {
  return {
    tag_name: 'v1.2.0',
    name: 'Pinloom v1.2.0',
    body: 'Stable release notes.',
    html_url: 'https://github.com/Makerxm800/Pinloom/releases/tag/v1.2.0',
    published_at: '2026-12-20T10:00:00Z',
    draft: false,
    prerelease: false,
    assets: [
      { name: 'Pinloom-Setup-1.2.0-x64.exe', browser_download_url: `${ASSET_BASE}Pinloom-Setup-1.2.0-x64.exe`, size: 1000, digest: `sha256:${'a'.repeat(64)}` },
      { name: 'Pinloom-Portable-1.2.0-x64.exe', browser_download_url: `${ASSET_BASE}Pinloom-Portable-1.2.0-x64.exe`, size: 900 },
      { name: 'Pinloom-1.2.0-mac-x64.dmg', browser_download_url: `${ASSET_BASE}Pinloom-1.2.0-mac-x64.dmg`, size: 800 },
      { name: 'Pinloom-1.2.0-mac-arm64.dmg', browser_download_url: `${ASSET_BASE}Pinloom-1.2.0-mac-arm64.dmg`, size: 700 },
      { name: 'Pinloom-1.2.0-linux-x86_64.AppImage', browser_download_url: `${ASSET_BASE}Pinloom-1.2.0-linux-x86_64.AppImage`, size: 600 },
      { name: 'Pinloom-1.2.0-linux-x64.tar.gz', browser_download_url: `${ASSET_BASE}Pinloom-1.2.0-linux-x64.tar.gz`, size: 500 }
    ],
    ...overrides
  };
}

function tempUpdatesDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinloom-updates-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('normalizeVersion accepts stable semantic versions and rejects other tags', () => {
  assert.deepEqual(normalizeVersion('v1.2.3'), { major: 1, minor: 2, patch: 3, normalized: '1.2.3' });
  assert.deepEqual(normalizeVersion('0.0.0'), { major: 0, minor: 0, patch: 0, normalized: '0.0.0' });
  assert.equal(normalizeVersion('1.2'), null);
  assert.equal(normalizeVersion('v1.2.3-beta.1'), null);
  assert.equal(normalizeVersion('latest'), null);
  assert.equal(normalizeVersion(null), null);
});

test('compareVersions orders versions numerically and rejects invalid input', () => {
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('v1.2.0', '1.1.9'), 1);
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('2.0.0', '10.0.0'), -1);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
  assert.throws(() => compareVersions('1.0', '1.0.0'), /two versions/);
});

test('isTrustedAssetUrl accepts only Pinloom release downloads on github.com', () => {
  assert.equal(isTrustedAssetUrl(`${ASSET_BASE}Pinloom-Setup-1.2.0-x64.exe`), true);
  assert.equal(isTrustedAssetUrl('http://github.com/Makerxm800/Pinloom/releases/download/v1.2.0/a.exe'), false);
  assert.equal(isTrustedAssetUrl('https://github.com/someone/Pinloom/releases/download/v1.2.0/a.exe'), false);
  assert.equal(isTrustedAssetUrl('https://github.com/Makerxm800/Pinloom/releases/tag/v1.2.0'), false);
  assert.equal(isTrustedAssetUrl('https://github.com.evil.example/Makerxm800/Pinloom/releases/download/v1/a.exe'), false);
  assert.equal(isTrustedAssetUrl('https://objects.githubusercontent.com/whatever'), false);
  assert.equal(isTrustedAssetUrl('not a url'), false);
  assert.equal(isTrustedAssetUrl(null), false);
});

test('sanitizeFileName and sanitizeDigest reject unsafe values', () => {
  assert.equal(sanitizeFileName('Pinloom-Setup-1.2.0-x64.exe'), 'Pinloom-Setup-1.2.0-x64.exe');
  assert.equal(sanitizeFileName('../../evil file.exe'), 'evil_file.exe');
  assert.equal(sanitizeFileName('.hidden'), null);
  assert.equal(sanitizeFileName(''), null);
  assert.equal(sanitizeFileName(null), null);
  assert.equal(sanitizeDigest(`sha256:${'A'.repeat(64)}`), `sha256:${'a'.repeat(64)}`);
  assert.equal(sanitizeDigest('md5:abc'), null);
  assert.equal(sanitizeDigest(null), null);
});

test('parseRelease rejects drafts, prereleases and invalid tags, and normalizes valid releases', () => {
  assert.equal(parseRelease(null), null);
  assert.equal(parseRelease(releasePayload({ draft: true })), null);
  assert.equal(parseRelease(releasePayload({ prerelease: true })), null);
  assert.equal(parseRelease(releasePayload({ tag_name: 'v1.2.0-beta.1' })), null);

  const release = parseRelease(releasePayload({ html_url: 'https://evil.example/release' }));
  assert.equal(release.version, '1.2.0');
  assert.equal(release.tag, 'v1.2.0');
  assert.equal(release.name, 'Pinloom v1.2.0');
  assert.equal(release.notes, 'Stable release notes.');
  assert.equal(release.htmlUrl, 'https://github.com/Makerxm800/Pinloom/releases');
  assert.equal(release.assets.length, 6);
  assert.equal(release.assets[0].digest, `sha256:${'a'.repeat(64)}`);
  assert.equal(release.assets[1].digest, null);
  assert.equal(release.assets[0].browser_download_url, undefined);

  const untrusted = releasePayload({
    assets: [{ name: 'Pinloom-Setup-1.2.0-x64.exe', browser_download_url: 'https://evil.example/file.exe', size: 10 }]
  });
  assert.deepEqual(parseRelease(untrusted).assets[0].url, 'https://evil.example/file.exe');
});

test('parseRelease drops malformed assets and sanitizes names', () => {
  const release = parseRelease(releasePayload({
    assets: [
      null,
      { name: '../Pinloom-Setup-1.2.0-x64.exe', browser_download_url: `${ASSET_BASE}Pinloom-Setup-1.2.0-x64.exe` },
      { name: 'no-url.exe' },
      { name: '', browser_download_url: `${ASSET_BASE}x.exe` }
    ]
  }));
  assert.deepEqual(release.assets.map((asset) => asset.name), ['Pinloom-Setup-1.2.0-x64.exe']);
});

test('pickAsset selects the installer or portable exe on Windows x64', () => {
  const assets = parseRelease(releasePayload()).assets;
  const installed = pickAsset(assets, { platform: 'win32', arch: 'x64', portable: false });
  assert.equal(installed.asset.name, 'Pinloom-Setup-1.2.0-x64.exe');
  assert.equal(installed.installKind, 'windows-installer');

  const portable = pickAsset(assets, { platform: 'win32', arch: 'x64', portable: true });
  assert.equal(portable.asset.name, 'Pinloom-Portable-1.2.0-x64.exe');
  assert.equal(portable.installKind, 'portable-relaunch');

  const unsupported = pickAsset(assets, { platform: 'win32', arch: 'arm64', portable: false });
  assert.equal(unsupported.asset, null);
  assert.equal(unsupported.installKind, 'unsupported');
  assert.match(unsupported.reason, /Windows arm64/);
});

test('pickAsset selects the right macOS disk image', () => {
  const assets = parseRelease(releasePayload()).assets;
  const intel = pickAsset(assets, { platform: 'darwin', arch: 'x64' });
  assert.equal(intel.asset.name, 'Pinloom-1.2.0-mac-x64.dmg');
  assert.equal(intel.installKind, 'macos-dmg');

  const apple = pickAsset(assets, { platform: 'darwin', arch: 'arm64' });
  assert.equal(apple.asset.name, 'Pinloom-1.2.0-mac-arm64.dmg');
  assert.equal(apple.installKind, 'macos-dmg');

  const other = pickAsset(assets, { platform: 'darwin', arch: 'ia32' });
  assert.equal(other.installKind, 'unsupported');
  assert.match(other.reason, /macOS ia32/);
});

test('pickAsset selects AppImage or tar.gz on Linux and marks AppImage replacement', () => {
  const assets = parseRelease(releasePayload()).assets;
  const appImage = pickAsset(assets, { platform: 'linux', arch: 'x64', appImage: true });
  assert.equal(appImage.asset.name, 'Pinloom-1.2.0-linux-x86_64.AppImage');
  assert.equal(appImage.installKind, 'appimage-replace');

  const notAppImage = pickAsset(assets, { platform: 'linux', arch: 'x64', appImage: false });
  assert.equal(notAppImage.asset.name, 'Pinloom-1.2.0-linux-x86_64.AppImage');
  assert.equal(notAppImage.installKind, 'reveal-file');

  const tarOnly = pickAsset(
    assets.filter((asset) => !asset.name.endsWith('.AppImage')),
    { platform: 'linux', arch: 'x64', appImage: true }
  );
  assert.equal(tarOnly.asset.name, 'Pinloom-1.2.0-linux-x64.tar.gz');
  assert.equal(tarOnly.installKind, 'reveal-file');

  const legacyName = pickAsset(
    [{ name: 'Pinloom-1.2.0-linux-x64.AppImage', url: `${ASSET_BASE}Pinloom-1.2.0-linux-x64.AppImage` }],
    { platform: 'linux', arch: 'x64', appImage: true }
  );
  assert.equal(legacyName.asset.name, 'Pinloom-1.2.0-linux-x64.AppImage');
  assert.equal(legacyName.installKind, 'appimage-replace');

  const arm = pickAsset(assets, { platform: 'linux', arch: 'arm64' });
  assert.equal(arm.installKind, 'unsupported');
});

test('pickAsset ignores assets that are not hosted on this repository', () => {
  const assets = [{
    name: 'Pinloom-1.2.0-linux-x86_64.AppImage',
    url: 'https://evil.example/Pinloom-1.2.0-linux-x86_64.AppImage',
    size: 10,
    digest: null
  }];
  const result = pickAsset(assets, { platform: 'linux', arch: 'x64', appImage: true });
  assert.equal(result.asset, null);
  assert.equal(result.installKind, 'unsupported');
});

test('formatBytes gives short file sizes', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(12 * 1024 * 1024), '12 MB');
  assert.equal(formatBytes('bad'), '0 B');
});

function makeService(t, fetchImpl, overrides = {}) {
  const updatesDir = tempUpdatesDir(t);
  const service = new UpdateService({
    currentVersion: '1.0.0',
    updatesDir,
    fetchImpl,
    platform: 'win32',
    arch: 'x64',
    portable: false,
    appImage: false,
    ...overrides
  });
  return { service, updatesDir };
}

test('check finds a newer stable release and selects the installer', async (t) => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return jsonResponse(releasePayload());
  };
  const { service } = makeService(t, fetchImpl);
  const result = await service.check();
  assert.equal(result.ok, true);
  assert.equal(result.updateAvailable, true);
  assert.equal(result.currentVersion, '1.0.0');
  assert.equal(result.latestVersion, '1.2.0');
  assert.equal(result.asset.name, 'Pinloom-Setup-1.2.0-x64.exe');
  assert.equal(result.asset.size, 1000);
  assert.equal(result.asset.url, undefined, 'the API URL stays in the main process');
  assert.equal(result.asset.digest, `sha256:${'a'.repeat(64)}`);
  assert.equal(result.installKind, 'windows-installer');
  assert.equal(result.release.htmlUrl, 'https://github.com/Makerxm800/Pinloom/releases/tag/v1.2.0');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, RELEASES_API_URL);
  assert.equal(calls[0].options.headers.Accept, 'application/vnd.github+json');
  assert.equal(calls[0].options.headers['User-Agent'], 'Pinloom/1.0.0');
});

test('check reports up to date when the latest release is not newer', async (t) => {
  const same = makeService(t, async () => jsonResponse(releasePayload({ tag_name: 'v1.0.0', name: 'Pinloom v1.0.0' }))).service;
  const result = await same.check();
  assert.equal(result.ok, true);
  assert.equal(result.updateAvailable, false);
  assert.equal(result.latestVersion, '1.0.0');
  assert.equal(result.asset, null);
  assert.equal(result.installKind, 'none');

  const older = makeService(t, async () => jsonResponse(releasePayload({ tag_name: 'v0.9.9' }))).service;
  const olderResult = await older.check();
  assert.equal(olderResult.updateAvailable, false);
});

test('check reports that no stable release exists yet', async (t) => {
  const { service } = makeService(t, async () => jsonResponse({ message: 'Not Found' }, 404));
  const result = await service.check();
  assert.deepEqual(result, { ok: true, noRelease: true, currentVersion: '1.0.0', latestVersion: null, updateAvailable: false });
  assert.equal(service.lastCheck, null);
});

test('check turns API, rate-limit, timeout and parse failures into clear messages', async (t) => {
  const rateLimited = makeService(t, async () => jsonResponse({ message: 'rate limit' }, 403)).service;
  const limited = await rateLimited.check();
  assert.equal(limited.ok, false);
  assert.match(limited.error, /rate limit/i);

  const serverError = makeService(t, async () => jsonResponse({ message: 'boom' }, 500)).service;
  assert.match((await serverError.check()).error, /HTTP 500/);

  const offline = makeService(t, async () => { throw new TypeError('fetch failed'); }).service;
  assert.match((await offline.check()).error, /Could not reach GitHub/);

  const timeout = makeService(t, async () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }); }).service;
  assert.match((await timeout.check()).error, /took too long/);

  const badJson = makeService(t, async () => new Response('not json', { status: 200 })).service;
  assert.match((await badJson.check()).error, /could not read/);

  const prerelease = makeService(t, async () => jsonResponse(releasePayload({ prerelease: true }))).service;
  assert.match((await prerelease.check()).error, /not a stable version/);
});

test('check reports an available release when this platform has no matching asset', async (t) => {
  const { service } = makeService(t, async () => jsonResponse(releasePayload()), { arch: 'arm64' });
  const result = await service.check();
  assert.equal(result.ok, true);
  assert.equal(result.updateAvailable, true);
  assert.equal(result.asset, null);
  assert.equal(result.installKind, 'unsupported');
  assert.match(result.unsupportedReason, /Windows arm64/);
  const download = await service.download();
  assert.equal(download.ok, false);
  assert.match(download.error, /Check for updates first/);
});

test('download saves the verified asset, reports progress, and stores checksum state', async (t) => {
  const payload = PAYLOAD;
  const digest = `sha256:${sha256(payload)}`;
  const release = releasePayload();
  release.assets[0] = { ...release.assets[0], size: payload.length, digest };
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, options });
    if (url === RELEASES_API_URL) return jsonResponse(release);
    return new Response(payload, { status: 200, headers: { 'content-length': String(payload.length) } });
  };
  const progress = [];
  const { service, updatesDir } = makeService(t, fetchImpl, { onProgress: (event) => progress.push(event) });

  assert.equal((await service.download()).ok, false, 'download before check is refused');
  const check = await service.check();
  assert.equal(check.ok, true);

  const result = await service.download();
  assert.equal(result.ok, true);
  assert.equal(result.fileName, 'Pinloom-Setup-1.2.0-x64.exe');
  assert.equal(result.version, '1.2.0');
  assert.equal(result.installKind, 'windows-installer');
  assert.equal(result.verified, true);
  assert.equal(result.size, payload.length);
  assert.equal(result.filePath, path.join(updatesDir, 'Pinloom-Setup-1.2.0-x64.exe'));
  assert.deepEqual(fs.readFileSync(result.filePath), payload);
  assert.equal(fs.existsSync(`${result.filePath}.download`), false);
  assert.deepEqual(service.getDownloaded(), {
    filePath: result.filePath,
    fileName: 'Pinloom-Setup-1.2.0-x64.exe',
    version: '1.2.0',
    installKind: 'windows-installer',
    size: payload.length,
    verified: true
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[1].url, `${ASSET_BASE}Pinloom-Setup-1.2.0-x64.exe`);
  assert.equal(requests[1].options.redirect, 'follow');
  assert.equal(progress[0].phase, 'downloading');
  assert.equal(progress[0].percent, 0);
  assert.equal(progress[progress.length - 1].phase, 'done');
  assert.equal(progress[progress.length - 1].percent, 100);
});

test('download marks unverified assets when GitHub has no digest', async (t) => {
  const payload = Buffer.from('release without digest');
  const release = releasePayload();
  release.assets[0] = { ...release.assets[0], size: payload.length, digest: undefined };
  const fetchImpl = async (url) => (url === RELEASES_API_URL ? jsonResponse(release) : new Response(payload, { status: 200 }));
  const { service } = makeService(t, fetchImpl);
  await service.check();
  const result = await service.download();
  assert.equal(result.ok, true);
  assert.equal(result.verified, false);
  assert.equal(fs.readFileSync(result.filePath).toString(), payload.toString());
});

test('download rejects a checksum mismatch and removes the partial file', async (t) => {
  const payload = Buffer.from('tampered payload');
  const release = releasePayload();
  release.assets[0] = { ...release.assets[0], size: payload.length, digest: `sha256:${'0'.repeat(64)}` };
  const fetchImpl = async (url) => (url === RELEASES_API_URL ? jsonResponse(release) : new Response(payload, { status: 200 }));
  const progress = [];
  const { service, updatesDir } = makeService(t, fetchImpl, { onProgress: (event) => progress.push(event) });
  await service.check();
  const result = await service.download();
  assert.equal(result.ok, false);
  assert.match(result.error, /checksum/);
  assert.deepEqual(fs.readdirSync(updatesDir), []);
  assert.equal(progress[progress.length - 1].phase, 'error');
  assert.equal(service.getDownloaded(), null);
  assert.equal(service.activeDownload, null);
});

test('download rejects incomplete files and HTTP errors', async (t) => {
  const release = releasePayload();
  release.assets[0] = { ...release.assets[0], size: 100, digest: undefined };
  const shortFetch = async (url) => (url === RELEASES_API_URL ? jsonResponse(release) : new Response(Buffer.from('short'), { status: 200 }));
  const incomplete = makeService(t, shortFetch).service;
  await incomplete.check();
  const incompleteResult = await incomplete.download();
  assert.equal(incompleteResult.ok, false);
  assert.match(incompleteResult.error, /incomplete/);
  assert.equal(fs.existsSync(path.join(incomplete.updatesDir, 'Pinloom-Setup-1.2.0-x64.exe')), false);

  const httpFetch = async (url) => (url === RELEASES_API_URL ? jsonResponse(release) : new Response('no', { status: 502 }));
  const httpError = makeService(t, httpFetch).service;
  await httpError.check();
  const httpResult = await httpError.download();
  assert.equal(httpResult.ok, false);
  assert.match(httpResult.error, /HTTP 502/);
  assert.equal(httpError.activeDownload, null);
});

test('download can be canceled while streaming and leaves no files behind', async (t) => {
  const chunks = 40;
  const chunk = Buffer.alloc(8192, 7);
  const total = chunks * chunk.length;
  const release = releasePayload();
  release.assets[0] = { ...release.assets[0], size: total, digest: `sha256:${sha256(Buffer.concat(Array.from({ length: chunks }, () => chunk)))}` };
  const timers = [];
  const slowBody = new ReadableStream({
    start(controller) {
      let sent = 0;
      const timer = setInterval(() => {
        if (sent >= chunks) {
          clearInterval(timer);
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(chunk));
        sent += 1;
      }, 15);
      timers.push(timer);
    },
    cancel() {
      for (const timer of timers) clearInterval(timer);
    }
  });
  const fetchImpl = async (url) => {
    if (url === RELEASES_API_URL) return jsonResponse(release);
    return new Response(slowBody, { status: 200, headers: { 'content-length': String(total) } });
  };
  let resolveFirstProgress;
  const firstProgress = new Promise((resolve) => { resolveFirstProgress = resolve; });
  const { service, updatesDir } = makeService(t, fetchImpl, {
    onProgress: (event) => { if (event.phase === 'downloading' && event.received > 0) resolveFirstProgress(); }
  });
  await service.check();
  const pending = service.download();
  await firstProgress;
  assert.equal(service.cancel(), true);
  const result = await pending;
  for (const timer of timers) clearInterval(timer);
  assert.equal(result.ok, false);
  assert.equal(result.canceled, true);
  assert.deepEqual(fs.readdirSync(updatesDir), []);
  assert.equal(service.activeDownload, null);
  assert.equal(service.cancel(), false);
});
