import { createHash } from 'node:crypto';
import { inspectJpegStructure, isJfifSegment } from './jpeg-structure.mjs';
import { coordinate, invalid, isRecord, operationInput, RequestError } from './validation.mjs';

export const attachmentPagesBodyLimit = 480 * 1024;
/** Extractions de pages gardées par tableau. Rien pour toute l’installation : une équipe qui importe beaucoup n’en prive pas les autres. */
export const attachmentPageReceiptLimit = 2_000;
const maximumPages = 30;
const maximumRasterSide = 1600;
const maximumRasterPixels = 40_000_000;
const maximumObjectSide = 720;
const spacing = 840;
const jpegPrefix = 'data:image/jpeg;base64,';
const exifHeader = Buffer.from('Exif\0\0', 'ascii');
const iccHeader = Buffer.from('ICC_PROFILE\0', 'ascii');
const adobeHeader = Buffer.from('Adobe', 'ascii');
const requestPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const requestFields = ['requestId', 'x', 'y', 'pages'];
const pageFields = ['number', 'w', 'h', 'url'];
const invalidPages = () => invalid('La sélection de pages PDF est invalide.');
const invalidJpeg = () => invalid('Chaque page doit être un JPEG valide de 1 600 pixels maximum par côté.');

export const attachmentPageReceiptSchema = `
  CREATE TABLE IF NOT EXISTS board_attachment_page_receipts (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL CHECK (length(request_id) = 36),
    actor_id TEXT NOT NULL REFERENCES users(id),
    request_digest TEXT NOT NULL CHECK (length(request_digest) = 64 AND request_digest NOT GLOB '*[^0-9a-f]*'),
    first_revision INTEGER NOT NULL CHECK (first_revision > 0),
    last_revision INTEGER NOT NULL CHECK (last_revision >= first_revision),
    PRIMARY KEY (board_id, request_id)
  ) STRICT, WITHOUT ROWID;
`;

export function attachmentPagesTooLarge() {
  return new RequestError(413, 'attachment_pages_too_large', 'Les images dépassent la capacité d’une insertion. Réduisez le nombre de pages.');
}

function hasFields(value, keys) {
  return isRecord(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function isExifSegment(bytes) {
  if (bytes.length < 14 || !bytes.subarray(0, 6).equals(exifHeader)) return false;
  const signature = bytes.readUInt32BE(6);
  const directory = signature === 0x49492a00 ? bytes.readUInt32LE(10)
    : signature === 0x4d4d002a ? bytes.readUInt32BE(10) : 0;
  return directory >= 8 && directory + 8 <= bytes.length;
}

const pageJpeg = {
  maxBytes: attachmentPagesBodyLimit,
  maxMetadataBytes: 32 * 1024,
  invalidJpeg,
  validateDimensions(width, height) {
    if (!width || !height || width > maximumRasterSide || height > maximumRasterSide) throw invalidJpeg();
  },
  validateMetadata(marker, bytes, _first, beforeScan) {
    if (!beforeScan) return false;
    switch (marker) {
      case 0xe0: return isJfifSegment(bytes);
      case 0xe1: return isExifSegment(bytes);
      case 0xe2: return bytes.length > 14 && bytes.subarray(0, 12).equals(iccHeader) && bytes[12] > 0 && bytes[12] <= bytes[13];
      case 0xee: return bytes.length === 12 && bytes.subarray(0, 5).equals(adobeHeader) && bytes[11] <= 2;
      default: return false;
    }
  },
};

function rasterJpeg(url) {
  if (typeof url !== 'string' || url.length > attachmentPagesBodyLimit || !url.startsWith(jpegPrefix)) throw invalidJpeg();
  const base64 = url.slice(jpegPrefix.length);
  if (base64.length % 4 !== 0 || !/^[a-z0-9+/]+={0,2}$/iu.test(base64)) throw invalidJpeg();
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('base64') !== base64) throw invalidJpeg();
  return inspectJpegStructure(bytes, pageJpeg);
}

export function attachmentPagesInput(input) {
  if (!hasFields(input, requestFields)) throw invalidPages();
  const { requestId, x, y, pages } = input;
  if (typeof requestId !== 'string' || !requestPattern.test(requestId) || !Number.isSafeInteger(x) || !Number.isSafeInteger(y)
    || !Array.isArray(pages) || pages.length < 1 || pages.length > maximumPages) throw invalidPages();
  const origin = { x: coordinate(x), y: coordinate(y) };
  let previous = 0;
  let pixels = 0;
  const selection = Array.from(pages, page => {
    if (!hasFields(page, pageFields)) throw invalidPages();
    const { number, w, h, url } = page;
    if (!Number.isSafeInteger(number) || number <= previous
      || ![w, h].every(size => Number.isSafeInteger(size) && size >= 1 && size <= maximumObjectSide)) throw invalidPages();
    previous = number;
    const { width, height } = rasterJpeg(url);
    pixels += width * height;
    if (pixels > maximumRasterPixels) throw attachmentPagesTooLarge();
    return { number, w, h, url };
  });
  return { requestId, ...origin, pages: selection };
}

export function attachmentPageOperations(boardId, userId, { requestId, x, y, pages }) {
  const entry = createHash('sha256').update(JSON.stringify([boardId, userId, requestId])).digest('hex');
  return pages.flatMap(({ number, w, h, url }, index) => {
    const prefix = `pdf-page-${entry}-${index}`;
    const frameId = `${prefix}-frame`;
    const area = { x: x + (index % 3) * spacing, y: y + Math.floor(index / 3) * spacing, w, h };
    return [
      { id: `${prefix}-add-frame`, kind: 'create', object: { id: frameId, type: 'frame', ...area, fill: '#ffffff', text: `Page ${number}` } },
      { id: `${prefix}-add-image`, kind: 'create', object: { id: `${prefix}-image`, type: 'image', ...area, frameParentId: frameId, layer: 1, url } },
    ].map(operationInput);
  });
}
