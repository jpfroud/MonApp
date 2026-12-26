import { connectionLineBounds } from './connection-line.ts';
import { areaScene, placedMembers, type AreaScene } from './frame-layout.ts';
import type { BoardObject } from './model';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';

const isLine = (object: BoardObject) => object.type === 'line' || object.type === 'connector';

/** Une ligne compte pour ce qu’elle dessine, d’après la place des objets qu’elle relie. */
function drawnBox(indexed: () => Map<string, BoardObject>) {
  let index: Map<string, BoardObject> | undefined;
  return (object: BoardObject) => {
    if (!isLine(object)) return rotatedShapeBounds(object);
    const { x, y, w, h } = connectionLineBounds(object, index ??= indexed());
    return { x, y, w, h };
  };
}

/** Relevé des zones du tableau. Une copie liée ne change jamais de zone. */
export function boardAreaScene(objects: readonly BoardObject[], fixed?: (object: BoardObject) => boolean, carryGrids: boolean | 'alone' = false,
  gridOthers = false, lockedContent = false, tableContent = false, lockedPicks = false, gridBlocks = false) {
  return areaScene(objects, { fixed, carryGrids, gridOthers, lockedContent, tableContent, lockedPicks, gridBlocks, box: drawnBox(() => new Map(objects.map(item => [item.id, item]))) });
}

/** Zone de chaque objet quand plusieurs prennent ensemble une nouvelle place ou une nouvelle taille. */
export function placedBoardMembers(scene: AreaScene, places: Parameters<typeof placedMembers>[1]) {
  return placedMembers(scene, places, drawnBox(() => new Map(Array.from(scene.objects, ([id, item]) => [id, { ...item, ...places.get(id) }]))));
}
