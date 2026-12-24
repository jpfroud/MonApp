import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { drawingOffset, iconCropOf, pictogramColor, pictogramPrefix } from './icons/color.mjs';
import { cropRows, iconRows, iconSize, rowBytes } from './icons/drawing.mjs';
import { iconPaths } from './icons/library.mjs';
import { croppedIconPixels, encodeIcon, iconDrawing, maxIconLength } from './icons/png.mjs';
import { pictogramIdsByMask } from './pictogram-masks.mjs';

const fingerprint = rows => createHash('sha256').update(rows).digest('base64');
/** Empreinte des pixels de chaque icône déjà rencontrée : le serveur ne la dessine qu’une fois. */
const drawn = new Map();
/** Pixels des dernières icônes recadrées, 19 Ko chacune : un tableau en répète souvent quelques-unes. */
const recent = new Map();
const keptRows = 200;

function rowsOf(id) {
  const rows = recent.get(id) ?? iconRows(iconPaths.get(id));
  recent.delete(id);
  recent.set(id, rows);
  if (recent.size > keptRows) recent.delete(recent.keys().next().value);
  return rows;
}

/** Lignes d’une image, si elle en contient exactement ce nombre d’octets. */
function inflated(pixels, length) {
  try {
    // Une image piégée s’arrête à la taille d’une icône. Aucun octet ne reste caché après les pixels.
    const { buffer, engine } = inflateSync(pixels, { info: true, maxOutputLength: length });
    if (engine.bytesWritten === pixels.length && buffer.length === length) return buffer;
  } catch { /* Illisible : ce n’est pas une icône. */ }
}

function isLibraryIcon(drawing) {
  const bytes = Buffer.from(drawing, 'base64');
  const start = /^[^]{31}tEXtIcon\0([a-z\d-]{1,60})[^]{8}IDAT/u.exec(bytes.toString('latin1'));
  const id = start?.[1], path = iconPaths.get(id);
  if (!path) return false;
  const pixels = bytes.subarray(start[0].length, -16);
  // Une image retouchée, ou qui porte un bloc de plus, ne se réécrit pas à l’identique.
  if (iconDrawing(id, pixels) !== drawing) return false;
  const rows = inflated(pixels, iconSize * rowBytes);
  if (!rows) return false;
  if (!drawn.has(id)) drawn.set(id, fingerprint(iconRows(path)));
  return fingerprint(rows) === drawn.get(id);
}

function isCroppedIcon(url, crop) {
  if (url.length > maxIconLength || !iconPaths.has(crop.id)) return false;
  const pixels = croppedIconPixels(url.slice(drawingOffset), crop);
  const rows = pixels && inflated(pixels, crop.height * (1 + Math.ceil(crop.width / 2)));
  return Boolean(rows) && rows.equals(cropRows(rowsOf(crop.id), crop));
}

/** Icône d’une liste fermée : un des 81 premiers masques, à l’octet près, ou une icône de la bibliothèque, entière ou recadrée, au pixel près. */
export function isPictogram(url) {
  if (!pictogramColor(url)) return false;
  const crop = iconCropOf(url);
  if (crop) return isCroppedIcon(url, crop);
  const drawing = url.slice(drawingOffset);
  return pictogramIdsByMask.has(drawing) || url.length <= maxIconLength && isLibraryIcon(drawing);
}

/** Vrai si `next` est la même icône, au même dessin et au même cadrage, dans une autre couleur. */
export function recolorsPictogram(url, next) {
  return Boolean(pictogramColor(next)) && next.slice(0, pictogramPrefix.length) === url.slice(0, pictogramPrefix.length)
    && next.slice(drawingOffset) === url.slice(drawingOffset) && isPictogram(url);
}

/** L’icône entière et la partie gardée, retrouvées dans une icône vérifiée ; `undefined` pour toute autre image. */
export function pictogramFrame(url) {
  if (!isPictogram(url)) return;
  const crop = iconCropOf(url);
  if (!crop) return { originalUrl: url, sourceWidth: iconSize, sourceHeight: iconSize, left: 0, top: 0, width: iconSize, height: iconSize };
  const { id, ...region } = crop;
  return { originalUrl: encodeIcon(id, iconPaths.get(id), pictogramColor(url)), sourceWidth: iconSize, sourceHeight: iconSize, ...region };
}

/** Identifiant d’une icône entière vérifiée. */
export function pictogramId(url) {
  if (iconCropOf(url) || !isPictogram(url)) return;
  const drawing = url.slice(drawingOffset);
  return pictogramIdsByMask.get(drawing) ?? /tEXtIcon\0([a-z\d-]{1,60})/u.exec(Buffer.from(drawing, 'base64').toString('latin1'))[1];
}
