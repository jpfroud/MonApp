import { pictogramIdsByMask as byMask } from './pictogram-masks.mjs';

const pictogramMasks = new Map(Array.from(byMask, ([mask, id]) => [id, mask]));
// PNG signature and IHDR for a 192 × 192 image with 4-bit palette indices.
// Both header (33 bytes) and PLTE (60 bytes) end on a Base64 boundary.
const prefix = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAADABAMAAACg8nE0';
const maskOffset = prefix.length + 80;
const maxLength = maskOffset + Math.max(...Array.from(byMask.keys(), mask => mask.length));

function palette(color) {
  const bytes = new Uint8Array(60);
  bytes.set([0, 0, 0, 48, 80, 76, 84, 69]); // 16 RGB entries, chunk name PLTE.
  const rgb = Number.parseInt(color.slice(1), 16);
  for (let i = 8; i < 56; i += 3) {
    bytes[i] = rgb >>> 16;
    bytes[i + 1] = rgb >>> 8;
    bytes[i + 2] = rgb;
  }
  // PNG CRC-32 covers the chunk name and its payload.
  let crc = -1;
  for (let i = 4; i < 56; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  new DataView(bytes.buffer).setUint32(56, ~crc);
  return btoa(String.fromCharCode(...bytes));
}

export function encodePictogram(id, color) {
  const mask = pictogramMasks.get(id);
  if (!mask || !/^#[\da-f]{6}$/iu.test(color)) throw new RangeError('Pictogramme ou couleur invalide.');
  return prefix + palette(color) + mask;
}

export function decodePictogram(url) {
  if (typeof url !== 'string' || url.length > maxLength || !url.startsWith(prefix)) return;
  const id = byMask.get(url.slice(maskOffset));
  if (!id) return;
  // Read only the first RGB triple. Rebuild and compare the entire PNG, including all CRCs.
  const start = url.slice(prefix.length, prefix.length + 16);
  if (!/^[a-zA-Z0-9+/]{16}$/u.test(start)) return;
  const rgb = atob(start).slice(8, 11);
  const color = '#' + Array.from(rgb, byte => byte.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  if (encodePictogram(id, color) === url) return { id, color };
}
