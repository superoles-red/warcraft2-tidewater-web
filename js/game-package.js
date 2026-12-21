import {openShareBuild} from './share-build.mjs';
import {cachedZipEntry, writeGameZip} from './game-zip.mjs';

// The ZIP is validated and stored once. The service worker reads its files
// directly on later launches; game assets never fall back to the network.
const scope = new URL('../', import.meta.url);
const versionsUrl = new URL('game-package-versions.json', scope);
const metadataName = 'wc2web-package-meta:' + scope.pathname;
const metadataKey = new URL('__wc2_package__', scope).href;
const dataPrefix = 'wc2web-data:' + scope.pathname + ':';
const version = 1;
const batchSize = 6;
const decoder = new TextDecoder('utf-8', {fatal: true});
const contentTypes = {
  json: 'application/json', m4a: 'audio/mp4', mp4: 'video/mp4',
  png: 'image/png', txt: 'text/plain; charset=utf-8', webp: 'image/webp',
  woff: 'font/woff', woff2: 'font/woff2',
};
let profileRequest;
let pendingImport;

function packageError(code) {
  return Object.assign(new Error(code), {code});
}

async function packageProfiles() {
  profileRequest ??= fetch(versionsUrl)
    .then(response => {
      if (!response.ok) throw packageError('profileUnavailable');
      return response.json();
    })
    .then(versions => Promise.all(Object.entries(versions).map(async ([release, spec]) => {
      const response = await fetch(new URL(spec.path, scope));
      if (!response.ok) throw packageError('profileUnavailable');
      const profile = await response.json();
      if (profile?.version !== version || !Array.isArray(profile.files) ||
          !profile.files.length || !/^[a-f0-9]{64}$/.test(profile.fingerprint) ||
          profile.fingerprint !== spec.fingerprint) throw packageError('profileUnavailable');
      return {...profile, release};
    })))
    .catch(() => {
      profileRequest = undefined;
      throw packageError('profileUnavailable');
    });
  return profileRequest;
}

async function readInstalledMarker() {
  try {
    const match = await caches.match(metadataKey, {cacheName: metadataName});
    const marker = await match?.json();
    if (marker?.version === version &&
        typeof marker.cacheName === 'string' && marker.cacheName.startsWith(dataPrefix) &&
        /^[a-f0-9]{64}$/.test(marker.fingerprint) && await caches.has(marker.cacheName)) {
      return marker;
    }
  } catch {
    // Evicted/corrupted metadata cannot make a partial package launchable.
  }
  return null;
}

async function containsPackage(cache, profile) {
  const present = new Set((await cache.keys()).map(key => key.url));
  return profile.files.every(entry => present.has(new URL('play/' + entry.path, scope).href));
}

async function recoverPackage(profiles) {
  // Reconnect a surviving data cache after loss of the separate metadata.
  // A partially imported or unverified candidate must never become active.
  for (const name of (await caches.keys()).reverse()) {
    if (!name.startsWith(dataPrefix)) continue;
    const cache = await caches.open(name);
    for (const profile of profiles) {
      if (!await containsPackage(cache, profile)) continue;
      let valid = true;
      for (let i = 0; valid && i < profile.files.length; i += batchSize) {
        const results = await Promise.all(profile.files.slice(i, i + batchSize).map(async entry => {
          const file = await cache.match(new URL('play/' + entry.path, scope));
          return file?.ok && matchesEntry(await file.arrayBuffer(), entry);
        }));
        valid = results.every(Boolean);
      }
      if (!valid) continue;
      const marker = await writeMarker(profile, name);
      await notifyPackageChanged();
      return marker;
    }
  }
  return null;
}

async function checkInstalled(marker, profiles) {
  const profile = profiles.find(item => item.fingerprint === marker?.fingerprint);
  if (!profile) return null;
  const cache = await caches.open(marker.cacheName);
  return await containsPackage(cache, profile) &&
    await cache.match(new URL('play/game/War2Dat.mpq', scope)) ? marker : null;
}

