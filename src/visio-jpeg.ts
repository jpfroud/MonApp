import { inspectJpegStructure } from '../server/jpeg-structure.mjs';
import { t } from './i18n/text.ts';

const startOfFrame = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

export function invalidVisioJpeg() {
  return new Error(t('Une image JPEG du dessin Visio est invalide.'));
}

function exifOrientation(bytes: Uint8Array): number {
  if (bytes.length < 8) throw invalidVisioJpeg();
  const tiff = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const order = tiff.getUint16(0);
  const little = order === 0x4949;
  if ((!little && order !== 0x4d4d) || tiff.getUint16(2, little) !== 42) throw invalidVisioJpeg();
  const directory = tiff.getUint32(4, little);
  if (directory < 8 || directory + 2 > tiff.byteLength) throw invalidVisioJpeg();
  const entries = tiff.getUint16(directory, little);
  const first = directory + 2;
  if (first + 12 * entries + 4 > tiff.byteLength) throw invalidVisioJpeg();
  let orientation;
  for (let entry = first; entry < first + 12 * entries; entry += 12) {
    if (tiff.getUint16(entry, little) !== 0x0112) continue;
    if (orientation !== undefined || tiff.getUint16(entry + 2, little) !== 3 || tiff.getUint32(entry + 4, little) !== 1) {
      throw invalidVisioJpeg();
    }
    orientation = tiff.getUint16(entry + 8, little);
    if (orientation < 1 || orientation > 8) throw invalidVisioJpeg();
  }
  return orientation ?? 1;
}

function supportsVisioJpegProfile(bytes: Uint8Array) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8
    || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) throw invalidVisioJpeg();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let frame: { profile?: 'baseline' | 'progressive'; components: number } | undefined;
  // Select the supported profile from the header. The shared validator checks tables and scans for admitted images.
  for (let offset = 2; offset < bytes.length - 2;) {
    if (bytes[offset++] !== 0xff) throw invalidVisioJpeg();
    while (bytes[offset] === 0xff) offset++;
    const code = bytes[offset++];
    if (code < 0xc0 || (code >= 0xd0 && code <= 0xd8) || code === 0xdc || code === 0xde || code === 0xdf
      || code === 0xd9 || offset + 2 > bytes.length - 2) throw invalidVisioJpeg();
    const length = view.getUint16(offset);
    const data = offset + 2;
    const end = offset + length;
    if (length < 2 || end > bytes.length - 2) throw invalidVisioJpeg();
    offset = end;

    if (startOfFrame.has(code)) {
      if (frame || length < 11) throw invalidVisioJpeg();
      const precision = view.getUint8(data);
      const height = view.getUint16(data + 1);
      const width = view.getUint16(data + 3);
      const count = view.getUint8(data + 5);
      if (!width || !height || !count || length !== 8 + count * 3 || (code === 0xc0 && precision !== 8)) throw invalidVisioJpeg();
      let profile: 'baseline' | 'progressive' | undefined;
      if (count === 1 || count === 3) {
        if (code === 0xc0) profile = 'baseline';
        else if (code === 0xc2 && precision === 8) profile = 'progressive';
      }
      frame = { components: count, profile };
    } else if (code === 0xda) {
      if (!frame || length < 8 || end >= bytes.length - 2) throw invalidVisioJpeg();
      const count = bytes[data];
      if (!count || count > frame.components || length !== 6 + count * 2) throw invalidVisioJpeg();
      return frame.profile === 'progressive' || (frame.profile === 'baseline' && count === frame.components);
    }
  }
  throw invalidVisioJpeg();
}

export function inspectVisioJpeg(bytes: Uint8Array, maxBytes: number, validateDimensions: (width: number, height: number) => void) {
  if (bytes.length > maxBytes) throw invalidVisioJpeg();
  if (!supportsVisioJpegProfile(bytes)) return undefined;
  let orientation: number | undefined;
  const size = inspectJpegStructure(bytes, {
    maxBytes, invalidJpeg: invalidVisioJpeg, validateDimensions, requireStableProgressiveQuantizers: true,
    validateMetadata(marker, payload, _first, beforeScan) {
      if (marker !== 0xe1 || payload.length < 4) return true;
      const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
      if (view.getUint32(0) !== 0x45786966) return true; // Other APP1 formats, such as XMP, are not EXIF.
      if (!beforeScan || orientation !== undefined || payload.length < 6 || view.getUint16(4)) return false;
      orientation = exifOrientation(payload.subarray(6));
      return true;
    },
  });
  return { ...size, orientation: orientation ?? 1 };
}
