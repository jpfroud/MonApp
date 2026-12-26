/** Une image de quelques kilo-octets peut annoncer un milliard de pixels : chaque navigateur qui l’affiche les réserverait. */
export const picturePixelLimit = 20_000_000;

/** Segments JPEG qui portent les dimensions ; 0xc4, 0xc8 et 0xcc sont d’autres marqueurs de la même plage. */
const isJpegFrame = marker => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

function jpegPixels(bytes) {
  let largest = 0;
  const view = new DataView(bytes.buffer);
  for (let at = 2; at + 9 < bytes.length;) {
    // Un navigateur saute ce qui traîne entre deux segments : le lire autrement laisserait passer une image piégée.
    at = bytes.indexOf(0xff, at);
    if (at < 0) break;
    const marker = bytes[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0 || marker === 1 || marker >= 0xd0 && marker <= 0xd8) { at += 2; continue; }
    if (marker === 0xd9 || at + 9 > bytes.length) break;
    if (isJpegFrame(marker)) largest = Math.max(largest, view.getUint16(at + 5) * view.getUint16(at + 7));
    at += 2 + Math.max(2, view.getUint16(at + 2));
  }
  return largest;
}

const latin1 = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to));

/** L’écran annoncé peut mentir : un navigateur l’agrandit à la taille de ses images. */
function gifPixels(bytes) {
  if (bytes.length < 13) return 0;
  const view = new DataView(bytes.buffer);
  let [width, height] = [view.getUint16(6, true), view.getUint16(8, true)];
  const colors = flags => flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0;
  const afterBlocks = at => { while (at < bytes.length && bytes[at]) at += bytes[at] + 1; return at + 1; };
  for (let at = 13 + colors(bytes[10]); at + 10 <= bytes.length;) {
    if (bytes[at] === 0x21) at = afterBlocks(at + 2);
    else if (bytes[at] === 0x2c) {
      width = Math.max(width, view.getUint16(at + 1, true) + view.getUint16(at + 5, true));
      height = Math.max(height, view.getUint16(at + 3, true) + view.getUint16(at + 7, true));
      at = afterBlocks(at + 11 + colors(bytes[at + 9]));
    } else break;
  }
  return width * height;
}

function webpPixels(bytes) {
  if (bytes.length < 30) return 0;
  const view = new DataView(bytes.buffer);
  const kind = latin1(bytes, 12, 16);
  if (kind === 'VP8X') return ((view.getUint32(24, true) & 0xffffff) + 1) * ((view.getUint32(26, true) >>> 8) + 1);
  if (kind === 'VP8 ') return (view.getUint16(26, true) & 0x3fff) * (view.getUint16(28, true) & 0x3fff);
  const packed = view.getUint32(21, true);
  return kind === 'VP8L' ? ((packed & 0x3fff) + 1) * ((packed >>> 14 & 0x3fff) + 1) : 0;
}

/** AVIF et HEIC annoncent la taille de chaque image dans une boîte « ispe », celle d’une animation dans sa piste « av01 ». */
function isoPixels(bytes, text) {
  const view = new DataView(bytes.buffer);
  let largest = 0;
  for (let at = text.indexOf('ispe'); at >= 0 && at + 16 <= bytes.length; at = text.indexOf('ispe', at + 4)) {
    largest = Math.max(largest, view.getUint32(at + 8) * view.getUint32(at + 12));
  }
  for (let at = text.indexOf('av01\0\0\0\0\0\0'); at >= 0 && at + 32 <= bytes.length; at = text.indexOf('av01\0\0\0\0\0\0', at + 4)) {
    if (view.getUint16(at + 10) === 1) largest = Math.max(largest, view.getUint16(at + 28) * view.getUint16(at + 30));
  }
  return largest;
}

const foreign = ['BM', '\0\0\x01\0', '\0\0\x02\0', 'II*\0', 'MM\0*', '\xff\x0a', '\0\0\0\x0cJXL '];

/**
 * Vrai si l’image annonce trop de pixels. Le navigateur lit le contenu, pas le type écrit dans l’adresse : ici aussi.
 * Un format qu’il devinerait sans que Canevif le propose (BMP, ICO, TIFF, JPEG XL) est refusé ; un contenu illisible ne se décode pas.
 * Cette règle sert aussi dans la page : elle n’emploie rien de propre à Node.
 */
export function oversizedPicture(url) {
  let text;
  try { text = atob(url.slice(url.indexOf(',') + 1)); } catch { return false; }
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index);
  const view = new DataView(bytes.buffer);
  let pixels = 0;
  if (text.startsWith('\x89PNG')) pixels = bytes.length >= 24 ? view.getUint32(16) * view.getUint32(20) : 0;
  else if (text.startsWith('GIF8')) pixels = gifPixels(bytes);
  else if (text.startsWith('\xff\xd8')) pixels = jpegPixels(bytes);
  else if (text.startsWith('RIFF')) pixels = webpPixels(bytes);
  else if (text.startsWith('ftyp', 4)) pixels = isoPixels(bytes, text);
  else if (foreign.some(start => text.startsWith(start))) return true;
  return pixels > picturePixelLimit;
}
