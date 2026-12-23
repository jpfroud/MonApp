import { bytesOf, chunk, latin } from '../../server/icons/color.mjs';
import { emojiDrawing, emojiSource, loadEmojiDrawings } from './emoji-drawings';
import { emojiId } from './emoji-id';

const emojiFonts = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const side = 144;
const prepared = new Map<string, HTMLImageElement>();

/** Prépare le dessin dès que l’émoji est visé, pour qu’il soit prêt au moment de le poser. */
export async function prepareEmoji(emoji: string) {
  const id = emojiId(emoji);
  if (prepared.has(id)) return;
  try {
    await loadEmojiDrawings([id]);
    const drawing = emojiDrawing(id);
    if (!drawing) return;
    const image = new Image();
    image.src = emojiSource(drawing);
    await image.decode();
    prepared.set(id, image);
  } catch { /* Hors ligne : la police de ce poste le dessinera. */ }
}

/** Émojis à poser sans attendre davantage leur dessin. */
const given = new Set<string>();

/** Vrai si le dessin n’est pas encore là : `place` est alors rappelé à son arrivée, ou après deux secondes sans lui. */
export function emojiWaits(emoji: string, place: () => void) {
  const id = emojiId(emoji);
  if (prepared.has(id) || given.has(id)) return false;
  void Promise.race([prepareEmoji(emoji), new Promise(resolve => { setTimeout(resolve, 2_000); })]).then(() => {
    given.add(id);
    try { place(); } finally { given.delete(id); }
  });
  return true;
}

/**
 * Image PNG de l’émoji, que tous les participants et les versions précédentes savent afficher.
 * Elle porte l’identifiant de l’émoji, pour être redessinée nettement à toute taille. Sans dessin, c’est la police de ce poste qui sert.
 */
export function emojiImage(emoji: string) {
  const id = emojiId(emoji), drawing = prepared.get(id);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const context = canvas.getContext('2d');
  if (!context) return;
  if (drawing) {
    context.drawImage(drawing, 0, 0, side, side);
    const [prefix, data] = canvas.toDataURL('image/png').split(',');
    // Juste après l’en-tête du PNG, de 33 octets.
    return `${prefix},${data.slice(0, 44)}${btoa(latin(chunk('tEXt', bytesOf('Emoji\0' + id))) + atob(data.slice(44)))}`;
  }
  context.font = `${Math.round(side * 0.8)}px ${emojiFonts}`;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  const { actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = context.measureText(emoji);
  context.fillText(emoji, side / 2, (side + ascent - descent) / 2);
  return canvas.toDataURL('image/png');
}
