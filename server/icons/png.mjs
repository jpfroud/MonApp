// Écrit l’image d’une icône de la bibliothèque. Le bloc de texte « Icon » porte son identifiant.
import { zlibSync } from 'fflate';
import { bytesOf, chunk, latin, pictogramPalette, pictogramPrefix } from './color.mjs';
import { iconRows } from './drawing.mjs';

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
