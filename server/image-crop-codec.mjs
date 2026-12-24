import { crc32 } from 'node:zlib';
import { phrase } from './phrase.mjs';

const maxEncodedLength = 750_000;
const maxDimension = 1_400;
const dataUrl = /^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/iu;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export class ImageCropError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ImageCropError';
    this.code = code;
  }
}

function pngDimensions(bytes) {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(pngSignature) || bytes.readUInt32BE(8) !== 13
    || bytes.toString('latin1', 12, 16) !== 'IHDR') return;
  let hasPixels = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > bytes.length || crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) return;
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    if (type === 'acTL' || type === 'eXIf') return;
    if (type === 'IDAT' && length) hasPixels = true;
    if (type === 'IEND') {
      if (hasPixels && length === 0 && end === bytes.length) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
      return;
    }
    offset = end;
  }
}

function webpDimensions(bytes) {
  if (bytes.length < 20 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP'
    || bytes.readUInt32LE(4) + 8 !== bytes.length) return;
  let canvas;
  let pixels;
  let offset = 12;
  for (; offset + 8 <= bytes.length;) {
    const type = bytes.toString('latin1', offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + length + (length % 2);
    if (end > bytes.length || type === 'ANIM' || type === 'ANMF' || type === 'EXIF') return;
    if (type === 'VP8X') {
      if (offset !== 12 || length !== 10 || (bytes[start] & 0x02) !== 0) return;
      canvas = { width: bytes.readUIntLE(start + 4, 3) + 1, height: bytes.readUIntLE(start + 7, 3) + 1 };
    }
    if (type === 'VP8 ') {
      if (pixels || length < 10 || (bytes[start] & 1) !== 0 || bytes.readUIntLE(start + 3, 3) !== 0x2a019d) return;
      pixels = { width: bytes.readUInt16LE(start + 6) & 0x3fff, height: bytes.readUInt16LE(start + 8) & 0x3fff };
    }
    if (type === 'VP8L') {
      if (pixels || length < 5 || bytes[start] !== 0x2f) return;
      const packed = bytes.readUInt32LE(start + 1);
      if (packed >>> 29) return;
      pixels = { width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 };
    }
    offset = end;
  }
  if (offset !== bytes.length || !pixels || (canvas && (canvas.width !== pixels.width || canvas.height !== pixels.height))) return;
  return pixels;
}

export function inspectImageCropSource(url) {
  const invalid = () => new ImageCropError('image_crop_source_invalid', phrase('Choisissez une image statique PNG ou WebP compatible avec le recadrage.'));
  if (typeof url !== 'string' || url.length > maxEncodedLength) throw invalid();
  const match = dataUrl.exec(url);
  if (match?.[0] !== url) throw invalid();
  const [, mediaType, payload] = match;
  const bytes = Buffer.from(payload, 'base64');
  if (bytes.toString('base64') !== payload) throw invalid();
  const dimensions = mediaType.toLowerCase() === 'png' ? pngDimensions(bytes) : webpDimensions(bytes);
  if (!dimensions?.width || !dimensions.height || dimensions.width > maxDimension || dimensions.height > maxDimension) throw invalid();
  return dimensions;
}

export function validateCropBitmap(sourceUrl, crop, outputUrl) {
  const source = inspectImageCropSource(sourceUrl);
  const { left, top, width, height } = crop ?? {};
  if (![left, top, width, height].every(Number.isSafeInteger) || left < 0 || top < 0
    || width <= 0 || height <= 0 || left + width > source.width || top + height > source.height) {
    throw new ImageCropError('image_crop_out_of_bounds', phrase('Le rectangle de recadrage doit tenir dans l’image.'));
  }
  const full = width === source.width && height === source.height;
  if (full && outputUrl !== sourceUrl) throw new ImageCropError('image_crop_bitmap_mismatch', phrase('L’image entière doit reprendre son original.'));
  const output = full ? source : inspectImageCropSource(outputUrl);
  if (output.width !== width || output.height !== height) {
    throw new ImageCropError('image_crop_bitmap_mismatch', phrase('Les dimensions du bitmap ont changé. Recommencez le recadrage.'));
  }
  return { source, output, full };
}
