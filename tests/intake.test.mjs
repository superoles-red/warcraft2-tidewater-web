import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KIND,
  analyzeSelection,
  classifyName,
  detectKind,
  formatBytes,
  parseIso9660,
  parseZipEntries,
  summarize,
} from '../js/intake.js';

const encoder = new TextEncoder();

function bytes(...values) {
  return new Uint8Array(values);
}

function le16(value) {
  return [value & 255, (value >> 8) & 255];
}

function le32(value) {
  return [value & 255, (value >> 8) & 255, (value >> 16) & 255, (value >> 24) & 255];
}

function writeLe32(target, offset, value) {
  target.set(le32(value), offset);
}

function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = file.data || bytes(1);
    const header = [
      ...le32(0x04034b50), ...le16(20), ...le16(0), ...le16(0),
      ...le16(0), ...le16(0), ...le32(0), ...le32(data.length), ...le32(data.length),
      ...le16(name.length), ...le16(0),
    ];
    local.push(...header, ...name, ...data);
    central.push(
      ...le32(0x02014b50), ...le16(20), ...le16(20), ...le16(0), ...le16(0),
      ...le16(0), ...le16(0), ...le32(0), ...le32(data.length), ...le32(data.length),
      ...le16(name.length), ...le16(0), ...le16(0), ...le16(0), ...le16(0),
      ...le32(0), ...le32(offset), ...name,
    );
    offset += header.length + name.length + data.length;
  }
  const cdOffset = offset;
  const eocd = [
    ...le32(0x06054b50), ...le16(0), ...le16(0), ...le16(files.length), ...le16(files.length),
    ...le32(central.length), ...le32(cdOffset), ...le16(0),
  ];
  return new Uint8Array([...local, ...central, ...eocd]);
}

function writeIsoRecord(image, offset, record) {
  image[offset] = record.length;
  image[offset + 1] = 0;
  writeLe32(image, offset + 2, record.extent);
  writeLe32(image, offset + 10, record.size);
  image[offset + 25] = record.flags;
  image[offset + 32] = record.name.length;
  image.set(record.name, offset + 33);
}

function isoImage() {
  const sector = 2048;
  const image = new Uint8Array(sector * 20);
  image[16 * sector] = 1;
  image.set(encoder.encode('CD001'), 16 * sector + 1);
  image[16 * sector + 6] = 1;
  writeIsoRecord(image, 16 * sector + 156, {
    length: 34, extent: 17, size: sector, flags: 2, name: Uint8Array.of(0),
  });
  let offset = 17 * sector;
  writeIsoRecord(image, offset, { length: 34, extent: 17, size: sector, flags: 2, name: Uint8Array.of(0) });
  offset += 34;
  writeIsoRecord(image, offset, { length: 34, extent: 17, size: sector, flags: 2, name: Uint8Array.of(1) });
  offset += 34;
  writeIsoRecord(image, offset, {
    length: 46, extent: 18, size: 1234, flags: 0, name: encoder.encode('WAR2DAT.MPQ;1'),
  });
  return image;
}

test('detectKind reads magic bytes, not file names', () => {
  assert.equal(detectKind(bytes(0x4d, 0x50, 0x51, 0x1a, 0, 0, 0, 0)), KIND.MPQ);
  const pud = new Uint8Array(16);
  pud.set(encoder.encode('TYPE'), 0);
  pud.set(encoder.encode('WAR2 MAP'), 8);
  assert.equal(detectKind(pud), KIND.PUD);
  assert.equal(detectKind(bytes(0x50, 0x4b, 0x03, 0x04)), KIND.ZIP);
  assert.equal(detectKind(bytes(0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00)), KIND.RAR);
  assert.equal(detectKind(bytes(0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c)), KIND.SEVENZ);
  assert.equal(detectKind(bytes(0x4d, 0x5a, 0x90, 0x00)), KIND.PE);
  assert.equal(detectKind(bytes(1, 2, 3, 4)), KIND.UNKNOWN);
});

