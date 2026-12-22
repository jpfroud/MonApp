// Écrit et relit l’image d’une icône de la bibliothèque. Le bloc de texte « Icon » porte son identifiant.
import { unzlibSync, zlibSync } from 'fflate';
import { bytesOf, chunk, drawingOffset, latin, pictogramColor, pictogramPalette, pictogramPrefix } from './color.mjs';
import { iconRows } from './drawing.mjs';

/** Longueur maximale d’une icône en caractères. La plus longue de la bibliothèque en compte 3 874. */
export const maxIconLength = 6_000;

const opacities = chunk('tRNS', Uint8Array.from({ length: 15 }, (_, index) => index * 17));
const end = chunk('IEND', new Uint8Array());
const label = id => chunk('tEXt', bytesOf('Icon\0' + id));

function adler32(bytes) {
  let low = 1, high = 0;
  for (const byte of bytes) {
    low = (low + byte) % 65521;
    high = (high + low) % 65521;
  }
  return high * 65536 + low;
}

export function encodeIcon(id, path, color) {
  const blocks = [opacities, label(id), chunk('IDAT', zlibSync(iconRows(path), { level: 9 })), end];
  return pictogramPrefix + pictogramPalette(color) + btoa(blocks.map(latin).join(''));
}

/** Identifiant annoncé par une image et pixels encore compressés. Rien n’est décompressé ici, et rien n’est encore vérifié. */
export function readIcon(url) {
  if (!pictogramColor(url) || url.length > maxIconLength) return;
  const drawing = url.slice(drawingOffset);
  let bytes;
  try { bytes = bytesOf(atob(drawing)); } catch { return; }
  const start = opacities.length;
  if (bytes.length < start + end.length + 40) return;
  const id = latin(bytes.subarray(start + 13, start + 8 + new DataView(bytes.buffer).getUint32(start)));
  if (!/^[a-z\d]+(?:-[a-z\d]+)*$/u.test(id) || id.length > 60) return;
  const mark = label(id);
  const pixels = bytes.subarray(start + mark.length + 8, -end.length - 4);
  if (pixels.length < 8) return;
  // Ces blocs, dans cet ordre et rien d’autre : une image retouchée ne se réécrit pas à l’identique.
  if (btoa([opacities, mark, chunk('IDAT', pixels), end].map(latin).join('')) === drawing) return { id, pixels };
}

/** Vrai si chaque pixel est celui que donne ce tracé. */
export function drawsIcon(pixels, path) {
  const expected = iconRows(path);
  let rows;
  // Un octet de plus que prévu suffit à reconnaître une image trop longue.
  try { rows = unzlibSync(pixels, { out: new Uint8Array(expected.length + 1) }); } catch { return false; }
  return rows.length === expected.length && expected.every((byte, index) => rows[index] === byte)
    && new DataView(pixels.buffer, pixels.byteOffset + pixels.length - 4).getUint32(0) === adler32(expected);
}
