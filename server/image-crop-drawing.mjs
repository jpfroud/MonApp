import { emojiCropOf, emojiIdOf, emojiOriginalOf, emojiSide } from './emojis/image.mjs';
import { iconCropOf, pictogramColor } from './icons/color.mjs';
import { ImageCropError, inspectImageCropSource } from './image-crop-codec.mjs';
import { phrase } from './phrase.mjs';
import { isPictogram, pictogramFrame, pictogramId } from './pictogram-png.mjs';

function emojiFrame(url) {
  const crop = emojiCropOf(url), originalUrl = crop && emojiOriginalOf(url);
  if (!originalUrl) return;
  try {
    inspectImageCropSource(url);
    inspectImageCropSource(originalUrl);
  } catch { return; }
  const { id, ...region } = crop;
  return { originalUrl, sourceWidth: emojiSide, sourceHeight: emojiSide, ...region };
}

/**
 * Cadrage que porte l’image elle-même : une icône de la liste fermée, relue au pixel près, ou un émoji recadré avec son image entière.
 * Il sert quand aucun original n’est enregistré : après un changement de couleur, ou dans une copie.
 */
export const drawingFrame = url => pictogramFrame(url) ?? emojiFrame(url);

/** Refuse une image recadrée qui se dirait une autre icône, un autre émoji ou une autre partie que ce que la commande annonce. */
export function requireHonestCrop(originalUrl, { left, top, width, height }, outputUrl) {
  if (outputUrl === originalUrl) return;
  const icon = iconCropOf(outputUrl), emoji = icon ? undefined : emojiCropOf(outputUrl), claim = icon ?? emoji;
  if (!claim) return;
  const honest = claim.left === left && claim.top === top && claim.width === width && claim.height === height
    && (icon ? icon.id === pictogramId(originalUrl) && pictogramColor(outputUrl) === pictogramColor(originalUrl) && isPictogram(outputUrl)
      : emoji.id === emojiIdOf(originalUrl) && emojiOriginalOf(outputUrl) === originalUrl);
  if (!honest) throw new ImageCropError('image_crop_bitmap_mismatch', phrase('L’image recadrée ne correspond pas à son original. Recommencez le recadrage.'));
}
