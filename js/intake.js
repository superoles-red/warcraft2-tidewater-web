// Warcraft II Web — game-file inspection.
//
// This module only looks at files the player picks. Nothing is uploaded, copied
// or stored: selection lives in memory for the current screen only. Packing and
// storage are later steps (W2-012/W2-013).
//
// The goal is to be forgiving: players may select an installed game folder, a
// ZIP, an ISO image or a handful of files with arbitrary names. We detect game
// archives by magic bytes first, then by name, then by size heuristics for
// renamed MPQ files.

const MPQ_MAGIC = [0x4d, 0x50, 0x51, 0x1a];
const RAR4_MAGIC = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00];
const RAR5_MAGIC = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00];
const SEVENZ_MAGIC = [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c];
const ISO_SECTOR = 2048;
const MAX_FILES = 20000;
const MAX_ZIP_ENTRIES = 5000;
const MAX_ISO_ENTRIES = 5000;
const MAX_ISO_DIRS = 400;
const MAX_CENTRAL_DIR = 16 * 1024 * 1024;
const BATCH = 24;

export const KIND = Object.freeze({
  MPQ: 'mpq',
  PUD: 'pud',
  ZIP: 'zip',
  RAR: 'rar',
  SEVENZ: '7z',
  PE: 'pe',
  DOS: 'dos',
  FREARC: 'freearc',
  DISC: 'disc',
  UNKNOWN: 'unknown',
});

function startsWith(bytes, signature) {
  if (!bytes || bytes.length < signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[i] !== signature[i]) return false;
  }
  return true;
}

function asciiAt(bytes, offset, value) {
  if (!bytes || bytes.length < offset + value.length) return false;
  for (let i = 0; i < value.length; i += 1) {
    if (bytes[offset + i] !== value.charCodeAt(i)) return false;
  }
  return true;
}

export function detectKind(head) {
  if (!head || head.length < 4) return KIND.UNKNOWN;
  if (startsWith(head, MPQ_MAGIC)) return KIND.MPQ;
  if (asciiAt(head, 8, 'WAR2 MAP')) return KIND.PUD;
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04]) || startsWith(head, [0x50, 0x4b, 0x05, 0x06])) return KIND.ZIP;
  if (startsWith(head, RAR4_MAGIC) || startsWith(head, RAR5_MAGIC)) return KIND.RAR;
  if (startsWith(head, SEVENZ_MAGIC)) return KIND.SEVENZ;
  if (startsWith(head, [0x4d, 0x5a])) return KIND.PE;
  if (startsWith(head, [0x41, 0x72, 0x43, 0x01])) return KIND.FREARC;
  return KIND.UNKNOWN;
}

function lower(value) {
  return String(value || '').toLowerCase();
}

export function classifyName(path) {
  const value = lower(path).split('!').pop();
  if (/(^|\/)war2dat\.mpq$/.test(value)) return KIND.MPQ;
  if (/(^|\/)war2patch\.mpq$/.test(value)) return KIND.MPQ;
  if (/(^|\/)install\.mpq$/.test(value)) return KIND.MPQ;
  if (value.endsWith('.mpq')) return KIND.MPQ;
  if (value.endsWith('.pud')) return KIND.PUD;
  if (value.endsWith('.war')) return KIND.DOS;
  if (value.endsWith('.zip')) return KIND.ZIP;
  if (value.endsWith('.rar')) return KIND.RAR;
  if (value.endsWith('.7z')) return KIND.SEVENZ;
  if (value.endsWith('.iso') || value.endsWith('.img')) return 'iso';
  if (value.endsWith('.dxn') || value.endsWith('.arc')) return KIND.FREARC;
  if (value.endsWith('.mdf') || value.endsWith('.mds') || value.endsWith('.bin') || value.endsWith('.cue')) return KIND.DISC;
  if (value.endsWith('.exe')) return KIND.PE;
  return KIND.UNKNOWN;
}

export function baseName(path) {
  const clean = String(path || '').split('!').pop();
  const parts = clean.split('/');
  return parts[parts.length - 1] || clean;
}

function text(bytes) {
  if (typeof TextDecoder === 'undefined') return '';
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

// ---------- ZIP ----------

function findEndOfCentralDirectory(bytes) {
  const min = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= min; i -= 1) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      return i;
    }
  }
  return -1;
}

export function parseZipEntries(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data.length < 22) return [];
  const eocd = findEndOfCentralDirectory(data);
  if (eocd < 0) return [];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  return parseCentralDirectory(data, cdOffset, cdSize, count);
}

