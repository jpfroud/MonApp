import { encodeCanvas } from './encode-canvas.ts';
import type { BoardObject, Point } from './model';

const supportedTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);
export const localImageFileLimit = 12 * 1024 * 1024;
export const localImageDropBatchLimit = 6;
const encodedImageLimit = 750_000;
const encodedImageDimensionLimit = 1_400;
const downloadUrlRetentionMs = 5 * 60_000;

export function isLocalImageType(type: string): boolean {
  return supportedTypes.has(type);
}

export function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-');
  link.href = url;
  try {
    link.click();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  // The download manager may dereference a blob after click() returns. There is no
  // portable completion event; keep each URL alive for a bounded grace period.
  window.setTimeout(() => URL.revokeObjectURL(url), downloadUrlRetentionMs);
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
    let scale = Math.min(1, encodedImageDimensionLimit / Math.max(nativeWidth, nativeHeight));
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

export type ImageCropRect = { left: number; top: number; width: number; height: number };

export async function encodeImageCrop(sourceUrl: string, pixelWidth: number, pixelHeight: number, crop: ImageCropRect): Promise<string> {
  const { left, top, width, height } = crop;
  if (![pixelWidth, pixelHeight, left, top, width, height].every(Number.isSafeInteger) || left < 0 || top < 0
    || width < 1 || height < 1 || pixelWidth > encodedImageDimensionLimit || pixelHeight > encodedImageDimensionLimit
    || left + width > pixelWidth || top + height > pixelHeight) {
    throw new Error('Le rectangle de recadrage doit tenir dans l’image.');
  }
  if (width === pixelWidth && height === pixelHeight) return sourceUrl;
  const image = new Image();
  image.src = sourceUrl;
  await image.decode();
  if (image.naturalWidth !== pixelWidth || image.naturalHeight !== pixelHeight) throw new Error('L’image a changé. Rouvrez le recadrage.');
  const output = document.createElement('canvas');
  output.width = width;
  output.height = height;
  const drawing = output.getContext('2d');
  if (!drawing) throw new Error('Le traitement d’image est indisponible.');
  drawing.drawImage(image, left, top, width, height, 0, 0, width, height);

  const encodings = [
    { type: 'image/png' }, { type: 'image/webp', quality: 0.9 }, { type: 'image/webp', quality: 0.76 }, { type: 'image/webp', quality: 0.58 },
  ];
  for (const { type, quality } of encodings) {
    const blob = await encodeCanvas(output, type, quality);
    if (!blob || blob.type !== type || `data:${type};base64,`.length + Math.ceil(blob.size / 3) * 4 > encodedImageLimit) continue;
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Le bitmap recadré est illisible.'));
      reader.onerror = () => reject(new Error('Le bitmap recadré est illisible.'));
      reader.readAsDataURL(blob);
    });
    return url;
  }
  throw new Error('L’image recadrée dépasse la taille disponible pour le tableau.');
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
