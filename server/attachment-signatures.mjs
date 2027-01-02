import { everyScript, plainText } from './plain-text.mjs';

/**
 * Le contenu répond-il au type annoncé ? Rien n’est décompressé : pour un document bureautique, seuls les noms de ses parties
 * sont lus, dans l’annuaire du fichier.
 */
const pdf = Buffer.from('%PDF-');
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff]);
const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
const riff = Buffer.from('RIFF');
const zipEntry = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const zipEnd = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const videoBrands = new Set(['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'iso7', 'iso8', 'iso9', 'mp41', 'mp42', 'avc1', 'dash', 'M4V ', 'msdh', 'cmfc', 'cmfs']);
const audioBrands = new Set([...videoBrands, 'M4A ', 'M4B ']);

const startsWith = (data, signature) => data.subarray(0, signature.length).equals(signature);
const latin = (data, start, end) => data.toString('latin1', start, end);

function ebmlInteger(data, offset, end, keepMarker = false) {
  const first = data[offset];
  let marker = 0x80;
  let width = 1;
  while (marker && (first & marker) === 0) { marker >>>= 1; width += 1; }
  if (!marker || width > 4 || offset + width > end) return undefined;
  let value = keepMarker ? first : first & (marker - 1);
  for (let index = 1; index < width; index += 1) value = value * 256 + data[offset + index];
  if (!keepMarker && value === 2 ** (7 * width) - 1) return undefined;
  return { value, end: offset + width };
}

function isWebm(data) {
  if (!startsWith(data, webm)) return false;
  const header = ebmlInteger(data, 4, data.length);
  if (!header || header.value > 4096 || header.end + header.value > data.length) return false;
  const end = header.end + header.value;
  let offset = header.end;
  while (offset < end) {
    const id = ebmlInteger(data, offset, end, true);
    const size = id && ebmlInteger(data, id.end, end);
    if (!size || size.end + size.value > end) return false;
    if (id.value === 0x4282) return size.value === 4 && latin(data, size.end, size.end + 4) === 'webm';
    offset = size.end + size.value;
  }
  return false;
}

function isMp4(data, brands) {
  if (data.length < 16 || latin(data, 4, 8) !== 'ftyp') return false;
  const end = data.readUInt32BE(0);
  if (end < 16 || end > data.length || end > 4096 || end % 4 !== 0) return false;
  if (brands.has(latin(data, 8, 12))) return true;
  for (let offset = 16; offset < end; offset += 4) if (brands.has(latin(data, offset, offset + 4))) return true;
  return false;
}

/** Une piste déclarée « vide » (image) ou « soun » (son) : ni une vidéo ne se range parmi les sons, ni un son parmi les vidéos. */
function hasTrack(data, kind) {
  for (let at = data.indexOf('hdlr'); at >= 0; at = data.indexOf('hdlr', at + 4)) if (latin(data, at + 12, at + 16) === kind) return true;
  return false;
}

function isMp3(data) {
  if (data.length < 10) return false;
  if (latin(data, 0, 3) === 'ID3') return data[3] >= 2 && data[3] <= 4 && [6, 7, 8, 9].every(index => data[index] < 0x80);
  // Trame MPEG de couche III : débit et fréquence renseignés.
  return data[0] === 0xff && (data[1] & 0xe6) === 0xe2 && (data[1] & 0x18) !== 0x08 && ![0x00, 0xf0].includes(data[2] & 0xf0) && (data[2] & 0x0c) !== 0x0c;
}

/** Position de l’annuaire d’une archive entière, sur un seul volume, sans rien avant ni après. */
function zipDirectory(data) {
  if (!startsWith(data, zipEntry) && !startsWith(data, zipEnd)) return undefined;
  const lowest = Math.max(0, data.length - 22 - 0xffff);
  for (let end = data.lastIndexOf(zipEnd); end >= lowest; end = end ? data.lastIndexOf(zipEnd, end - 1) : -1) {
    if (end + 22 > data.length || end + 22 + data.readUInt16LE(end + 20) !== data.length) continue;
    const count = data.readUInt16LE(end + 10);
    const size = data.readUInt32LE(end + 12);
    const start = data.readUInt32LE(end + 16);
    if (data.readUInt32LE(end + 4) || count !== data.readUInt16LE(end + 8) || count === 0xffff || start + size !== end) return undefined;
    return { start, end: start + size, count };
  }
  return undefined;
}

function zipNames(data) {
  const directory = zipDirectory(data);
  if (!directory || directory.count > 10_000) return undefined;
  const names = [];
  let offset = directory.start;
  for (let index = 0; index < directory.count; index += 1) {
    if (offset + 46 > directory.end || data.readUInt32LE(offset) !== 0x02014b50) return undefined;
    const nameEnd = offset + 46 + data.readUInt16LE(offset + 28);
    const next = nameEnd + data.readUInt16LE(offset + 30) + data.readUInt16LE(offset + 32);
    if (next > directory.end) return undefined;
    names.push(latin(data, offset + 46, nameEnd).replaceAll('\\', '/').toLowerCase());
    offset = next;
  }
  // Un compte trop petit cacherait les dernières parties, donc des macros.
  return offset === directory.end ? names : undefined;
}

const macros = /(?:^|\/)(?:vba[^/]*\.(?:bin|xml)|macrosheets\/.*|activex\/.*)$/u;
const officeParts = new Map([['wordprocessingml.document', 'word/'], ['spreadsheetml.sheet', 'xl/'], ['presentationml.presentation', 'ppt/']]);

function officeDocument(data, format) {
  const names = zipNames(data);
  const folder = officeParts.get(format);
  if (!names?.includes('[content_types].xml') || !names.some(name => name.startsWith(folder))) return 'mismatch';
  return names.some(name => macros.test(name)) ? 'macros' : 'valid';
}

function openDocument(data, type) {
  // La norme place le type en clair dans la première partie du fichier.
  const names = zipNames(data);
  if (!names || latin(data, 30, 38) !== 'mimetype' || data.readUInt16LE(26) !== 8 || data.readUInt16LE(8) !== 0) return 'mismatch';
  const start = 38 + data.readUInt16LE(28);
  if (latin(data, start, start + type.length) !== type || data.readUInt32LE(18) !== type.length) return 'mismatch';
  return names.some(name => /(?:^|\/)(?:basic|scripts)\/./u.test(name)) ? 'macros' : 'valid';
}

/** Un document à macros ne passe pas en changeant d’extension. Ce que l’archive contient d’autre n’est pas regardé. */
function archive(data) {
  const names = zipNames(data);
  if (!names) return 'mismatch';
  return names.includes('[content_types].xml') && names.some(name => macros.test(name)) ? 'macros' : 'valid';
}

/** Un PDF sans octet binaire se lit comme un texte, même précédé d’autre chose, et une archive peut suivre une marque d’UTF-16 : chacun garde son type, dont dépendent les fichiers fermés aux invités. */
function isText(data) {
  if (/%PDF-\d\.\d|PK\u0003\u0004/u.test(latin(data, 0, 1024))) return false;
  return plainText(data, everyScript) !== undefined;
}

/** « valid », « mismatch » ou « macros ». */
export function inspectAttachment(data, type) {
  if (type.startsWith('application/vnd.openxmlformats-officedocument.')) return officeDocument(data, type.slice(46));
  if (type.startsWith('application/vnd.oasis.opendocument.')) return openDocument(data, type);
  if (type === 'application/zip') return archive(data);
  const valid = {
    'application/pdf': () => startsWith(data, pdf),
    'image/png': () => startsWith(data, png),
    'image/jpeg': () => startsWith(data, jpeg),
    'image/webp': () => startsWith(data, riff) && latin(data, 8, 12) === 'WEBP',
    'audio/wav': () => startsWith(data, riff) && latin(data, 8, 12) === 'WAVE',
    'audio/mpeg': () => isMp3(data),
    'audio/mp4': () => isMp4(data, audioBrands) && !hasTrack(data, 'vide'),
    'video/webm': () => isWebm(data),
    'video/mp4': () => isMp4(data, videoBrands) && (hasTrack(data, 'vide') || !hasTrack(data, 'soun')),
  }[type] ?? (() => isText(data));
  return valid() ? 'valid' : 'mismatch';
}