function parseCentralDirectory(data, offset, size, count) {
  if (!size || offset + size > data.length) return [];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const entries = [];
  let pointer = offset;
  const limit = Math.min(count, MAX_ZIP_ENTRIES);
  for (let index = 0; index < limit; index += 1) {
    if (pointer + 46 > data.length || view.getUint32(pointer, true) !== 0x02014b50) break;
    const flags = view.getUint16(pointer + 8, true);
    const compressed = view.getUint32(pointer + 20, true);
    const uncompressed = view.getUint32(pointer + 24, true);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    const nameEnd = pointer + 46 + nameLength;
    if (nameEnd > data.length) break;
    const name = text(data.subarray(pointer + 46, nameEnd));
    entries.push({ name, size: uncompressed, compressed, flags });
    pointer = nameEnd + extraLength + commentLength;
  }
  return entries;
}

export async function readZipListing(file) {
  const size = file.size;
  if (size < 22 || size > 4 * 1024 * 1024 * 1024) return { entries: [], truncated: true };
  const tailLength = Math.min(size, 65557);
  const tail = new Uint8Array(await file.slice(size - tailLength, size).arrayBuffer());
  const eocd = findEndOfCentralDirectory(tail);
  if (eocd < 0) return { entries: [], truncated: true };
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (cdOffset + cdSize > size || cdSize > MAX_CENTRAL_DIR) return { entries: [], truncated: true };
  const central = new Uint8Array(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  return { entries: parseCentralDirectory(central, 0, cdSize, count), truncated: false };
}

// ---------- ISO 9660 ----------

function le32(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24);
}

function parseIsoRecord(block, offset) {
  const length = block[offset];
  if (!length || offset + length > block.length || length < 34) return null;
  const extent = le32(block, offset + 2);
  const size = le32(block, offset + 10);
  const flags = block[offset + 25];
  const nameLength = block[offset + 32];
  const rawName = block.subarray(offset + 33, offset + 33 + nameLength);
  const name = text(rawName).replace(/;\d+$/, '');
  return { extent, size, directory: Boolean(flags & 2), name, length };
}

export async function parseIsoReader(readSector) {
  const pvdRaw = await readSector(16);
  const pvd = pvdRaw instanceof Uint8Array ? pvdRaw : new Uint8Array(pvdRaw || []);
  if (!pvd || pvd.length < ISO_SECTOR || pvd[0] !== 1 || !asciiAt(pvd, 1, 'CD001')) return null;
  const root = parseIsoRecord(pvd, 156);
  if (!root) return null;
  const files = [];
  let visitedDirs = 0;
  let entries = 0;

  async function walk(extent, size, prefix, depth) {
    if (depth > 8 || visitedDirs > MAX_ISO_DIRS || entries > MAX_ISO_ENTRIES || !extent) return;
    visitedDirs += 1;
    const sectors = Math.ceil(size / ISO_SECTOR);
    for (let sector = 0; sector < sectors && entries <= MAX_ISO_ENTRIES; sector += 1) {
      const blockRaw = await readSector(extent + sector);
      const block = blockRaw instanceof Uint8Array ? blockRaw : new Uint8Array(blockRaw || []);
      if (!block || block.length < ISO_SECTOR) return;
      let offset = 0;
      while (offset < ISO_SECTOR && block[offset]) {
        const record = parseIsoRecord(block, offset);
        if (!record) break;
        offset += record.length;
        if (record.name === '' || record.name === '\u0000' || record.name === '\u0001') continue;
        entries += 1;
        if (record.directory) {
          await walk(record.extent, record.size, prefix + record.name + '/', depth + 1);
        } else {
          files.push({ name: prefix + record.name, size: record.size });
        }
      }
    }
  }

  await walk(root.extent, root.size, '', 0);
  return files;
}

export async function readIsoListing(file) {
  if (file.size < 17 * ISO_SECTOR) return null;
  return parseIsoReader(lba => file.slice(lba * ISO_SECTOR, (lba + 1) * ISO_SECTOR).arrayBuffer());
}

export async function parseIso9660(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return parseIsoReader(async lba => {
    const start = lba * ISO_SECTOR;
    return data.subarray(start, start + ISO_SECTOR);
  });
}

// ---------- selection ----------

export async function collectInputFiles(input) {
  const files = input && input.files ? Array.from(input.files) : [];
  return files.slice(0, MAX_FILES).map(file => ({ file, path: file.webkitRelativePath || file.name }));
}