export async function readGamePackage() {
  const marker = await readInstalledMarker();
  if (!marker && !(await caches.keys()).some(name => name.startsWith(dataPrefix))) return null;
  const profiles = await packageProfiles();
  if (marker) return checkInstalled(marker, profiles);
  const recover = async () => {
    const current = await readInstalledMarker();
    return current ? checkInstalled(current, profiles) : recoverPackage(profiles);
  };
  return navigator.locks ? navigator.locks.request(metadataName, recover) : recover();
}

export async function exportGameZip(options) {
  const marker = await readGamePackage();
  if (!marker) return null;
  const profile = (await packageProfiles()).find(profile => profile.fingerprint === marker.fingerprint);
  const cache = await caches.open(marker.cacheName);
  const files = profile.files.map(({path, bytes}) => cachedZipEntry(cache, new URL('play/' + path, scope), path, bytes));
  return writeGameZip('Warcraft II Tidewater - ' + profile.release + '.zip', files, {useDisk: true, ...options});
}

export function shareGameBuild(language) {
  openShareBuild({
    game: 'Warcraft II Tidewater', url: 'https://superoles-red.github.io/warcraft2-tidewater-web/',
    language, exportZip: exportGameZip,
  });
}

async function viewOf(file, start, length) {
  return new DataView(await file.slice(start, start + length).arrayBuffer());
}

function readName(view, offset, length) {
  try {
    return decoder.decode(new Uint8Array(view.buffer, offset, length));
  } catch {
    throw packageError('invalidArchive');
  }
}

async function readDirectory(file, profile) {
  // The local builder emits a single ordinary ZIP with stored entries and
  // no comments, extra fields, directory records or data descriptors.
  const closingSize = 22;
  const localSize = 30;
  const centralSize = 46;
  const entryHeaders = profile.files.reduce((bytes, {path}) =>
    bytes + localSize + centralSize + 2 * path.length, 0);
  if (file.size !== profile.totalBytes + entryHeaders + closingSize) {
    throw packageError('invalidArchive');
  }

  const closingOffset = file.size - closingSize;
  const end = await viewOf(file, closingOffset, closingSize);
  const directorySize = end.getUint32(12, true);
  const directoryOffset = end.getUint32(16, true);
  if (end.getUint32(0, true) !== 0x06054b50 || end.getUint32(4, true) !== 0 ||
      end.getUint16(8, true) !== profile.files.length || end.getUint16(10, true) !== profile.files.length ||
      end.getUint16(20, true) !== 0 || directoryOffset + directorySize !== closingOffset ||
      directorySize < centralSize * profile.files.length) {
    throw packageError('invalidArchive');
  }

  const directory = await viewOf(file, directoryOffset, directorySize);
  const expected = new Map(profile.files.map(entry => [entry.path, entry]));
  const entries = [];
  let cursor = 0;
  for (let index = 0; index < profile.files.length; index += 1) {
    if (cursor + centralSize > directorySize || directory.getUint32(cursor, true) !== 0x02014b50 ||
        directory.getUint32(cursor + 8, true) !== 0 || directory.getUint32(cursor + 30, true) !== 0 ||
        directory.getUint16(cursor + 34, true) !== 0) {
      throw packageError('invalidArchive');
    }
    const length = directory.getUint16(cursor + 28, true);
    const nameOffset = cursor + centralSize;
    if (length === 0 || nameOffset + length > directorySize) throw packageError('invalidArchive');
    const name = readName(directory, nameOffset, length);
    const entry = expected.get(name);
    if (!entry || name.length !== length) throw packageError('invalidArchive');
    if (directory.getUint32(cursor + 20, true) !== entry.bytes || directory.getUint32(cursor + 24, true) !== entry.bytes) {
      throw packageError('invalidContent');
    }
    const start = directory.getUint32(cursor + 42, true);
    const body = start + localSize + length;
    entries.push({...entry, start, body, end: body + entry.bytes, crc: directory.getUint32(cursor + 16, true)});
    expected.delete(name);
    cursor = nameOffset + length;
  }
  entries.sort((left, right) => left.start - right.start);
  if (cursor !== directorySize || entries[0].start !== 0 || entries.at(-1).end !== directoryOffset ||
      entries.some((entry, index) => index > 0 && entry.start !== entries[index - 1].end)) {
    throw packageError('invalidArchive');
  }
  return entries;
}

