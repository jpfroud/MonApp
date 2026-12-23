import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { drawingOffset, pictogramColor } from './icons/color.mjs';
import { iconRows, iconSize, rowBytes } from './icons/drawing.mjs';
import { iconPaths } from './icons/library.mjs';
import { iconDrawing, maxIconLength } from './icons/png.mjs';
import { pictogramIdsByMask } from './pictogram-masks.mjs';

const fingerprint = rows => createHash('sha256').update(rows).digest('base64');
/** Empreinte des pixels de chaque icône déjà rencontrée : le serveur ne la dessine qu’une fois. */
const drawn = new Map();

function isLibraryIcon(drawing) {
  const bytes = Buffer.from(drawing, 'base64');
  const start = /^[^]{31}tEXtIcon\0([a-z\d-]{1,60})[^]{8}IDAT/u.exec(bytes.toString('latin1'));
  const id = start?.[1], path = iconPaths.get(id);
  if (!path) return false;
  const pixels = bytes.subarray(start[0].length, -16);
  // Une image retouchée, ou qui porte un bloc de plus, ne se réécrit pas à l’identique.
  if (iconDrawing(id, pixels) !== drawing) return false;
  let rows;
  try {
    // Une image piégée s’arrête à la taille d’une icône. Aucun octet ne reste caché après les pixels.
    const { buffer, engine } = inflateSync(pixels, { info: true, maxOutputLength: iconSize * rowBytes });
    if (engine.bytesWritten === pixels.length) rows = buffer;
  } catch { return false; }
  if (!rows) return false;
  if (!drawn.has(id)) drawn.set(id, fingerprint(iconRows(path)));
  return fingerprint(rows) === drawn.get(id);
}

/** Icône d’une liste fermée : un des 81 premiers masques, à l’octet près, ou une icône de la bibliothèque, au pixel près. */
export function isPictogram(url) {
  if (!pictogramColor(url)) return false;
  const drawing = url.slice(drawingOffset);
  return pictogramIdsByMask.has(drawing) || url.length <= maxIconLength && isLibraryIcon(drawing);
}

/** Vrai si `next` est la même icône, au même dessin, dans une autre couleur. */
export function recolorsPictogram(url, next) {
  return Boolean(pictogramColor(next)) && next.slice(drawingOffset) === url.slice(drawingOffset) && isPictogram(url);
}
