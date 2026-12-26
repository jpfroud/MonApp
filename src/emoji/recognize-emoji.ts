import { emojiSide as side, type EmojiCrop } from '../../server/emojis/image.mjs';

type Region = Omit<EmojiCrop, 'id'>;
const whole: Region = { left: 0, top: 0, width: side, height: side };

/** Pixels de la partie `left`, `top`, `width`, `height` de l’image, une fois celle-ci étendue à `across` × `down`. */
function pixelsOf(image: CanvasImageSource, { left, top, width, height } = whole, across = side, down = side) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canevas indisponible.'); // hors traduction : jamais affiché.
  context.drawImage(image, -left, -top, across, down);
  return context.getImageData(0, 0, width, height).data;
}

/** Part des pixels nettement différents entre deux images de même taille, opacité comprise. */
export function difference(first: Uint8ClampedArray, second: Uint8ClampedArray) {
  let different = 0;
  for (let index = 0; index < first.length; index += 4) {
    const a = first[index + 3], b = second[index + 3];
    let gap = Math.abs(a - b);
    for (let channel = 0; channel < 3; channel++) gap = Math.max(gap, Math.abs(first[index + channel] * a - second[index + channel] * b) / 255);
    if (gap > 48) different++;
  }
  return different / (first.length / 4);
}

/** Vrai si l’image du tableau montre bien ce dessin. Les bords varient, sur 1,5 % des pixels au plus, d’un navigateur à l’autre ; une image retouchée garde ses pixels. */
export async function sameEmoji(url: string, drawing: HTMLImageElement) {
  const image = await decoded(url);
  return image?.naturalWidth === side && image.naturalHeight === side && difference(pixelsOf(image), pixelsOf(drawing)) < 0.03;
}

/** Une image illisible n’est pas un émoji : l’attente ne changera rien. */
async function decoded(url: string) {
  const image = new Image();
  image.src = url;
  try { await image.decode(); } catch { return; }
  return image;
}

/** Vrai si l’image recadrée montre bien cette partie de l’image entière, dont elle a été copiée point par point. */
export async function sameRegion(url: string, original: string, crop: Region) {
  const [image, full] = await Promise.all([decoded(url), decoded(original)]);
  return image?.naturalWidth === crop.width && image.naturalHeight === crop.height && full?.naturalWidth === side && full.naturalHeight === side
    && difference(pixelsOf(image, { ...crop, left: 0, top: 0 }, crop.width, crop.height), pixelsOf(full, crop)) === 0;
}
