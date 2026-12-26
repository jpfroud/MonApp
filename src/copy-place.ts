import type { BoardCanvasBounds } from '../server/board-canvas-bounds.mjs';
import { copyShift, placesTaken } from '../server/copy-place.mjs';
import { shownFrame } from '../server/frame-appearance.mjs';
import { places } from './canvas-bounds.ts';
import { isGridArea } from './grid-area.ts';
import type { BoardObject, Point } from './model';

/** La zone libre qui tient toute la sélection. Une grille range elle-même ses copies, une zone verrouillée n’en prend pas. */
function commonZone(selection: readonly BoardObject[], read: (id: string) => BoardObject | undefined) {
  const chosen = new Set(selection.map(({ id }) => id));
  // Prêt à être copié, un objet a déjà perdu sa zone : elle se lit sur l’original.
  const parents = new Set(selection.flatMap(({ id }) => {
    const parentId = read(id)?.frameParentId ?? null;
    return parentId && chosen.has(parentId) ? [] : [parentId];
  }));
  const [parent] = parents;
  const zone = parents.size === 1 && parent ? read(parent) : undefined;
  return zone && !zone.locked && !isGridArea(zone) ? zone : undefined;
}

/** Place d’objets telle qu’on la voit, connecteurs et titres de grille compris. */
export const shownPlaces = (objects: readonly BoardObject[]) => places(objects.map(object => shownFrame(object) as BoardObject));

/**
 * Un post-it de grille que rien ne range : une case plus loin, sa copie cacherait exactement son voisin. Il compte jusqu’au bout de
 * sa grille, et la copie se pose à côté d’elle.
 */
function heldPlace(note: BoardObject, read: (id: string) => BoardObject | undefined) {
  const parentId = note.type === 'sticky' ? read(note.id)?.frameParentId : undefined;
  const grid = parentId ? read(parentId) : undefined;
  return isGridArea(grid) ? [{ x: note.x, y: note.y, w: grid.x + grid.w - note.x, h: grid.y + grid.h - note.y }] : [];
}

/** Bords d’une zone d’atelier : une copie n’en sort pas, sinon la personne ne pourrait plus l’atteindre. */
export const roomOf = ({ x, y, w, h }: BoardObject): BoardCanvasBounds => ({ width: w, height: h, x: x + w / 2, y: y + h / 2 });

/**
 * Trajet de « Dupliquer » : la copie se pose à droite de la sélection. `scene` est tout le tableau : la copie n’y cache exactement aucun
 * objet, par exemple une première copie du même original.
 */
export function besideSelection(selection: readonly BoardObject[], read: (id: string) => BoardObject | undefined = () => undefined,
  bounds?: BoardCanvasBounds | null, scene?: () => readonly BoardObject[]): Point {
  const chosen = new Set(selection.map(({ id }) => id));
  const held = selection.flatMap(object => chosen.has(read(object.id)?.frameParentId ?? '') ? [] : heldPlace(object, read));
  return copyShift([...shownPlaces(selection), ...held], { bounds, zone: commonZone(selection, read), ...(scene && { taken: placesTaken(selection, scene) }) });
}
