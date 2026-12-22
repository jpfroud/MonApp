import { drawingOffset, pictogramColor } from './icons/color.mjs';
import { iconPaths } from './icons/library.mjs';
import { drawsIcon, readIcon } from './icons/png.mjs';
import { pictogramIdsByMask } from './pictogram-masks.mjs';

/** Icône d’une liste fermée : un des 81 premiers masques, à l’octet près, ou une icône de la bibliothèque, au pixel près. */
export function isPictogram(url) {
  if (!pictogramColor(url)) return false;
  if (pictogramIdsByMask.has(url.slice(drawingOffset))) return true;
  const icon = readIcon(url);
  const path = icon && iconPaths.get(icon.id);
  return Boolean(path) && drawsIcon(icon.pixels, path);
}

/** Vrai si `next` est la même icône, au même dessin, dans une autre couleur. */
export function recolorsPictogram(url, next) {
  return Boolean(pictogramColor(next)) && next.slice(drawingOffset) === url.slice(drawingOffset) && isPictogram(url);
}