async function matchesEntry(bytes, entry) {
  if (bytes.byteLength !== entry.bytes) return false;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') === entry.sha256;
}

async function storeEntry(file, cache, entry) {
  const local = await viewOf(file, entry.start, entry.body - entry.start);
  if (local.getUint32(0, true) !== 0x04034b50 || local.getUint32(6, true) !== 0 ||
      local.getUint32(14, true) !== entry.crc || local.getUint32(18, true) !== entry.bytes ||
      local.getUint32(22, true) !== entry.bytes || local.getUint16(26, true) !== entry.path.length ||
      local.getUint16(28, true) !== 0 || readName(local, 30, entry.path.length) !== entry.path) {
    throw packageError('invalidArchive');
  }
  const blob = file.slice(entry.body, entry.end);
  if (!await matchesEntry(await blob.arrayBuffer(), entry)) throw packageError('invalidContent');
  const suffix = entry.path.slice(entry.path.lastIndexOf('.') + 1);
  await cache.put(new URL('play/' + entry.path, scope), new Response(blob, {
    headers: {
      'Content-Type': contentTypes[suffix] || 'application/octet-stream',
      'Content-Length': String(entry.bytes),
    },
  }));
}

async function writeMarker(profile, cacheName) {
  const marker = {
    version,
    fingerprint: profile.fingerprint,
    cacheName,
    files: profile.files.length,
    totalBytes: profile.totalBytes,
    languagePacks: {ru: {bytes: profile.languagePacks.ru.bytes, installed: true}},
  };
  const metadata = await caches.open(metadataName);
  await metadata.put(metadataKey, new Response(JSON.stringify(marker), {
    headers: {'Content-Type': 'application/json'},
  }));
  return marker;
}

async function publishCandidate(file, profile, onProgress) {
  const entries = await readDirectory(file, profile);
  const previous = await readInstalledMarker();
  const cacheName = dataPrefix + crypto.randomUUID();
  const cache = await caches.open(cacheName);
  let marker;
  try {
    onProgress?.({loaded: 0, total: entries.length});
    for (let start = 0; start < entries.length; start += batchSize) {
      const batch = entries.slice(start, start + batchSize);
      const results = await Promise.allSettled(batch.map(entry => storeEntry(file, cache, entry)));
      const error = results.find(result => result.status === 'rejected');
      if (error) throw error.reason;
      onProgress?.({loaded: start + batch.length, total: entries.length});
    }
    marker = await writeMarker(profile, cacheName);
  } catch (error) {
    await caches.delete(cacheName).catch(() => {});
    throw error;
  }
  const acknowledged = await notifyPackageChanged();
  if (previous && acknowledged) await caches.delete(previous.cacheName).catch(() => {});
  return marker;
}

async function publishPackage(file, onProgress) {
  if (!(file instanceof Blob)) throw packageError('invalidArchive');
  let failure = packageError('invalidArchive');
  for (const profile of await packageProfiles()) {
    try {
      return await publishCandidate(file, profile, onProgress);
    } catch (error) {
      if (error.code !== 'invalidArchive' && error.code !== 'invalidContent') throw error;
      if (error.code === 'invalidContent') failure = error;
    }
  }
  throw failure;
}

function notifyPackageChanged() {
  const controller = navigator.serviceWorker?.controller;
  if (!controller) return Promise.resolve(true);
  return new Promise(resolve => {
    const channel = new MessageChannel();
    function finish(acknowledged) {
      clearTimeout(timeout);
      channel.port1.close();
      resolve(acknowledged);
    }
    const timeout = setTimeout(() => finish(false), 1500);
    channel.port1.onmessage = event => finish(event.data === true);
    try { controller.postMessage({type: 'WC2_PACKAGE_CHANGED'}, [channel.port2]); }
    catch { finish(false); }
  });
}

export function importGamePackage(file, {onProgress} = {}) {
  if (pendingImport) return pendingImport;
  const save = () => publishPackage(file, onProgress);
  const task = navigator.locks ? navigator.locks.request(metadataName, save) : save();
  pendingImport = task.finally(() => { pendingImport = undefined; });
  return pendingImport;
}
