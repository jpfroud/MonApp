import { connectionLineBounds } from './connection-line';
import { areaScene } from './frame-layout';
import type { BoardObject } from './model';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';

const isLine = (object: BoardObject) => object.type === 'line' || object.type === 'connector';

/** Relevé des zones du tableau : une ligne compte pour ce qu’elle dessine, une copie liée ne change jamais de zone. */
export function boardAreaScene(objects: readonly BoardObject[], fixed?: (object: BoardObject) => boolean, carryGrids = false) {
  let index: Map<string, BoardObject> | undefined;
  return areaScene(objects, { fixed, carryGrids, box: object => {
    if (!isLine(object)) return rotatedShapeBounds(object);
    index ??= new Map(objects.map(item => [item.id, item]));
    const { x, y, w, h } = connectionLineBounds(object, index);
    return { x, y, w, h };
  } });
}
