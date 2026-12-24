import { t } from './i18n/text.ts';
export const boardCoverWidth = 480;
export const boardCoverHeight = 270;
export const boardCoverMime = 'image/jpeg';
const coverPrefix = `data:${boardCoverMime};base64,`;
const maximumCoverBytes = 160 * 1024;
const acceptedImages = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp']);

function cleanCanvasJpeg(source: string) {
  const jpeg = atob(source);
  const segments = [jpeg.slice(0, 2)];
  let index = 2;
  while (index + 4 <= jpeg.length && jpeg.charCodeAt(index) === 0xff) {
    const marker = jpeg.charCodeAt(index + 1);
    const length = jpeg.charCodeAt(index + 2) * 256 + jpeg.charCodeAt(index + 3);
    const next = index + length + 2;
    if (length < 2 || next > jpeg.length) break;
    if (marker === 0xda) return btoa(segments.join('') + jpeg.slice(index));
    if ((marker < 0xe1 || marker > 0xef) && marker !== 0xfe) segments.push(jpeg.slice(index, next));
    index = next;
  }
  throw new Error(t('Le navigateur a produit un aperçu JPEG illisible.'));
}

export async function boardCoverPreview(imageFile: Blob, signal: AbortSignal): Promise<string> {
  if (!acceptedImages.has(imageFile.type) || !imageFile.size || imageFile.size > 12 * 1024 * 1024) {
    throw new Error(t('Choisissez une image JPEG, PNG, GIF, WebP, AVIF ou BMP de 12 Mio maximum.'));
  }
  signal.throwIfAborted();
  const url = URL.createObjectURL(imageFile);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    signal.throwIfAborted();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || width * height > 32_000_000) throw new Error(t('La définition de cette image dépasse la capacité de la couverture.'));
    const canvas = document.createElement('canvas');
    canvas.width = boardCoverWidth;
    canvas.height = boardCoverHeight;
    const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
    if (!context) throw new Error(t('Le navigateur ne peut pas préparer l’image.'));
    const scale = Math.max(canvas.width / width, canvas.height / height);
    const targetWidth = width * scale;
    const targetHeight = height * scale;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, (canvas.width - targetWidth) / 2, (canvas.height - targetHeight) / 2, targetWidth, targetHeight);
    for (const quality of [0.86, 0.72, 0.58]) {
      const preview = canvas.toDataURL(boardCoverMime, quality);
      if (!preview.startsWith(coverPrefix)) continue;
      const clean = cleanCanvasJpeg(preview.slice(coverPrefix.length));
      if (clean.length * 0.75 <= maximumCoverBytes) return coverPrefix + clean;
    }
    throw new Error(t('L’image dépasse la taille disponible pour une couverture.'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function coverImageBase64(preview: string) {
  return preview.slice(coverPrefix.length);
}
