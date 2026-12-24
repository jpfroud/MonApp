// La couleur d’une icône posée. Une icône est un PNG de 192 × 192 : une couleur, seize opacités, et seule sa palette dépend
// de la couleur. Module sans dépendance : l’interface le charge avec le tableau.

// Signature et IHDR. L’en-tête (33 octets), la palette (60) et les opacités (27) finissent chacun sur une frontière Base64.
export const pictogramPrefix = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAADABAMAAACg8nE0';
/** Tout ce qui suit la palette : opacités, identifiant, cadrage éventuel et pixels. */
export const drawingOffset = pictogramPrefix.length + 80;

/** Un octet par caractère, dans les deux sens. */
export const latin = bytes => String.fromCharCode(...bytes);
export const bytesOf = text => Uint8Array.from(text, letter => letter.charCodeAt(0));

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return ~crc;
}

/** Un bloc PNG : longueur, type, données et somme de contrôle. */
export function chunk(type, data) {
  const block = new Uint8Array(12 + data.length);
  const view = new DataView(block.buffer);
  view.setUint32(0, data.length);
  block.set(bytesOf(type), 4);
  block.set(data, 8);
  view.setUint32(8 + data.length, crc32(block.subarray(4, 8 + data.length)));
  return block;
}

export function pictogramPalette(color) {
  if (!/^#[\da-f]{6}$/iu.test(color)) throw new RangeError('Couleur d’icône invalide.');
  const rgb = Number.parseInt(color.slice(1), 16);
  return btoa(latin(chunk('PLTE', Uint8Array.from({ length: 48 }, (_, index) => rgb >>> 16 - 8 * (index % 3)))));
}

const side = 192;
/** Début commun à toute image PNG de moins de 65 536 pixels de côté, en caractères. */
const pngStart = pictogramPrefix.slice(0, 'data:image/png;base64,'.length + 24);

/** Début de l’image d’une icône recadrée : le même en-tête, à la taille gardée. */
export function croppedPrefix(width, height) {
  const size = new Uint8Array(13);
  const view = new DataView(size.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  size.set([4, 3], 8);
  return 'data:image/png;base64,' + btoa('\x89PNG\r\n\x1a\n' + latin(chunk('IHDR', size)));
}

/**
 * Ce que dit d’elle-même l’image d’une icône recadrée : l’icône, et la partie gardée sur ses 192 pixels de côté.
 * Rien n’est vérifié ici : `isPictogram` au serveur et `sameCroppedDrawing` dans la page relisent les pixels.
 */
export function iconCropOf(url) {
  if (typeof url !== 'string' || url.length <= drawingOffset || !url.startsWith(pngStart) || url.startsWith(pictogramPrefix)) return;
  const size = url.slice(pngStart.length, pictogramPrefix.length), tags = url.slice(drawingOffset, drawingOffset + 176);
  if (tags.length % 4 || !/^[a-zA-Z\d+/]+={0,2}$/u.test(size + tags)) return;
  // Largeur sur deux octets, puis hauteur sur quatre.
  const bytes = bytesOf(atob(size)), width = bytes[1], height = bytes[5];
  const tag = /^[^]{31}tEXtIcon\0([a-z\d-]{1,60})[^]{8}tEXtCrop\0(\d{1,3}),(\d{1,3})[^]{4}/u.exec(atob(tags));
  if (!tag) return;
  const left = Number(tag[2]), top = Number(tag[3]);
  if (!width || !height || left + width > side || top + height > side || url.slice(0, pictogramPrefix.length) !== croppedPrefix(width, height)) return;
  return { id: tag[1], left, top, width, height };
}

/** Vrai pour une image qui se dit être une icône, entière ou recadrée. */
export const looksLikeIcon = url => typeof url === 'string' && (url.startsWith(pictogramPrefix) || Boolean(iconCropOf(url)));

/** Couleur d’une image au format des icônes, entière ou recadrée ; `undefined` pour toute autre image. */
export function pictogramColor(url) {
  if (typeof url !== 'string' || url.length <= drawingOffset || !looksLikeIcon(url)) return;
  const palette = url.slice(pictogramPrefix.length, drawingOffset);
  if (!/^[a-zA-Z\d+/]{80}$/u.test(palette)) return;
  const color = '#' + Array.from(atob(palette.slice(0, 16)).slice(8, 11), letter => letter.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  if (pictogramPalette(color) === palette) return color;
}

/** La même icône dans une autre couleur, sans toucher aux pixels. */
export function recolorPictogram(url, color) {
  return url.slice(0, pictogramPrefix.length) + pictogramPalette(color) + url.slice(drawingOffset);
}

/** Vrai pour une icône de la bibliothèque, qui porte son identifiant ; faux pour les 81 premières. */
export function namesItsIcon(url) {
  const start = drawingOffset + 36;
  return /^[a-zA-Z\d+/]{12}$/u.test(url.slice(start, start + 12)) && atob(url.slice(start, start + 12)).slice(4, 8) === 'tEXt';
}