test('classifyName is case-insensitive and handles paths', () => {
  assert.equal(classifyName('WAR2DAT.MPQ'), KIND.MPQ);
  assert.equal(classifyName('game/War2Patch.mpq'), KIND.MPQ);
  assert.equal(classifyName('archive.zip!War2Dat.mpq'), KIND.MPQ);
  assert.equal(classifyName('maps/foo.PUD'), KIND.PUD);
  assert.equal(classifyName('DATA/UNIT.WAR'), KIND.DOS);
  assert.equal(classifyName('game.iso'), 'iso');
  assert.equal(classifyName('readme.txt'), KIND.UNKNOWN);
});

test('summarize finds named and renamed MPQ archives', () => {
  const named = summarize([
    { path: 'War2Dat.mpq', size: 26 * 1024 * 1024, kind: KIND.MPQ },
    { path: 'War2Patch.mpq', size: 270 * 1024, kind: KIND.MPQ },
  ], { files: 2, bytes: 27 * 1024 * 1024 });
  assert.ok(named.found.war2dat);
  assert.equal(named.found.war2dat.method, 'name');
  assert.ok(named.found.war2patch);
  assert.equal(named.status, 'ok');

  const renamed = summarize([
    { path: 'blob-a.bin', size: 26 * 1024 * 1024, kind: KIND.MPQ },
    { path: 'blob-b.bin', size: 270 * 1024, kind: KIND.MPQ },
    { path: 'blob-c.bin', size: 600 * 1024 * 1024, kind: KIND.MPQ },
  ], { files: 3, bytes: 626 * 1024 * 1024 });
  assert.equal(renamed.found.war2dat.method, 'size');
  assert.equal(renamed.found.war2patch.method, 'size');
  assert.equal(renamed.found.install.method, 'size');
});

test('summarize explains DOS, missing and unsupported archives', () => {
  const dos = summarize([{ path: 'DATA/UNIT.WAR', size: 10, kind: KIND.DOS }], { files: 1, bytes: 10 });
  assert.equal(dos.dos, true);
  assert.equal(dos.status, 'dos');

  const missing = summarize([{ path: 'readme.txt', size: 10, kind: KIND.UNKNOWN }], { files: 1, bytes: 10 });
  assert.equal(missing.missingRequired, true);
  assert.equal(missing.status, 'notFound');

  const archive = summarize([], { files: 1, bytes: 100, containers: { zip: 1 } });
  assert.equal(archive.status, 'archiveNoFiles');

  const rar = summarize([], { files: 1, bytes: 100, containers: { rar: 1 } });
  assert.equal(rar.status, 'unsupportedArchive');
});

test('parseZipEntries reads central directory names and sizes', () => {
  const archive = zip([
    { name: 'War2Dat.mpq', data: bytes(1, 2, 3) },
    { name: 'maps/one.pud', data: bytes(4, 5) },
    { name: 'readme.txt', data: bytes(6) },
  ]);
  const entries = parseZipEntries(archive);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].name, 'War2Dat.mpq');
  assert.equal(entries[0].size, 3);
  assert.equal(entries[1].name, 'maps/one.pud');
});

test('parseIso9660 reads a directory tree', async () => {
  const files = await parseIso9660(isoImage());
  assert.equal(files.length, 1);
  assert.equal(files[0].name, 'WAR2DAT.MPQ');
  assert.equal(files[0].size, 1234);
});

