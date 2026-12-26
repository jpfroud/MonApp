import { attachNativeGridAreas } from '../../server/board-native-grid-areas.mjs';
import { boardTagColors } from '../../server/board-tag-rules.mjs';
import { shownFrame } from '../../server/frame-appearance.mjs';
import { sceneBounds } from '../../server/shape-rotation.mjs';
import { paint } from '../home/board-previews';
import { ApiError, request } from '../home/workspace-api';
import { withRichTextHighlights } from '../../server/board-rich-text.mjs';
import type { LibraryScene } from './library-scene';
import { t } from '../i18n/text.ts';

/** `w` et `h` : la place que prendra le contenu sur le tableau. */
export type LibraryItem = { id: string; name: string; createdAt: string; updatedAt: string; objects: number; bytes: number; w: number; h: number };
/** Dessin d’un contenu, avec une marge autour de lui. */
/** `band` : titre d’une grille, dessiné au-dessus de la place que compte le contenu. */
export type LibraryDrawing = { image?: string; margin: number; band: number };

const path = '/api/content-library';
const itemPath = (id: string) => `${path}/${encodeURIComponent(id)}`;
/** Un contenu de 6 Mo met une minute à passer sur une liaison lente. */
export const scenePatience = 90_000;
const keptBytes = 32 * 1024 * 1024;

export const libraryMessage = (error: unknown) => error instanceof Error && error.name !== 'TimeoutError' && !(error instanceof TypeError)
  ? error.message : t('La bibliothèque ne répond pas. Vérifiez votre connexion.');
/** Le contenu n’est plus dans cette bibliothèque. Tout autre refus, comme un compte changé, le laisse en place. */
export const isGone = (error: unknown) => error instanceof ApiError && error.code === 'library_item_not_found';

type SavedHighlight = { objectId: string; marks: { start: number; end: number; highlight: string }[] };

/** Le surlignage voyage à côté de la scène, qu’une page d’avant doit savoir poser. */
function withSavedHighlights(scene: LibraryScene, saved: readonly SavedHighlight[]): LibraryScene {
  const formats = new Map(scene.textFormats?.map(({ objectId, format }) => [objectId, format]));
  const texts = new Map(scene.objects.map(({ id, text }) => [id, text ?? null]));
  for (const { objectId, marks } of saved) {
    const format = withRichTextHighlights(formats.get(objectId) ?? null, marks, texts.get(objectId) ?? null);
    if (format) formats.set(objectId, format);
  }
  return { ...scene, textFormats: [...formats].map(([objectId, format]) => ({ objectId, format })) };
}

function access(accountId: string) {
  return { 'X-Canevif-Account': accountId };
}

export function listLibrary(accountId: string, signal: AbortSignal) {
  return request<{ items: LibraryItem[]; restricted?: number }>(path, signal, 'GET', undefined, access(accountId));
}

export async function saveLibraryItem(accountId: string, id: string, input: { name: string; boardId: string; scene: LibraryScene }, signal: AbortSignal) {
  return (await request<{ item: LibraryItem }>(itemPath(id), signal, 'PUT', input, access(accountId), scenePatience)).item;
}

export async function renameLibraryItem(accountId: string, id: string, name: string, signal: AbortSignal) {
  return (await request<{ item: LibraryItem }>(itemPath(id), signal, 'PATCH', { name }, access(accountId))).item;
}

export function removeLibraryItem(accountId: string, id: string, signal: AbortSignal) {
  return request(itemPath(id), signal, 'DELETE', undefined, access(accountId));
}

/** Retire un contenu dont l’enregistrement vient d’être coupé. L’envoi, déjà sorti du navigateur, peut n’arriver au serveur qu’après ce retrait : il se répète une fois. */
export async function withdrawLibraryItem(accountId: string, id: string) {
  const { signal } = new AbortController();
  try { await removeLibraryItem(accountId, id, signal); }
  catch (failure) {
    if (!isGone(failure)) throw failure;
    await new Promise(resolve => { window.setTimeout(resolve, 10_000); });
    await removeLibraryItem(accountId, id, signal);
  }
}

/** Contenus du compte connecté, gardés en mémoire et jetés au changement de compte. Un contenu enregistré ne change plus, sauf son nom. */
let owner: string | undefined;
let scenes = new Map<string, { scene: LibraryScene; bytes: number }>();
let drawings = new Map<string, LibraryDrawing>();
let reading = new Map<string, Promise<LibraryScene>>();

