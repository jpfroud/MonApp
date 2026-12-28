import { t } from './i18n/text.ts';
export const officePackageLimits = Object.freeze({
  archiveBytes: 32 * 1024 ** 2,
  expandedBytes: 64 * 1024 ** 2,
  entries: 512,
});

export const powerPointImportLimits = officePackageLimits;

export interface OfficePackage {
  paths: readonly string[];
  read(path: string, maxBytes: number): Uint8Array | undefined;
}

type ZipEntry = { path: string; at: number; data: number; compressed: number; expanded: number; crc: number; method: number };
const localFile = 0x04034b50;
const directoryFile = 0x02014b50;
const directoryEnd = 0x06054b50;
const supportedFlags = 0x080e;
const deflateChunkBytes = 8 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });

function pathOf(bytes: Uint8Array, invalidArchive: () => never) {
  let path: string;
  try { path = decoder.decode(bytes); } catch { return invalidArchive(); }
  if (!path || path.length > 220) invalidArchive();
  const parts = path.replace(/\/$/u, '').split('/');
  if (parts.some(part => !/^[\w.\[\]~%-]+$/u.test(part))) invalidArchive();
  for (const part of parts) {
    let decoded: string;
    try { decoded = decodeURIComponent(part); } catch { return invalidArchive(); }
    if (decoded === '.' || decoded === '..' || /[/\\:\u0000-\u001f\u007f]/u.test(decoded)) invalidArchive();
  }
  return path;
}

function crcTable() {
  const values = new Uint32Array(256);
  for (let n = 0; n < values.length; n++) {
    let remainder = n;
    for (let bit = 0; bit < 8; bit++) remainder = (remainder >>> 1) ^ (remainder & 1 ? 0xedb88320 : 0);
    values[n] = remainder;
  }
  return values;
}

const crcValues = crcTable();

function checksum(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const value of bytes) crc = (crc >>> 8) ^ crcValues[(crc ^ value) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

/** Classeur où PowerPoint range les chiffres d’un graphique : seul contenu incorporé admis, sans être ouvert. */
export const chartDataBook = /^ppt\/embeddings\/[^/]+\.xlsx$/iu;

function zipEntries(bytes: Uint8Array, format: string, invalidArchive: () => never) {
  if (bytes.byteLength > officePackageLimits.archiveBytes) throw new Error(t('Le fichier {format} dépasse 32 Mio.', { format }));
  if (bytes.byteLength < 22) invalidArchive();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (at: number) => view.getUint16(at, true);
  const long = (at: number) => view.getUint32(at, true);
  let end = bytes.byteLength - 22;
  const earliestEnd = Math.max(0, end - 0xffff);
  while (end >= earliestEnd && (long(end) !== directoryEnd || end + 22 + word(end + 20) !== bytes.byteLength)) end--;
  if (end < earliestEnd || long(0) !== localFile || word(end + 4) || word(end + 6) || word(end + 8) !== word(end + 10)) invalidArchive();
  const count = word(end + 10);
  const directory = long(end + 16);
  if (count === 0 || count > officePackageLimits.entries || directory + long(end + 12) !== end) invalidArchive();

  const found = new Map<string, ZipEntry>();
  const ignored = new Set<string>();
  let offset = directory;
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || long(offset) !== directoryFile) invalidArchive();
    const flags = word(offset + 8);
    const method = word(offset + 10);
    const crc = long(offset + 16);
    const compressed = long(offset + 20);
    const expanded = long(offset + 24);
    const filenameSize = word(offset + 28);
    const next = offset + 46 + filenameSize + word(offset + 30) + word(offset + 32);
    const at = long(offset + 42);
    if (next > end || word(offset + 34) || at + 30 > directory) invalidArchive();
    if (flags & ~supportedFlags) throw new Error(t('Le fichier {format} est chiffré ou utilise une compression incompatible.', { format }));
    if (method !== 0 && method !== 8) throw new Error(t('Le fichier {format} utilise une compression incompatible.', { format }));
    const path = pathOf(bytes.subarray(offset + 46, offset + 46 + filenameSize), invalidArchive);
    const key = path.toLowerCase();
    if (found.has(key)) invalidArchive();
    const chartData = format === 'PowerPoint' && chartDataBook.test(path);
    if (!chartData && /(?:^|\/)(?:vbaProject\.bin|vbaData\.xml|activeX|embeddings)(?:\/|$)/iu.test(path)) {
      throw new Error(t('Le fichier contient une macro ou un objet incorporé actif.'));
    }
    if (long(at) !== localFile || word(at + 6) !== flags || word(at + 8) !== method || word(at + 26) !== filenameSize) invalidArchive();
    const data = at + 30 + filenameSize + word(at + 28);
    if (data + compressed > directory || pathOf(bytes.subarray(at + 30, at + 30 + filenameSize), invalidArchive) !== path) invalidArchive();
    if (!(flags & 8) && (long(at + 14) !== crc || long(at + 18) !== compressed || long(at + 22) !== expanded)) invalidArchive();
    if (method === 0 && compressed !== expanded || method === 8 && compressed < 2) invalidArchive();
    total += expanded;
    if (total > officePackageLimits.expandedBytes) throw new Error(t('Le contenu décompressé du fichier {format} dépasse 64 Mio.', { format }));
    if (chartData) ignored.add(key);
    found.set(key, { path, at, data, compressed, expanded, crc, method });
    offset = next;
  }
  if (offset !== end) invalidArchive();
  const ordered = [...found.values()].sort((a, b) => a.at - b.at);
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i - 1].data + ordered[i - 1].compressed > ordered[i].at) invalidArchive();
  }
  // Comme absents : rien ne peut les lire ensuite.
  for (const key of ignored) found.delete(key);
  return found;
}

export async function openOfficePackage(bytes: Uint8Array, format: 'PowerPoint' | 'Visio' | 'Excel' | 'Word'): Promise<OfficePackage> {
  function invalidArchive(): never {
    throw new Error(t('Le fichier {format} est incomplet ou invalide.', { format }));
  }

  const entries = zipEntries(bytes, format, invalidArchive);
  const { Inflate } = await import('fflate');
  return {
    paths: [...entries.values()].map(entry => entry.path),
    read(path, maxBytes) {
      const entry = entries.get(path.toLowerCase());
      if (!entry || entry.path.endsWith('/')) return undefined;
      if (entry.expanded > maxBytes) throw new Error(t('Un élément du fichier {format} dépasse la taille disponible.', { format }));
      const compressed = bytes.subarray(entry.data, entry.data + entry.compressed);
      if (entry.method === 0) {
        if (checksum(compressed) !== entry.crc) invalidArchive();
        return compressed;
      }
      const part = new Uint8Array(entry.expanded);
      let written = 0;
      const inflater = new Inflate(chunk => {
        if (written + chunk.length > part.length) invalidArchive();
        part.set(chunk, written);
        written += chunk.length;
      });
      try {
        for (let start = 0; start < compressed.length; start += deflateChunkBytes) {
          const end = Math.min(start + deflateChunkBytes, compressed.length);
          inflater.push(compressed.subarray(start, end), end === compressed.length);
        }
      } catch { return invalidArchive(); }
      if (written !== entry.expanded || checksum(part) !== entry.crc) invalidArchive();
      return part;
    },
  };
}

export type PowerPointPackage = OfficePackage;

export function openPowerPointPackage(bytes: Uint8Array) {
  return openOfficePackage(bytes, 'PowerPoint');
}