test('analyzeSelection finds MPQ in a renamed file, ZIP and ISO', async () => {
  const mpq = new Uint8Array(2 * 1024 * 1024);
  mpq.set([0x4d, 0x50, 0x51, 0x1a], 0);
  const renamed = await analyzeSelection([{ file: new File([mpq], 'weird.bin'), path: 'weird.bin' }]);
  assert.equal(renamed.status, 'ok', 'renamed MPQ must be found by magic and size');

  const marker = bytes(0x4d, 0x50, 0x51, 0x1a);
  const archive = zip([{ name: 'War2Dat.mpq', data: marker }, { name: 'War2Patch.mpq', data: marker }]);
  const zipped = await analyzeSelection([{ file: new File([archive], 'game.zip'), path: 'game.zip' }]);
  assert.equal(zipped.status, 'ok');
  assert.ok(zipped.found.war2dat);
  assert.equal(zipped.entries.some(entry => entry.inside), true);

  const image = isoImage();
  const fromIso = await analyzeSelection([{ file: new File([image], 'game.iso'), path: 'game.iso' }]);
  assert.equal(fromIso.status, 'ok');
  assert.equal(fromIso.containers.iso, 1);
});


test('detectKind recognizes FreeArc installer data', () => {
  assert.equal(detectKind(bytes(0x41, 0x72, 0x43, 0x01, 0, 0, 0, 0)), KIND.FREARC);
});

test('classifyName recognizes installers and unsupported images', () => {
  assert.equal(classifyName('[dixen18] WarCraft II/Setup.exe'), KIND.PE);
  assert.equal(classifyName('[dixen18] WarCraft II/Data01.dxn'), KIND.FREARC);
  assert.equal(classifyName('game.mdf'), KIND.DISC);
  assert.equal(classifyName('game.mds'), KIND.DISC);
  assert.equal(classifyName('game.bin'), KIND.DISC);
});

test('summarize reports installer/repack selections, not a generic miss', () => {
  const repack = summarize([], {
    files: 3,
    bytes: 100,
    containers: { exe: 1 },
    signals: { exe: 1, freearc: 2, names: ['Setup.exe', 'Data01.dxn'] },
  });
  assert.equal(repack.status, 'installer');
  assert.equal(repack.found.war2dat, null);

  const imageInZip = summarize([], {
    files: 1,
    bytes: 100,
    containers: { zip: 1 },
    signals: { nestedImage: 1, names: ['game.iso'] },
  });
  assert.equal(imageInZip.status, 'archiveImage');

  const disc = summarize([], { files: 1, bytes: 100, signals: { disc: 1 } });
  assert.equal(disc.status, 'discImage');
});

test('War2Dat.mpq alone is enough for a successful check', () => {
  const result = summarize([
    { path: 'War2Dat.mpq', size: 26 * 1024 * 1024, kind: KIND.MPQ },
  ], { files: 1, bytes: 26 * 1024 * 1024 });
  assert.equal(result.status, 'ok');
  assert.ok(result.found.war2dat);
  assert.equal(result.found.war2patch, null);
});

test('analyzeSelection explains a repack ZIP and a direct MDF image', async () => {
  const repackZip = zip([
    { name: 'Setup.exe', data: bytes(0x4d, 0x5a, 0x90, 0x00) },
    { name: 'Data01.dxn', data: bytes(0x41, 0x72, 0x43, 0x01) },
  ]);
  const repack = await analyzeSelection([{ file: new File([repackZip], 'WarCraft II.zip'), path: 'WarCraft II.zip' }]);
  assert.equal(repack.status, 'installer');
  assert.equal(repack.signals.exe, 1);
  assert.equal(repack.signals.freearc, 1);

  const mdf = new File([bytes(1, 2, 3, 4)], 'game.mdf');
  const disc = await analyzeSelection([{ file: mdf, path: 'game.mdf' }]);
  assert.equal(disc.status, 'discImage');

  const exe = await analyzeSelection([{ file: new File([bytes(0x4d, 0x5a)], 'Setup.exe'), path: 'Setup.exe' }]);
  assert.equal(exe.status, 'installer');

  const imageZip = zip([{ name: 'game.iso', data: bytes(1, 2, 3) }]);
  const image = await analyzeSelection([{ file: new File([imageZip], 'game.zip'), path: 'game.zip' }]);
  assert.equal(image.status, 'archiveImage');
});

test('formatBytes keeps sizes readable', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(1024 * 1024), '1.0 MB');
});
