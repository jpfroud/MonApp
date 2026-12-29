import { encodeCanvas } from './encode-canvas.ts';
import { animatedGif } from './images/gif.ts';
import { isPhotoType, isVectorType, localImageType, sizedVector, vectorSourceLimit } from './image-formats.ts';
import type { BoardObject, Point } from './model';
import { decodeVector, isWholeImage, sameWith } from './images/whole-image.ts';
import { t } from './i18n/text.ts';

/** Par image. */
export const localImageFileLimit = 12 * 1024 * 1024;
export const localImageDropBatchLimit = 6;
const encodedImageLimit = 750_000;
const encodedImageDimensionLimit = 1_400;
/** Un dessin vectoriel posé à 360 unités reste net au plus fort zoom, 400 %, sur un écran à double densité. */
const vectorDimensionLimit = 2_880;
const downloadUrlRetentionMs = 5 * 60_000;

export const localImageBatchNotice = t('Ajoutez jusqu’à {localImageDropBatchLimit} images à la fois : PNG, JPEG, GIF, WebP, AVIF, SVG, ICO ou HEIC, 12 Mo maximum chacune.', { localImageDropBatchLimit });

export function acceptsLocalImages(files: readonly File[]) {
  return files.length <= localImageDropBatchLimit && files.every(file => localImageType(file) && file.size <= localImageFileLimit);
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

export const stilledGifNotice = t('Cette image animée est trop lourde pour bouger sur le tableau : seule sa première image est ajoutée.');
const stilled = new WeakSet<BoardObject>();
/** Vrai pour un GIF animé dont seule la première image a pu être gardée. */
export const isStilledGif = (image: BoardObject) => stilled.has(image);

/** `moving` garde l’animation d’un GIF qui tient dans la limite ; sans elle, toute image devient fixe. */
export async function imageFromFile(file: File, point: Point = { x: 40, y: 40 }, encodedLimit = encodedImageLimit, moving = false): Promise<BoardObject> {
  const type = localImageType(file);
  if (!type || file.size > localImageFileLimit) {
    throw new Error(t('Choisissez une image PNG, JPEG, GIF, WebP, AVIF, SVG, ICO ou HEIC de 12 Mo maximum.'));
  }
  if (isVectorType(type) && file.size > vectorSourceLimit) throw new Error(t('Ce dessin SVG dépasse 2 Mo. Enregistrez-le en PNG pour l’ajouter.'));
  const vector = isVectorType(type) ? sizedVector(decodeVector(new Uint8Array(await file.arrayBuffer())), vectorDimensionLimit) : undefined;
  const whole = vector ? true : isWholeImage(new Uint8Array(await file.arrayBuffer()));
  const source = URL.createObjectURL(vector ? new Blob([vector.source], { type }) : typeof whole === 'boolean' ? file : new Blob([whole[0]], { type }));
  const image = new Image();
  image.src = source;
  try {
    try { await image.decode(); }
    catch {
      if (isPhotoType(type)) throw new Error(t('Ce navigateur ne lit pas les photos HEIC. Enregistrez la photo en JPEG, puis ajoutez-la.'));
      throw new Error(t('Cette image est illisible. Le fichier est peut-être abîmé ou incomplet.'));
    }
    // Un navigateur montre sans rien dire la moitié reçue d’une photo.
    if (!(typeof whole === 'boolean' ? whole : await sameWith(image, whole.slice(1)))) throw new Error(t('Cette image est illisible. Le fichier est peut-être abîmé ou incomplet.'));
    const nativeWidth = vector?.width ?? image.naturalWidth;
    const nativeHeight = vector?.height ?? image.naturalHeight;
    if (!nativeWidth || !nativeHeight) throw new Error(t('Image vide.'));
    const gif = moving && type === 'image/gif' ? await animatedGif(file, encodedImageDimensionLimit, encodedLimit) : undefined;
    // Un dessin vectoriel est agrandi jusqu’à la limite : il reste net quand on zoome.
    const drawn = vector?.drawn ?? { width: nativeWidth, height: nativeHeight };
    let scale = vector ? 1 : Math.min(1, encodedImageDimensionLimit / Math.max(drawn.width, drawn.height));
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error(t('Traitement d’image indisponible.'));
    let url = gif?.url ?? '';
    for (let attempt = 0; !gif?.url && attempt < (vector ? 7 : 5); attempt += 1) {
      canvas.width = Math.max(1, Math.round(drawn.width * scale));
      canvas.height = Math.max(1, Math.round(drawn.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      url = canvas.toDataURL('image/webp', vector ? 0.92 : 0.84);
      if (url.length <= encodedLimit) break;
      scale *= 0.68;
    }
    if (url.length > encodedLimit || url === 'data:,') throw new Error(t('L’image dépasse la taille disponible pour le tableau.'));
    const objectScale = Math.min(1, 360 / Math.max(nativeWidth, nativeHeight));
    const object: BoardObject = {
      id: crypto.randomUUID(), type: 'image', x: point.x, y: point.y,
      w: Math.max(20, Math.round(nativeWidth * objectScale)), h: Math.max(20, Math.round(nativeHeight * objectScale)),
      url,
    };
    if (gif && !gif.url) stilled.add(object);
    return object;
  } finally {
    URL.revokeObjectURL(source);
  }
}

export type ImageCropRect = { left: number; top: number; width: number; height: number };

/** Taille d’une image PNG ou WebP plus grande que ce que le serveur recadre en gardant l’original. */
export async function wideImage(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const { naturalWidth: pixelWidth, naturalHeight: pixelHeight } = image;
  return Math.max(pixelWidth, pixelHeight) > encodedImageDimensionLimit && pixelWidth <= vectorDimensionLimit && pixelHeight <= vectorDimensionLimit
    ? { pixelWidth, pixelHeight } : undefined;
}

export async function encodeImageCrop(sourceUrl: string, pixelWidth: number, pixelHeight: number, crop: ImageCropRect): Promise<string> {
  const { left, top, width, height } = crop;
  if (![pixelWidth, pixelHeight, left, top, width, height].every(Number.isSafeInteger) || left < 0 || top < 0
    || width < 1 || height < 1 || pixelWidth > vectorDimensionLimit || pixelHeight > vectorDimensionLimit
    || left + width > pixelWidth || top + height > pixelHeight) {
    throw new Error(t('Le rectangle de recadrage doit tenir dans l’image.'));
  }
  if (width === pixelWidth && height === pixelHeight) return sourceUrl;
  const image = new Image();
  image.src = sourceUrl;
  await image.decode();
  if (image.naturalWidth !== pixelWidth || image.naturalHeight !== pixelHeight) throw new Error(t('L’image a changé. Rouvrez le recadrage.'));
  const output = document.createElement('canvas');
  output.width = width;
  output.height = height;
  const drawing = output.getContext('2d');
  if (!drawing) throw new Error(t('Le traitement d’image est indisponible.'));
  drawing.drawImage(image, left, top, width, height, 0, 0, width, height);

  // Le PNG, puis le WebP de qualité 1 quand le navigateur le fait sans perte ; ensuite, la meilleure qualité qui tient.
  const encodings = [
    { type: 'image/png' }, { type: 'image/webp', quality: 1 }, { type: 'image/webp', quality: 0.96 }, { type: 'image/webp', quality: 0.9 }, { type: 'image/webp', quality: 0.76 }, { type: 'image/webp', quality: 0.58 },
  ];
  for (const { type, quality } of encodings) {
    const blob = await encodeCanvas(output, type, quality);
    if (!blob || blob.type !== type || `data:${type};base64,`.length + Math.ceil(blob.size / 3) * 4 > encodedImageLimit) continue;
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error(t('Le bitmap recadré est illisible.')));
      reader.onerror = () => reject(new Error(t('Le bitmap recadré est illisible.')));
      reader.readAsDataURL(blob);
    });
    return url;
  }
  throw new Error(t('L’image recadrée dépasse la taille disponible pour le tableau.'));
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
