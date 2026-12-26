import { convertMural, type ConvertedMural } from '../../server/mural/convert.mjs';
import { imageFromFile, localImageFileLimit } from '../board-files';
import { encodeCanvas } from '../encode-canvas';
import { muralImage, ownerEmails, readMural, type MuralEntry, type MuralFolder } from './mural-folder';
import { t } from '../i18n/text.ts';

/** Au-delà de 8 Mio, un tableau ne s’ouvre plus : garder de la place pour la suite du travail. */
export const sceneByteLimit = 6 * 1024 * 1024;
const imageBudget = 5 * 1024 * 1024;
const largestImage = 750_000;
const largestSide = 1400;
/** Au-delà, chaque image serait illisible : les suivantes laissent un cadre. */
const imageLimit = 300;
export type PreparedBoard = ConvertedMural & { emails: string[]; /** Vide si le tableau peut être importé. */ problem: string };
type Rect = { left: number; top: number; width: number; height: number };

/** Rectangle visible en pixels de l’image d’origine. À confirmer au premier essai réel : la documentation ne donne pas son unité. */
export function visibleRect(widget: Record<string, unknown>, width: number, height: number): Rect | undefined {
  const { mask, naturalWidth, naturalHeight } = widget;
  if (!mask || typeof mask !== 'object') return undefined;
  const { left, top, width: shownWidth, height: shownHeight } = mask as Record<string, unknown>;
  const values = [left, top, shownWidth, shownHeight, naturalWidth, naturalHeight];
  if (!values.every((value): value is number => typeof value === 'number' && Number.isFinite(value))) return undefined;
  const [x, y, w, h, fullWidth, fullHeight] = values as number[];
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || fullWidth <= 0 || fullHeight <= 0 || x + w > fullWidth + 1 || y + h > fullHeight + 1) return undefined;
  const scale = { x: width / fullWidth, y: height / fullHeight };
  const start = { x: Math.min(width - 1, Math.floor(x * scale.x)), y: Math.min(height - 1, Math.floor(y * scale.y)) };
  return { left: start.x, top: start.y, width: Math.max(1, Math.min(width - start.x, Math.round(w * scale.x))), height: Math.max(1, Math.min(height - start.y, Math.round(h * scale.y))) };
}

/** Recadre, et réduit une image trop lourde pour être lue telle quelle. */
async function redraw(file: File, widget: Record<string, unknown>) {
  const bitmap = await createImageBitmap(file);
  try {
    const crop = visibleRect(widget, bitmap.width, bitmap.height);
    const { left, top, width, height } = crop ?? { left: 0, top: 0, width: bitmap.width, height: bitmap.height };
    const scale = Math.min(1, largestSide / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext('2d')?.drawImage(bitmap, left, top, width, height, 0, 0, canvas.width, canvas.height);
    const blob = await encodeCanvas(canvas, 'image/png');
    return blob ? { file: new File([blob], 'image.png', { type: 'image/png' }), cropped: Boolean(crop) } : undefined;
  } finally { bitmap.close(); }
}

const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' };

export async function prepareBoard(folder: MuralFolder, entry: MuralEntry, signal: AbortSignal): Promise<PreparedBoard> {
  const content = await readMural(folder, entry);
  const files = content.widgets.flatMap(widget => {
    if (!widget || typeof widget !== 'object') return [];
    const data = widget as Record<string, unknown>;
    const file = data.type === 'image' && typeof data.id === 'string' && Object.hasOwn(content.images, data.id) && muralImage(folder, entry, content.images[data.id]);
    return file ? [{ data, id: data.id as string, file: new File([file], file.name, { type: types[file.name.split('.').at(-1)!] }) }] : [];
  }).slice(0, imageLimit);
  const share = Math.min(largestImage, Math.floor(imageBudget / Math.max(1, files.length)));
  const images = new Map<string, { url: string; cropped: boolean }>();
  // Une image posée plusieurs fois n’est lue qu’une fois.
  const ready = new Map<string, { url: string; cropped: boolean }>();
  for (const { data, id, file } of files) {
    signal.throwIfAborted();
    const key = JSON.stringify([file.name, data.mask, data.naturalWidth, data.naturalHeight]);
    const same = ready.get(key);
    if (same) { images.set(id, same); continue; }
    // Une image illisible laisse un cadre à sa place ; le compte rendu le dit.
    try {
      const drawn = data.mask || file.size > localImageFileLimit ? await redraw(file, data) : { file, cropped: false };
      const url = drawn && (await imageFromFile(drawn.file, undefined, share, true)).url;
      if (!url) continue;
      ready.set(key, { url, cropped: drawn.cropped });
      images.set(id, ready.get(key)!);
    } catch { signal.throwIfAborted(); }
  }
  signal.throwIfAborted();
  const converted = convertMural(content, { images });
  const bytes = new Blob([JSON.stringify(converted.scene)]).size;
  return { ...converted, emails: ownerEmails(content),
    problem: !converted.scene.objects.length ? t('Rien à reprendre dans ce tableau.') : !converted.importable ? t('Trop d’objets pour un tableau.')
      : bytes > sceneByteLimit ? t('Tableau trop lourd.') : '' };
}
