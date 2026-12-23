import type { BoardObject } from '../model';
import { rotatedShapeBounds } from '../../server/shape-rotation.mjs';

export { coveredView, type CoveredView, type OutlineCover } from '../../server/outline-covered-view.mjs';

export function withoutCovered(objects: BoardObject[], hidden: ReadonlySet<string>) {
  return hidden.size ? objects.filter(object => !hidden.has(object.id)) : objects;
}

export const underCoverNotice = 'Rien ne peut être ajouté ici tant que cette étape est masquée.';
export const readableElsewhereNotice = 'L’étape est masquée sur le tableau. Un jeton de lecture ou une version publiée sur un site, ouverts plus tôt, peuvent encore montrer son contenu : le propriétaire du tableau peut les retirer.';

const span = (start: number, size: number) => ({ from: Math.min(start, start + size), to: Math.max(start, start + size, Math.min(start, start + size) + 1) });

/**
 * Vrai si l’objet naîtrait sous un cache, donc aussitôt invisible : une zone masquée prend tout objet dont le centre y tombe ;
 * un autre cache, celui qu’il couvre pour moitié. Une grande zone collée autour d’un petit cache reste visible, donc permise.
 */
export function underCover(panels: readonly BoardObject[], object: Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>) {
  const [across, down] = [span(object.x, object.w), span(object.y, object.h)];
  const [x, y] = [(across.from + across.to) / 2, (down.from + down.to) / 2];
  return panels.some(panel => {
    const area = rotatedShapeBounds(panel);
    if (panel.type === 'frame') return x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h;
    const hiddenAcross = Math.min(across.to, area.x + area.w) - Math.max(across.from, area.x);
    const hiddenDown = Math.min(down.to, area.y + area.h) - Math.max(down.from, area.y);
    return hiddenAcross > 0 && hiddenDown > 0 && hiddenAcross * hiddenDown * 2 >= (across.to - across.from) * (down.to - down.from);
  });
}
