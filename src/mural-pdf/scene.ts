import { frameHierarchyLimits } from '../../server/frame-hierarchy.mjs';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import type { BoardObject } from '../model';
import type { Counts, RebuiltObject } from './rebuild.ts';

/** Réunit les pages lues en un seul tableau, à une taille où un post-it se lit. Module pur. */
export const sceneLimits = Object.freeze({ objects: 10_000, bytes: 6 * 1024 * 1024, pictures: 4 * 1024 * 1024, picture: 750_000 });
export type PageScene = { width: number; height: number; objects: RebuiltObject[]; formats: { objectId: string; format: BoardLabelTextFormat }[]; counts: Counts; unwrapped: string[]; bounded?: [id: string, share: number][]; baselines: [id: string, down: number][]; pictureBytes: number; missing: number };

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];
const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Un grand tableau exporté sur une page bornée arrive tout petit : ses post-it retrouvent une taille ordinaire. */
export function sceneScale(objects: readonly BoardObject[]) {
  const side = median(objects.flatMap(({ type, w, h }) => type === 'sticky' ? [Math.min(w, h)] : []));
  if (side) return side >= 90 && side <= 400 ? 1 : between(160 / side, 0.05, 40);
  const size = median(objects.flatMap(({ text, fontSize }) => text && fontSize ? [fontSize] : []));
  return !size || size >= 9 && size <= 72 ? 1 : between(18 / size, 0.05, 40);
}

export function sceneOf(pages: readonly PageScene[], title: (page: number) => string) {
  const objects: BoardObject[] = [], textFormats = pages.flatMap(({ formats }) => formats);
  const scale = sceneScale(pages.flatMap(page => page.objects));
  const columns = Math.ceil(Math.sqrt(pages.length)), wide = Math.max(...pages.map(({ width }) => width)) * scale, high = Math.max(...pages.map(({ height }) => height)) * scale;
  const round = (value: number) => Math.round(value * 100) / 100;
  /** Un trait peut être plat ; une forme garde une épaisseur, sans quoi le serveur refuserait tout le tableau. */
  const size = ({ points }: BoardObject, value: number) => points ? round(value * scale) : Math.max(0.01, round(value * scale));
  for (const [index, page] of pages.entries()) {
    const left = (index % columns) * (wide + 200), top = Math.floor(index / columns) * (high + 260);
    // Une zone par page, si tout y tient ; au-delà des limites d’une zone, les objets restent simplement à leur place.
    const area = pages.length > 1 ? crypto.randomUUID() : undefined;
    const holds = area && page.objects.length < frameHierarchyLimits.members && nesting(page.objects) + 1 < frameHierarchyLimits.depth;
    if (area) objects.push({ id: area, type: 'frame', shape: 'rectangle', x: left, y: top, w: round(page.width * scale), h: round(page.height * scale), fill: '#ffffff', text: title(index + 1), layer: objects.length });
    for (const { op: _, ...object } of page.objects) {
      objects.push({ ...object, x: round(left + object.x * scale), y: round(top + object.y * scale), w: size(object, object.w), h: size(object, object.h), layer: objects.length,
        ...(object.fontSize !== undefined && { fontSize: round(between(object.fontSize * scale, 1, 2000)) }), ...(object.strokeWidth !== undefined && { strokeWidth: round(between(object.strokeWidth * scale, 0, 32)) }),
        ...(object.points && { points: object.points.map(({ x, y }) => ({ x: round(x * scale), y: round(y * scale) })) }), ...(holds && !object.frameParentId && { frameParentId: area }) });
    }
  }
  return { objects, textFormats, baselines: new Map(pages.flatMap(({ baselines }) => baselines.map(([id, down]) => [id, down * scale] as const))) };
}

function nesting(objects: readonly BoardObject[]) {
  const parents = new Map(objects.map(({ id, frameParentId }) => [id, frameParentId]));
  let deepest = 0;
  for (const { id, type } of objects) {
    if (type !== 'frame') continue;
    let depth = 0;
    for (let parent = parents.get(id); parent && depth < 100; parent = parents.get(parent)) depth += 1;
    deepest = Math.max(deepest, depth);
  }
  return deepest;
}

/** Ce qui empêche de créer le tableau ; vide si tout va. */
export function sceneProblem(objects: readonly BoardObject[], formats: readonly unknown[]): '' | 'objects' | 'bytes' {
  if (objects.length > sceneLimits.objects) return 'objects';
  return new Blob([JSON.stringify({ objects, formats })]).size > sceneLimits.bytes ? 'bytes' : '';
}
