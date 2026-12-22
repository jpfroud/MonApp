import type { BoardObject } from '../model';
import { rotatedShapeBounds } from '../../server/shape-rotation.mjs';

export { coveredView, type CoveredView, type OutlineCover } from '../../server/outline-covered-view.mjs';

export function withoutCovered(objects: BoardObject[], hidden: ReadonlySet<string>) {
  return hidden.size ? objects.filter(object => !hidden.has(object.id)) : objects;
}

export const underCoverNotice = 'Rien ne peut être ajouté ici tant que cette étape est masquée.';

/** Vrai si le centre de l’objet naîtrait sous un cache, donc aussitôt invisible. */
export function underCover(panels: readonly BoardObject[], object: Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>) {
  const x = object.x + object.w / 2;
  const y = object.y + object.h / 2;
  return panels.some(panel => {
    const area = rotatedShapeBounds(panel);
    return x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h;
  });
}
