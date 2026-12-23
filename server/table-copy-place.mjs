import { rotatedShapeBounds } from './shape-rotation.mjs';

export const tableCopyGap = 28;

/**
 * Décalage d’une copie de tableaux : à droite des originaux, sur la même ligne. Si le tableau blanc a des bords
 * et que la copie n’y tient pas, elle passe dessous, puis, à défaut, par-dessus avec un léger décalage.
 */
export function tableCopyShift(tables, bounds) {
  const boxes = tables.map(table => rotatedShapeBounds(table));
  const right = Math.max(...boxes.map(({ x, w }) => x + w)), bottom = Math.max(...boxes.map(({ y, h }) => y + h));
  const across = { x: right - Math.min(...boxes.map(({ x }) => x)) + tableCopyGap, y: 0 };
  const below = { x: 0, y: bottom - Math.min(...boxes.map(({ y }) => y)) + tableCopyGap };
  if (!bounds || right + across.x <= bounds.width / 2) return across;
  if (bottom + below.y <= bounds.height / 2) return below;
  // Dans le coin, le décalage repart vers l’intérieur : la copie reste dans le tableau blanc.
  const step = (edge, limit) => edge + tableCopyGap <= limit ? tableCopyGap : -tableCopyGap;
  return { x: step(right, bounds.width / 2), y: step(bottom, bounds.height / 2) };
}
