import { emojiCropOf, emojiIdOf, encodeEmojiCrop } from '../../server/emojis/image.mjs';
import { iconCropOf } from '../../server/icons/color.mjs';
import { encodeImageCrop } from '../board-files';
import { placedEmoji } from '../emoji/placed-emojis';
import { loadPlacedIcons, placedIcon } from '../icon-library/placed-icons';
import type { ImageCropRect } from '../image-crop-geometry';

/** Vrai pour une icône ou un émoji recadré qui dit lui-même ce qu’il montre. */
export const isSharpCrop = (url: string) => Boolean(iconCropOf(url) ?? emojiCropOf(url));

/**
 * L’image recadrée d’une icône ou d’un émoji : les mêmes pixels qu’un recadrage ordinaire, avec de quoi la redessiner nette partout.
 * `undefined` si l’original n’est pas une icône ou un émoji reconnu : le recadrage reste alors une image.
 */
export async function sharpCrop(originalUrl: string, pixelWidth: number, pixelHeight: number, crop: ImageCropRect) {
  if (crop.width === pixelWidth && crop.height === pixelHeight || isSharpCrop(originalUrl)) return;
  await loadPlacedIcons([{ type: 'image', url: originalUrl }], 3_000);
  const icon = placedIcon(originalUrl);
  if (icon) {
    const { encodeCroppedIcon } = await import('../../server/icons/png.mjs');
    return encodeCroppedIcon(icon.id, icon.tracing.d, icon.color, crop);
  }
  if (!emojiIdOf(originalUrl) || !placedEmoji(originalUrl)) return;
  return encodeEmojiCrop(await encodeImageCrop(originalUrl, pixelWidth, pixelHeight, crop), originalUrl, crop);
}
