// Écrit l’image d’une icône de la bibliothèque. Le bloc de texte « Icon » porte son identifiant.
import { zlibSync } from 'fflate';
import { bytesOf, chunk, croppedPrefix, latin, pictogramPalette, pictogramPrefix } from './color.mjs';
import { cropRows, iconRows } from './drawing.mjs';

/** Longueur maximale d’une icône en caractères. La plus longue de la bibliothèque en compte 3 874. */
export const maxIconLength = 6_000;

const opacities = chunk('tRNS', Uint8Array.from({ length: 15 }, (_, index) => index * 17));
const end = chunk('IEND', new Uint8Array());

/** Ce qui suit la palette : opacités, identifiant et pixels compressés, dans cet ordre et rien d’autre. */
export const iconDrawing = (id, pixels) =>
  btoa([opacities, chunk('tEXt', bytesOf('Icon\0' + id)), chunk('IDAT', pixels), end].map(latin).join(''));

export function encodeIcon(id, path, color) {
  return pictogramPrefix + pictogramPalette(color) + iconDrawing(id, zlibSync(iconRows(path), { level: 9 }));
}

/** Même suite pour une icône recadrée, avec le coin gardé. Une version précédente y voit une image ordinaire. */
export const croppedIconDrawing = (id, { left, top }, pixels) =>
  btoa([opacities, chunk('tEXt', bytesOf('Icon\0' + id)), chunk('tEXt', bytesOf(`Crop\0${left},${top}`)), chunk('IDAT', pixels), end].map(latin).join(''));

/** Image d’une partie d’icône : mêmes pixels que l’icône entière, à leur place. */
export function encodeCroppedIcon(id, path, color, crop) {
  return croppedPrefix(crop.width, crop.height) + pictogramPalette(color)
    + croppedIconDrawing(id, crop, zlibSync(cropRows(iconRows(path), crop), { level: 9 }));
}

/** Pixels compressés d’une icône recadrée, si l’image ne contient rien d’autre que ce qu’elle doit ; `undefined` sinon. */
export function croppedIconPixels(drawing, { id, left, top }) {
  let bytes;
  try { bytes = bytesOf(atob(drawing)); } catch { return; }
  // Opacités, puis les deux blocs de texte et la longueur et le nom du dernier bloc.
  const start = 27 + 12 + 5 + id.length + 12 + 5 + `${left},${top}`.length + 8;
  const pixels = bytes.subarray(start, -16);
  return pixels.length && croppedIconDrawing(id, { left, top }, pixels) === drawing ? pixels : undefined;
}