async function readDirectoryEntries(reader) {
  const out = [];
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    out.push(...batch);
  }
  return out;
}

async function walkEntry(entry, prefix, out) {
  if (!entry || out.length >= MAX_FILES) return;
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    out.push({ file, path: prefix ? prefix + '/' + entry.name : entry.name });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = entry.createReader();
  const children = await readDirectoryEntries(reader);
  for (const child of children) {
    if (out.length >= MAX_FILES) return;
    await walkEntry(child, prefix ? prefix + '/' + entry.name : entry.name, out);
  }
}

export async function collectDroppedItems(dataTransfer) {
  const items = dataTransfer && dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const entries = items
    .map(item => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter(Boolean);
  if (entries.length) {
    const out = [];
    for (const entry of entries) {
      if (out.length >= MAX_FILES) break;
      await walkEntry(entry, '', out);
    }
    return out;
  }
  const files = dataTransfer && dataTransfer.files ? Array.from(dataTransfer.files) : [];
  return files.slice(0, MAX_FILES).map(file => ({ file, path: file.name }));
}

async function readHead(file) {
  const length = Math.min(16, file.size);
  return new Uint8Array(await file.slice(0, length).arrayBuffer());
}

function mpqRole(path, size) {
  const name = baseName(path).toLowerCase();
  if (name.includes('war2dat')) return { role: 'war2dat', method: 'name' };
  if (name.includes('war2patch')) return { role: 'war2patch', method: 'name' };
  if (name === 'install.mpq' || name.includes('install')) return { role: 'install', method: 'name' };
  if (size >= 50 * 1024 * 1024) return { role: 'install', method: 'size' };
  if (size >= 1024 * 1024) return { role: 'war2dat', method: 'size' };
  if (size > 0) return { role: 'war2patch', method: 'size' };
  return { role: null, method: null };
}

export function summarize(entries, meta) {
  const containers = Object.assign({ zip: 0, iso: 0, rar: 0, '7z': 0, exe: 0 }, meta && meta.containers);
  const signals = Object.assign({ exe: 0, freearc: 0, disc: 0, nestedImage: 0, nestedArchive: 0, entries: 0, names: [] }, meta && meta.signals);
  const found = { war2dat: null, war2patch: null, install: null };
  const mpqs = (entries || []).filter(entry => entry.kind === KIND.MPQ);
  for (const entry of mpqs) {
    const role = mpqRole(entry.path, entry.size || 0);
    if (!role.role) continue;
    if (!found[role.role] || (found[role.role].method === 'size' && role.method === 'name')) {
      found[role.role] = { path: entry.path, size: entry.size || 0, method: role.method, inside: Boolean(entry.inside) };
    }
  }
  const dos = (entries || []).some(entry => entry.kind === KIND.DOS);
  const files = (meta && meta.files) || 0;
  const bytes = (meta && meta.bytes) || 0;
  const archives = containers.zip + containers.iso;
  const unsupported = containers.rar + containers['7z'];
  const missingRequired = !found.war2dat && !dos;
  return {
    found,
    dos,
    files,
    bytes,
    containers,
    archives,
    unsupported,
    missingRequired,
    signals,
    status: dos ? 'dos'
      : found.war2dat ? 'ok'
      : signals.exe || signals.freearc ? 'installer'
      : unsupported && !archives ? 'unsupportedArchive'
      : signals.nestedImage ? 'archiveImage'
      : signals.nestedArchive ? 'archiveNested'
      : signals.disc ? 'discImage'
      : archives ? 'archiveNoFiles'
      : 'notFound',
    entries,
  };
}

export async function analyzeSelection(items) {
  const entries = [];
  const containers = { zip: 0, iso: 0, rar: 0, '7z': 0, exe: 0 };
  const signals = { exe: 0, freearc: 0, disc: 0, nestedImage: 0, nestedArchive: 0, entries: 0, names: [] };
  let bytes = 0;
  const list = (items || []).slice(0, MAX_FILES);
  const noteSignal = name => {
    if (signals.names.length < 12 && !String(name).includes('__MACOSX/')) signals.names.push(name);
  };
  const collectGameEntries = (listing, prefix, inside) => {
    for (const entry of listing) {
      const entryKind = classifyName(entry.name);
      if (entryKind === KIND.MPQ || entryKind === KIND.PUD || entryKind === KIND.DOS) {
        inside.push({ path: prefix + '!' + entry.name, size: entry.size, kind: entryKind, inside: true });
      } else if (entryKind === KIND.PE) {
        signals.exe += 1;
        noteSignal(entry.name);
      } else if (entryKind === KIND.FREARC) {
        signals.freearc += 1;
        noteSignal(entry.name);
      } else if (entryKind === KIND.RAR || entryKind === KIND.SEVENZ || entryKind === KIND.ZIP) {
        signals.nestedArchive += 1;
        noteSignal(entry.name);
      } else if (entryKind === 'iso' || entryKind === KIND.DISC) {
        signals.nestedImage += 1;
        noteSignal(entry.name);
      }
    }
  };

  for (let start = 0; start < list.length; start += BATCH) {
    const batch = list.slice(start, start + BATCH);
    const results = await Promise.all(batch.map(async item => {
      const file = item.file;
      const path = item.path || file.name;
      bytes += file.size;
      const head = await readHead(file);
      const kind = detectKind(head);
      const nameKind = classifyName(path);
      const inside = [];
      const record = { path, size: file.size, kind: KIND.UNKNOWN, inside: false };
      const unknown = kind === KIND.UNKNOWN;

      if (kind === KIND.MPQ || (unknown && nameKind === KIND.MPQ)) {
        record.kind = KIND.MPQ;
      } else if (kind === KIND.PUD || (unknown && nameKind === KIND.PUD)) {
        record.kind = KIND.PUD;
      } else if (kind === KIND.DOS || (unknown && nameKind === KIND.DOS)) {
        record.kind = KIND.DOS;
      } else if (kind === KIND.ZIP || (unknown && nameKind === KIND.ZIP)) {
        containers.zip += 1;
        try {
          const listing = await readZipListing(file);
          signals.entries += listing.entries.length;
          collectGameEntries(listing.entries, path, inside);
          if (listing.truncated) inside.push({ path: path + '!<truncated>', size: 0, kind: KIND.UNKNOWN, inside: true });
        } catch (error) { /* unreadable ZIP: report the container only */ }
        record.kind = KIND.ZIP;
      } else if (kind === KIND.RAR || (unknown && nameKind === KIND.RAR)) {
        containers.rar += 1;
        record.kind = KIND.RAR;
      } else if (kind === KIND.SEVENZ || (unknown && nameKind === KIND.SEVENZ)) {
        containers['7z'] += 1;
        record.kind = KIND.SEVENZ;
      } else if (kind === KIND.FREARC || (unknown && nameKind === KIND.FREARC)) {
        signals.freearc += 1;
        record.kind = KIND.FREARC;
        noteSignal(path);
      } else if (kind === KIND.PE || (unknown && nameKind === KIND.PE)) {
        containers.exe += 1;
        signals.exe += 1;
        record.kind = KIND.PE;
        noteSignal(path);
      } else if (nameKind === 'iso' || (file.size >= 17 * ISO_SECTOR && lower(file.name).endsWith('.iso'))) {
        containers.iso += 1;
        try {
          const listing = await readIsoListing(file);
          if (listing) {
            signals.entries += listing.length;
            collectGameEntries(listing, path, inside);
          } else {
            signals.disc += 1;
            inside.push({ path: path + '!<unreadable>', size: 0, kind: KIND.UNKNOWN, inside: true });
          }
        } catch (error) { /* unreadable image */ }
        record.kind = 'iso';
      } else if (nameKind === KIND.DISC || kind === KIND.DISC) {
        let parsed = false;
        if ((lower(file.name).endsWith('.bin') || lower(file.name).endsWith('.img')) && file.size >= 17 * ISO_SECTOR) {
          try {
            const listing = await readIsoListing(file);
            if (listing) {
              parsed = true;
              containers.iso += 1;
              signals.entries += listing.length;
              collectGameEntries(listing, path, inside);
              record.kind = 'iso';
            }
          } catch (error) { /* not a plain ISO9660 binary image */ }
        }
        if (!parsed) {
          signals.disc += 1;
          record.kind = KIND.DISC;
          noteSignal(path);
        }
      }
      return { record, inside };
    }));
    for (const result of results) {
      entries.push(result.record, ...result.inside);
    }
  }

  return summarize(entries, { files: list.length, bytes, containers, signals });
}

export function formatBytes(value) {
  const number = Number(value) || 0;
  if (number < 1024) return number + ' B';
  if (number < 1024 * 1024) return (number / 1024).toFixed(1) + ' KB';
  if (number < 1024 * 1024 * 1024) return (number / (1024 * 1024)).toFixed(1) + ' MB';
  return (number / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}
