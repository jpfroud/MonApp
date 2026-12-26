// L’image d’un émoji posé : un PNG de 144 × 144 écrit par un navigateur, qui porte l’identifiant de l’émoji.
// Recadrée, elle porte aussi le coin gardé et l’image entière : l’émoji se redessine net et se retrouve entier, même dans une copie.
// Module sans dépendance propre à Node : la page et le serveur lisent la même chose.
import { bytesOf, chunk, latin } from '../icons/color.mjs';

/** Ce que le serveur accepte comme identifiant (drawings.mjs) : un seul de travers ferait refuser tout son lot. */
export const emojiIdPattern = /^[a-f\d]{2,6}(?:-[a-f\d]{2,6}){0,9}$/u;
export const emojiSide = 144;

const prefix = 'data:image/png;base64,';
/** Signature et premier bloc du PNG : la suite commence juste après, sur une frontière Base64. */
const header = prefix.length + 44;
/** Base64 de la signature, puis d’un en-tête de 144 pixels sur 144. */
const wholeSize = 'iVBORw0KGgoAAAANSUhEUgAAAJAAAACQ';
/** Début d’une petite image : écarte les photos sans rien décoder. */
const smallSize = 'iVBORw0KGgoAAAANSUhEUgAAA';
/** Longueur d’un émoji entier, puis d’un émoji recadré, qui en contient un entier. */
const maxLength = 120_000, maxCropLength = 260_000;
/** Bloc facultatif de l’image entière. Un lecteur qui ne le connaît pas le saute. */
const originalBlock = 'caNv';

/** Identifiant que porte l’image d’un émoji posé depuis le panneau ; `undefined` pour toute autre image, même recadrée. */
export function emojiIdOf(url) {
  if (url.length > maxLength || url.length < header + 120 || !url.startsWith(prefix)) return;
  const encoded = url.slice(header, header + 120);
  // La taille se lit avant tout décodage : une image géante ne passe pas pour un émoji.
  if (!/^[a-zA-Z\d+/]+$/u.test(encoded) || !url.startsWith(wholeSize, prefix.length)) return;
  const text = atob(encoded);
  if (!text.startsWith('tEXtEmoji\0', 4)) return;
  const id = text.slice(14, 8 + text.charCodeAt(3));
  return emojiIdPattern.test(id) ? id : undefined;
}

/** Lit l’en-tête et les blocs d’un émoji recadré. */
function readCrop(url) {
  if (typeof url !== 'string' || url.length > maxCropLength || url.length < header + 200 || !url.startsWith(prefix)
    || !url.startsWith(smallSize, prefix.length) || url.startsWith(wholeSize, prefix.length)) return;
  const encoded = url.slice(prefix.length, header + 200);
  if (!/^[a-zA-Z\d+/]+$/u.test(encoded)) return;
  const text = atob(encoded);
  const tag = /^\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0([^])\0\0\0([^])[^]{13}tEXtEmoji\0([a-f\d-]{2,69})[^]{8}tEXtCrop\0(\d{1,3}),(\d{1,3})[^]{4}([^]{4})caNv/u.exec(text);
  if (!tag || !emojiIdPattern.test(tag[3])) return;
  const [width, height, left, top] = [tag[1].charCodeAt(0), tag[2].charCodeAt(0), Number(tag[4]), Number(tag[5])];
  if (!width || !height || left + width > emojiSide || top + height > emojiSide) return;
  const length = new DataView(bytesOf(tag[6]).buffer).getUint32(0);
  return { crop: { id: tag[3], left, top, width, height }, from: tag[0].length, length };
}

/** Ce que dit d’elle-même l’image d’un émoji recadré : l’émoji, et la partie gardée sur ses 144 pixels de côté. */
export const emojiCropOf = url => readCrop(url)?.crop;

/** L’image entière que porte un émoji recadré, si c’est bien celle du même émoji. */
export function emojiOriginalOf(url) {
  const found = readCrop(url);
  if (!found) return;
  let text;
  try { text = atob(url.slice(prefix.length)); } catch { return; }
  const original = text.slice(found.from, found.from + found.length);
  if (original.length !== found.length) return;
  const whole = prefix + btoa(original);
  return emojiIdOf(whole) === found.crop.id ? whole : undefined;
}

/** Ajoute à l’image recadrée `cropped` ce qui permet de la redessiner et de retrouver l’image entière. */
export function encodeEmojiCrop(cropped, originalUrl, { left, top }) {
  const id = emojiIdOf(originalUrl);
  if (!id || !cropped.startsWith(prefix)) return;
  const blocks = [chunk('tEXt', bytesOf('Emoji\0' + id)), chunk('tEXt', bytesOf(`Crop\0${left},${top}`)),
    chunk(originalBlock, bytesOf(atob(originalUrl.slice(prefix.length))))];
  return cropped.slice(0, header) + btoa(blocks.map(text).join('') + atob(cropped.slice(header)));
}

/** `latin` passe chaque octet en argument, ce qu’une grande image ne permet pas. */
function text(bytes) {
  let written = '';
  for (let from = 0; from < bytes.length; from += 8_192) written += latin(bytes.subarray(from, from + 8_192));
  return written;
}
