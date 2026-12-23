import type { BoardObject } from '../model';
import { shownFrame } from '../../server/frame-appearance.mjs';
import { coveredView } from '../../server/outline-covered-view.mjs';
import { rotatedShapeBounds } from '../../server/shape-rotation.mjs';

export { coveredView, type CoveredView, type OutlineCover } from '../../server/outline-covered-view.mjs';

export function withoutCovered(objects: BoardObject[], hidden: ReadonlySet<string>) {
  return hidden.size ? objects.filter(object => !hidden.has(object.id)) : objects;
}

/** Les rideaux en objets simples, aux teintes de `outline-covers.css`. */
export const curtainObjects = (panels: readonly BoardObject[]): BoardObject[] => panels.map(step => {
  const { x, y, w, h } = rotatedShapeBounds(shownFrame(step));
  return { id: `cover:${step.id}`, type: 'rect', x, y, w, h, fill: '#dee6ec', stroke: '#9db2c0' };
});

export const underCoverNotice = 'Rien ne peut être ajouté ici tant que cette étape est masquée.';
/** Un retour en arrière ne se refuse pas ; mais ce qui disparaît alors de l’écran s’explique. */
export const sentUnderCoverNotice = 'Un contenu est passé sous une étape masquée.';
export const readableElsewhereNotice = 'Masquée ici. Un jeton ou une version publiée plus tôt la montre encore.';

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

const placeFields = ['x', 'y', 'w', 'h', 'rotation', 'rotationActive', 'shape', 'frameParentId'] as const;
type Place = { [Field in typeof placeFields[number]]?: BoardObject[Field] | null };

/**
 * Vrai si un geste glisse un objet visible sous un rideau : il disparaîtrait sans un mot. Une étape masquée se déplace en
 * revanche avec ce qu’elle cache, même par-dessus d’autres objets. `places` donne la nouvelle place de chaque objet touché.
 */
export function slipsUnderCover(objects: BoardObject[], panels: readonly BoardObject[], places: ReadonlyMap<string, Place>) {
  const moved = new Map([...places].filter(([, place]) => placeFields.some(field => Object.hasOwn(place, field))));
  if (!panels.length || !moved.size) return false;
  const before = coveredView(objects, panels).hidden;
  const after = coveredView(objects.map(object => moved.has(object.id) ? { ...object, ...moved.get(object.id) } as BoardObject : object), panels).hidden;
  return [...moved.keys()].some(id => after.has(id) && !before.has(id));
}
