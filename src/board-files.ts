import type { BoardObject, Point } from './model';

const supportedTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);
export const localImageFileLimit = 12 * 1024 * 1024;
export const localImageDropBatchLimit = 6;
const encodedImageLimit = 750_000;

export function isLocalImageType(type: string): boolean {
  return supportedTypes.has(type);
}

export function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-');
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function imageFromFile(file: File, point: Point = { x: 40, y: 40 }, encodedLimit = encodedImageLimit): Promise<BoardObject> {
  if (!isLocalImageType(file.type) || file.size > localImageFileLimit) {
    throw new Error('Choisissez une image PNG, JPEG, GIF, WebP ou AVIF de 12 Mo maximum.');
  }
  const source = URL.createObjectURL(file);
  const image = new Image();
  image.src = source;
  try {
    await image.decode();
    const nativeWidth = image.naturalWidth;
    const nativeHeight = image.naturalHeight;
    if (!nativeWidth || !nativeHeight) throw new Error('Image vide.');
    let scale = Math.min(1, 1400 / Math.max(nativeWidth, nativeHeight));
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Traitement d’image indisponible.');
    let url = '';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      canvas.width = Math.max(1, Math.round(nativeWidth * scale));
      canvas.height = Math.max(1, Math.round(nativeHeight * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      url = canvas.toDataURL('image/webp', 0.84);
      if (url.length <= encodedLimit) break;
      scale *= 0.68;
    }
    if (url.length > encodedLimit || url === 'data:,') throw new Error('L’image dépasse la taille disponible pour le tableau.');
    const objectScale = Math.min(1, 360 / Math.max(nativeWidth, nativeHeight));
    return {
      id: crypto.randomUUID(), type: 'image', x: point.x, y: point.y,
      w: Math.max(20, Math.round(nativeWidth * objectScale)), h: Math.max(20, Math.round(nativeHeight * objectScale)),
      url,
    };
  } finally {
    URL.revokeObjectURL(source);
  }
}

export function placeImageDropBatch(images: readonly BoardObject[], point: Point): BoardObject[] {
  const columns = Math.ceil(Math.sqrt(images.length));
  const stepX = Math.max(...images.map(image => image.w)) + 24;
  const stepY = Math.max(...images.map(image => image.h)) + 24;
  const tiles = images.map((image, index) => {
    const row = Math.floor(index / columns);
    const column = index % columns;
    const rowLength = Math.min(columns, images.length - row * columns);
    return { ...image, x: (column - (rowLength - 1) / 2) * stepX - image.w / 2, y: row * stepY - image.h / 2 };
  });
  const left = Math.min(...tiles.map(tile => tile.x));
  const top = Math.min(...tiles.map(tile => tile.y));
  const right = Math.max(...tiles.map(tile => tile.x + tile.w));
  const bottom = Math.max(...tiles.map(tile => tile.y + tile.h));
  return tiles.map(tile => ({ ...tile, x: tile.x + point.x - (left + right) / 2, y: tile.y + point.y - (top + bottom) / 2 }));
}