export function clearContentLibrary() {
  for (const { image } of drawings.values()) if (image) URL.revokeObjectURL(image);
  owner = undefined;
  scenes = new Map();
  drawings = new Map();
  reading = new Map();
}

function belongTo(accountId: string) {
  if (owner === accountId) return;
  clearContentLibrary();
  owner = accountId;
}

export function forgetLibraryItem(id: string) {
  const image = drawings.get(id)?.image;
  if (image) URL.revokeObjectURL(image);
  drawings.delete(id);
  scenes.delete(id);
}

export function readLibraryScene(accountId: string, { id, bytes }: Pick<LibraryItem, 'id' | 'bytes'>): Promise<LibraryScene> {
  belongTo(accountId);
  const kept = scenes.get(id);
  if (kept) return Promise.resolve(kept.scene);
  const known = reading.get(id);
  if (known) return known;
  const current = scenes;
  const read = request<{ scene: LibraryScene; textHighlights?: SavedHighlight[] }>(itemPath(id), new AbortController().signal, 'GET', undefined, access(accountId), scenePatience)
    .then(({ scene: saved, textHighlights }) => {
      const scene = textHighlights?.length ? withSavedHighlights(saved, textHighlights) : saved;
      if (scenes === current) {
        scenes.set(id, { scene, bytes });
        // Les plus anciens se relisent au besoin ; leur dessin reste.
        for (let total = [...scenes.values()].reduce((sum, entry) => sum + entry.bytes, 0); total > keptBytes && scenes.size > 1;) {
          const [oldest, entry] = scenes.entries().next().value!;
          scenes.delete(oldest);
          total -= entry.bytes;
        }
      }
      return scene;
    }).finally(() => { if (reading.get(id) === read) reading.delete(id); });
  reading.set(id, read);
  return read;
}

export function knownDrawing(accountId: string, id: string) {
  return owner === accountId ? drawings.get(id) : undefined;
}

/** L’image d’un contenu, et la marge laissée autour de lui ; sans image si son dessin échoue. */
export async function drawScene(scene: LibraryScene) {
  // Une zone en grille garde une bande de titre au-dessus de sa place.
  const objects = attachNativeGridAreas(scene.objects, scene.gridAreas ?? []);
  const { x, y, w, h } = sceneBounds(objects.map(shownFrame));
  const band = sceneBounds(objects).y - y;
  // Place des ombres et des traits de bord ; le titre d’une zone s’écrit au-dessus d’elle.
  const margin = objects.some(object => object.type === 'frame' && object.text && object.y < y + 12) ? 28 : 14;
  const area = { x: x - margin, y: y - margin, w: w + 2 * margin, h: h + 2 * margin };
  const scale = Math.min(480 / area.w, 360 / area.h, 2);
  let picture: Blob | null = null;
  try {
    const { renderRichBoardSvg } = await import('../board-svg');
    const svg = await renderRichBoardSvg(objects, { area, tagColors: boardTagColors(scene.stickyTags ?? []),
      textBackgrounds: new Map((scene.textBackgrounds ?? []).map(({ objectId, color }) => [objectId, color])) }, new Map((scene.textFormats ?? []).map(({ objectId, format }) => [objectId, format])));
    picture = await paint(svg, { width: Math.max(1, Math.round(area.w * scale)), height: Math.max(1, Math.round(area.h * scale)), margin: 0, enlarge: 2 });
  } catch { /* Sans dessin, le nom suffit à reconnaître et à poser le contenu. */ }
  return { picture, margin, band };
}

export async function drawLibraryItem(accountId: string, item: LibraryItem): Promise<LibraryDrawing> {
  const known = knownDrawing(accountId, item.id);
  if (known) return known;
  const scene = await readLibraryScene(accountId, item);
  const current = drawings;
  const { picture, margin, band } = await drawScene(scene);
  const drawing: LibraryDrawing = { margin, band, ...(picture && { image: URL.createObjectURL(picture) }) };
  const twin = current.get(item.id);
  if (twin || drawings !== current || owner !== accountId) {
    if (drawing.image) URL.revokeObjectURL(drawing.image);
    return twin ?? { margin, band };
  }
  drawings.set(item.id, drawing);
  return drawing;
}
